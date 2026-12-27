import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { LEADERBOARD_EVENT_TOP_N, LockRequestSchema, rankQuizPlayers } from "../../../shared/types.js";
import type { LeaderboardEntry, OptionKey } from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skQuestion } from "../lib/dynamo.js";
import { getGame, listPlayers } from "../lib/store.js";
import type { GameMeta } from "../lib/store.js";
import { bad, conflict, notFound, ok, serverError, unauthorized } from "../lib/responses.js";
import { publishAdmin, publishPlay } from "../lib/events.js";

function adminSubOf(event: Parameters<APIGatewayProxyHandlerV2>[0]): string | null {
  return (
    // @ts-expect-error authorizer shape varies
    event.requestContext?.authorizer?.jwt?.claims?.sub ??
    // @ts-expect-error
    event.requestContext?.authorizer?.claims?.sub ??
    null
  );
}

function arrivalMs(event: Parameters<APIGatewayProxyHandlerV2>[0]): number {
  const t = (event.requestContext as unknown as { timeEpoch?: unknown })?.timeEpoch;
  return typeof t === "number" ? t : Date.now();
}

const PLAYER_PROJECTION = "playerId, #n, score, totalTimeMs, answeredCount, fullscreenWarnings";

async function quizLeaderboard(game: GameMeta, idx: number): Promise<LeaderboardEntry[]> {
  const rows = await listPlayers<{
    playerId: string;
    name: string;
    score: number;
    totalTimeMs: number;
    answeredCount: number;
    fullscreenWarnings?: number;
  }>(game.gameId, PLAYER_PROJECTION);
  return rankQuizPlayers(rows, idx + 1, game.timeLimitSec ?? 60);
}

async function readCorrectOption(gameId: string, qId: string): Promise<OptionKey | null> {
  try {
    const response = await ddb.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: skQuestion(qId) },
        ConsistentRead: true,
        ProjectionExpression: "correctOption",
      }),
    );
    const item = response.Item as { correctOption?: OptionKey } | undefined;
    return item?.correctOption ?? null;
  } catch (err: unknown) {
    console.error("lock question read failed", err, { gameId });
    return null;
  }
}

async function publishReveal(
  gameId: string,
  seq: number,
  qId: string,
  idx: number,
  leaderboard: LeaderboardEntry[],
  correctOption: OptionKey,
): Promise<void> {
  await Promise.all([
    publishPlay(gameId, seq, { type: "QUESTION_LOCKED", qId, index: idx, correctOption }).catch((e) =>
      console.error("publish locked failed", e),
    ),
    publishAdmin(gameId, seq, {
      type: "LEADERBOARD_UPDATE",
      leaderboard: leaderboard.slice(0, LEADERBOARD_EVENT_TOP_N),
      qId,
      index: idx,
    }).catch((e) => console.error("publish leaderboard failed", e)),
  ]);
}

/**
 * A retry can find the lock already committed (an earlier attempt died after
 * the conditional update but before/while publishing, or two lock calls raced).
 * Republish both reveal events at a fresh `seq`: a replay at the original seq
 * would be dropped by any client whose snapshot already carries that seq.
 * Owner-only, so an anonymous caller cannot drive repeated broadcasts.
 */
async function replayLockedReveal(game: GameMeta, idx: number, now: number): Promise<number | null> {
  if (game.status !== "QUESTION_RESULTS" || game.currentQuestionIndex !== idx) return null;
  const qId = game.questionIds[idx];
  if (!qId) return null;
  const correctOption = await readCorrectOption(game.gameId, qId);
  if (!correctOption) return null;

  let seq: number;
  try {
    const upd = await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(game.gameId), SK: SK_META },
        UpdateExpression: "ADD #seq :one",
        ConditionExpression: "#st = :results AND currentQuestionIndex = :idx AND #ttl > :ttl",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq", "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":results": "QUESTION_RESULTS",
          ":idx": idx,
          ":one": 1,
          ":ttl": Math.floor(now / 1000),
        },
        ReturnValues: "ALL_NEW",
      }),
    );
    seq = (upd.Attributes as { seq: number }).seq;
  } catch (err: unknown) {
    console.error("lock reveal replay failed", err, { gameId: game.gameId, index: idx });
    return null;
  }

  const leaderboard = await quizLeaderboard(game, idx);
  await publishReveal(game.gameId, seq, qId, idx, leaderboard, correctOption);
  return seq;
}

/**
 * POST /games/{id}/lock — owner may lock early; public callers may lock only
 * after the deadline or after every player has answered. Scheduler and the
 * all-answered path call this handler internally and share the same guard.
 */
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const gameId = (event.pathParameters?.id ?? "").toUpperCase();
  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return bad("Invalid JSON body");
  }
  const parsed = LockRequestSchema.safeParse(body);
  if (!parsed.success) return bad("Invalid lock request", parsed.error.flatten());

  const game = await getGame(gameId);
  if (!game) return notFound("Room not found");
  if (game.gameType !== "LIVE_QUIZ") return bad("Lock is for Live Quiz only");
  const idx = parsed.data.index;
  const now = arrivalMs(event);

  const adminSub = adminSubOf(event);
  const isOwner = adminSub === game.adminSub;
  if (adminSub && !isOwner) return unauthorized("Not your room");

  if (idx !== game.currentQuestionIndex) return conflict("Question is no longer active");
  if (game.status !== "ACTIVE") {
    if (isOwner) {
      const replayedSeq = await replayLockedReveal(game, idx, now);
      if (replayedSeq != null) return ok({ locked: false, already: true, seq: replayedSeq });
    }
    return ok({ locked: false, already: true });
  }

  const isReady =
    (game.questionDeadlineAt != null && game.questionDeadlineAt <= now) ||
    game.answeredThisQuestion >= game.playerCount;
  if (!isOwner && !isReady) return conflict("Question is still active");

  // Read the answer key before mutating state. If this read fails, the room is
  // still ACTIVE and the scheduler can retry; locking first would strand the
  // room in QUESTION_RESULTS with no reveal event.
  const qId = game.questionIds[idx];
  const correctOption = await readCorrectOption(gameId, qId);
  if (!correctOption) return serverError("Question data unavailable");

  let updatedSeq: number;
  try {
    const upd = await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: SK_META },
        UpdateExpression: "SET #st = :res ADD #seq :one",
        ConditionExpression: isOwner
          ? "#st = :active AND currentQuestionIndex = :idx AND #ttl > :ttl"
          : "#st = :active AND currentQuestionIndex = :idx AND #ttl > :ttl AND (questionDeadlineAt <= :now OR answeredThisQuestion >= playerCount)",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq", "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":res": "QUESTION_RESULTS",
          ":active": "ACTIVE",
          ":idx": idx,
          ":one": 1,
          ":ttl": Math.floor(now / 1000),
          ...(!isOwner ? { ":now": now } : {}),
        },
        ReturnValues: "ALL_NEW",
      }),
    );
    updatedSeq = (upd.Attributes as { seq: number }).seq;
  } catch (err: unknown) {
    if ((err as { name?: string })?.name !== "ConditionalCheckFailedException") {
      console.error("lock update failed", err, { gameId, index: idx });
      return serverError();
    }
    const latest = await getGame(gameId).catch(() => null);
    if (latest?.status === "QUESTION_RESULTS" && latest.currentQuestionIndex === idx) {
      if (isOwner) {
        const replayedSeq = await replayLockedReveal(latest, idx, now);
        if (replayedSeq != null) return ok({ locked: false, already: true, seq: replayedSeq });
      }
      return ok({ locked: false, already: true });
    }
    if (latest && (latest.status !== "ACTIVE" || latest.currentQuestionIndex !== idx)) {
      return ok({ locked: false, already: true });
    }
    return conflict("Question is still active");
  }

  const leaderboard = await quizLeaderboard(game, idx);
  await publishReveal(gameId, updatedSeq, qId, idx, leaderboard, correctOption);

  // The full leaderboard is admin-only (FR-205 / SRS §5). A public deadline
  // caller only needs the lock acknowledgement; the capped board goes out on
  // the Cognito-only admin channel via publishReveal.
  return ok(isOwner ? { locked: true, seq: updatedSeq, leaderboard } : { locked: true, seq: updatedSeq });
};
