import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { TransactWriteCommand, GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import {
  quizPointsForAnswer,
  ropeOffset,
  DEVICE_ID_HEADER,
  SubmitRequestSchema,
  type OptionKey,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skPlayer, skQuestion, skAnswer, ttl24h } from "../lib/dynamo.js";
import { authPlayer, getGame, getPlayer, getSourceIp } from "../lib/store.js";
import { bad, conflict, notFound, ok, serverError, unauthorized } from "../lib/responses.js";
import { publishAdmin, publishPlay } from "../lib/events.js";
import { allocateSeq } from "../lib/seq.js";
import { requestEarlyLock } from "../lib/earlyLock.js";
import { finishGame } from "../lib/finishGame.js";
import { tugElapsedMs, tugPlayerFinished } from "../lib/tugProgress.js";

function arrivalMs(event: Parameters<APIGatewayProxyHandlerV2>[0]): number {
  const t = (event.requestContext as unknown as { timeEpoch?: unknown })?.timeEpoch;
  return typeof t === "number" ? t : Date.now();
}

/** Read the stable per-phone id case-insensitively (API Gateway may re-case headers). */
function deviceIdOf(event: Parameters<APIGatewayProxyHandlerV2>[0]): string | undefined {
  const headers = event.headers as Record<string, string | undefined> | undefined;
  if (!headers) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === DEVICE_ID_HEADER && typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

/** Best-effort last-seen refresh. Never fails or delays the answer acknowledgement. */
function refreshLastSeen(
  event: Parameters<APIGatewayProxyHandlerV2>[0],
  gameId: string,
  playerId: string,
  now: number,
): void {
  try {
    const ip = getSourceIp(event);
    void ddb
      .send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: pk(gameId), SK: skPlayer(playerId) },
          UpdateExpression:
            ip === undefined ? "SET lastSeenAt = :now" : "SET lastIp = :ip, lastSeenAt = :now",
          ExpressionAttributeValues:
            ip === undefined ? { ":now": now } : { ":ip": ip, ":now": now },
        }),
      )
      .catch(() => console.debug("[skip] submit last-seen refresh failed", { gameId }));
  } catch {
    console.debug("[skip] submit last-seen refresh failed", { gameId });
  }
}

type CanceledAnswer =
  | { kind: "duplicate"; correct: boolean; points: number }
  | { kind: "retry" }
  | { kind: "closed" }
  | { kind: "error" };

async function inspectCanceledAnswer(
  gameId: string,
  playerId: string,
  qId: string,
  isOpen: (game: NonNullable<Awaited<ReturnType<typeof getGame>>>) => boolean,
): Promise<CanceledAnswer> {
  try {
    const raced = await ddb.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: skAnswer(playerId, qId) },
        ConsistentRead: true,
      }),
    );
    const answer = raced.Item as { correct: boolean; points: number } | undefined;
    if (answer) return { kind: "duplicate", correct: answer.correct, points: answer.points };
  } catch (err: unknown) {
    console.error("submit race answer read failed", err, { gameId });
    return { kind: "error" };
  }

  try {
    const latest = await getGame(gameId);
    return latest && isOpen(latest) ? { kind: "retry" } : { kind: "closed" };
  } catch (err: unknown) {
    console.error("submit race game read failed", err, { gameId });
    return { kind: "error" };
  }
}

function conflictBackoff(attempt: number): Promise<void> {
  const maxDelayMs = Math.min(20 * 2 ** attempt, 250);
  return new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * maxDelayMs)));
}

/**
 * The scoring transaction computes `finished` from an answeredCount read that
 * can be stale when a player submits two questions concurrently. Re-read the
 * player and close the row exactly once: the P# condition gates the META
 * playersFinished increment, so a lost race cannot double-count a finisher.
 */
async function repairTugFinish(gameId: string, playerId: string, questionCount: number): Promise<boolean> {
  const current = await getPlayer(gameId, playerId).catch((err: unknown) => {
    console.error("tug finish re-read failed", err, { gameId, playerId });
    return null;
  });
  if (!current || current.finished || !tugPlayerFinished(current.answeredCount, questionCount)) return false;

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await ddb.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: TABLE_NAME,
                Key: { PK: pk(gameId), SK: skPlayer(playerId) },
                UpdateExpression: "SET finished = :true",
                ConditionExpression:
                  "(attribute_not_exists(finished) OR finished = :false) AND answeredCount >= :qc",
                ExpressionAttributeValues: { ":true": true, ":false": false, ":qc": questionCount },
              },
            },
            {
              Update: {
                TableName: TABLE_NAME,
                Key: { PK: pk(gameId), SK: SK_META },
                // No #seq bump: the repair publishes nothing, and an unpublished
                // bump would surface as a seq gap (spurious snapshot refetch).
                // finishGame() allocates the GAME_OVER sequence when it fires.
                UpdateExpression: "ADD playersFinished :one",
                ConditionExpression: "#st = :active AND #ttl > :ttl",
                ExpressionAttributeNames: { "#st": "status", "#ttl": "ttl" },
                ExpressionAttributeValues: {
                  ":one": 1,
                  ":active": "ACTIVE",
                  ":ttl": Math.floor(Date.now() / 1000),
                },
              },
            },
          ],
        }),
      );
      return true;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "TransactionCanceledException") {
        console.error("tug finish repair failed", err, { gameId, playerId });
        return false;
      }
      const reasons = (err as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? [];
      // P# already finished / not complete, or the room left ACTIVE: no repair.
      if (reasons[0]?.Code === "ConditionalCheckFailed" || reasons[1]?.Code === "ConditionalCheckFailed") {
        return false;
      }
      if (attempt === 3) {
        console.warn("tug finish repair retries exhausted", { gameId, playerId });
        return false;
      }
      await conflictBackoff(attempt);
    }
  }
  return false;
}

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const gameId = (event.pathParameters?.id ?? "").toUpperCase();
  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return bad("Invalid JSON body");
  }
  const parsed = SubmitRequestSchema.safeParse(body);
  if (!parsed.success) return bad("Invalid answer", parsed.error.flatten());
  const { qId, option } = parsed.data;

  const [player, game] = await Promise.all([
    authPlayer(gameId, event.headers?.authorization, deviceIdOf(event)).catch(() => null),
    getGame(gameId),
  ]);
  if (!player) return unauthorized("Invalid or expired player token");
  if (!game) return notFound("Room not found");

  // Replay an accepted answer even if the question locked after the original
  // request. The transaction condition remains the source of exactly-once truth.
  const prior = await ddb
    .send(new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk(gameId), SK: skAnswer(player.playerId, qId) },
      ConsistentRead: true,
    }))
    .catch(() => null);
  if (prior?.Item) {
    const p = prior.Item as { correct: boolean; points: number };
    return ok({ accepted: true, duplicate: true, correct: p.correct, points: p.points, yourTotal: player.score, seq: game.seq });
  }
  if (game.status !== "ACTIVE") return conflict("Game is not accepting answers right now");

  const now = arrivalMs(event);
  refreshLastSeen(event, gameId, player.playerId, now);

  if (game.gameType === "LIVE_QUIZ") {
    return submitQuiz(event, gameId, game, player, qId, option, now);
  }
  return submitTug(event, gameId, game, player, qId, option, now);
};

// ---------------------------------------------------------------- quiz
async function submitQuiz(
  _event: unknown,
  gameId: string,
  game: NonNullable<Awaited<ReturnType<typeof getGame>>>,
  player: { playerId: string; score: number },
  qId: string,
  option: OptionKey,
  now: number,
) {
  const expectedQ = game.questionIds[game.currentQuestionIndex];
  if (qId !== expectedQ) return conflict("That question is no longer active");
  const T = game.timeLimitSec ?? 60;
  if (game.questionStartedAt == null) return serverError("Question not started");

  const q = await ddb
    .send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: skQuestion(qId) },
        ConsistentRead: true,
      }),
    )
    .then((r) => r.Item as { correctOption: OptionKey } | undefined);
  if (!q) return notFound("Question not found");

  const correct = option === q.correctOption;
  const elapsedMs = Math.max(0, now - game.questionStartedAt);
  const points = quizPointsForAnswer({ correct, elapsedMs, timeLimitSec: T });

  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      await ddb.send(
        new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: TABLE_NAME,
              Item: {
                PK: pk(gameId),
                SK: skAnswer(player.playerId, qId),
                qId,
                selectedOption: option,
                correct,
                points,
                elapsedMs,
                ts: now,
                ttl: ttl24h(),
              },
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
          {
            Update: {
              TableName: TABLE_NAME,
              Key: { PK: pk(gameId), SK: skPlayer(player.playerId) },
              UpdateExpression: "ADD score :p, totalTimeMs :e, answeredCount :one",
              ExpressionAttributeValues: { ":p": points, ":e": elapsedMs, ":one": 1 },
            },
          },
          {
            Update: {
              TableName: TABLE_NAME,
              Key: { PK: pk(gameId), SK: SK_META },
              // No #seq bump: allocateSeq() is the SOLE allocator for the publish.
              UpdateExpression: "ADD answeredThisQuestion :one",
              ConditionExpression: "currentQuestionIndex = :idx AND #st = :active AND #ttl > :ttl",
              ExpressionAttributeNames: { "#st": "status", "#ttl": "ttl" },
              ExpressionAttributeValues: {
                ":one": 1,
                ":idx": game.currentQuestionIndex,
                ":active": "ACTIVE",
                ":ttl": Math.floor(now / 1000),
              },
            },
          },
        ],
      }),
      );
      break;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "TransactionCanceledException") {
        console.error("quiz submit failed", err);
        return serverError();
      }
      const race = await inspectCanceledAnswer(
        gameId,
        player.playerId,
        qId,
        (latest) => latest.status === "ACTIVE" && latest.currentQuestionIndex === game.currentQuestionIndex,
      );
      if (race.kind === "duplicate") {
        return ok({ accepted: true, duplicate: true, correct: race.correct, points: race.points, yourTotal: player.score, seq: game.seq });
      }
      if (race.kind === "closed") {
        return ok({ accepted: false, duplicate: false, yourTotal: player.score, seq: game.seq });
      }
      if (race.kind === "error") return serverError();
      if (attempt === maxAttempts - 1) {
        console.warn("quiz submit transaction retries exhausted", { gameId, index: game.currentQuestionIndex });
        return conflict("Answer could not be saved; please retry");
      }
      await conflictBackoff(attempt);
    }
  }

  const fresh = await getGame(gameId);
  const seq = fresh?.seq ?? game.seq + 1;
  const publishSeq = (await allocateSeq(gameId).catch((e: unknown) => {
    console.error("publish seq allocation failed", e, { gameId });
    return null;
  })) ?? seq;
  const answered = fresh?.answeredThisQuestion ?? 0;
  // Await the publish so Lambda does not freeze the environment with the
  // request still in flight. A publish failure is still non-fatal.
  await publishAdmin(gameId, publishSeq, {
    type: "ANSWER_PROGRESS",
    answered,
    total: game.playerCount,
    qId,
    index: game.currentQuestionIndex,
  }).catch((e) => console.error("publish progress failed", e));

  // Queue the lock when everyone has answered so expensive leaderboard and
  // event work does not hold up the player's submit acknowledgement.
  if (fresh && answered >= fresh.playerCount && fresh.status === "ACTIVE") {
    await requestEarlyLock(gameId, game.currentQuestionIndex).catch((e: unknown) =>
      console.error("early lock queue failed; deadline schedule remains active", e, { gameId }),
    );
  }

  // Respond with the published seq so response and broadcast agree.
  return ok({ accepted: true, correct, points, yourTotal: player.score + points, seq: publishSeq });
}

async function submitTug(
  _event: unknown,
  gameId: string,
  game: NonNullable<Awaited<ReturnType<typeof getGame>>>,
  player: { playerId: string; name: string; score: number; team: "A" | "B" | "SOLO"; order: string[]; answeredCount: number; finished: boolean; lastStepAt: number },
  qId: string,
  option: OptionKey,
  now: number,
) {
  if (player.team !== "A" && player.team !== "B") return bad("Team players only");
  if (player.finished) return conflict("You have already finished all questions");
  if (!player.order.includes(qId) && player.order.length > 0) return bad("Question not in your set");

  const q = await ddb
    .send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: skQuestion(qId) },
        ConsistentRead: true,
      }),
    )
    .then((r) => r.Item as { correctOption: OptionKey } | undefined);
  if (!q) return notFound("Question not found");

  const correct = option === q.correctOption;
  const points = correct ? game.pointsPerQuestion : 0;
  const elapsedMs = tugElapsedMs({
    now,
    startedAt: game.startedAt,
    createdAt: game.createdAt,
    lastStepAt: player.lastStepAt,
    answeredCount: player.answeredCount,
  });
  const scoreAttr = player.team === "A" ? "teamAScore" : "teamBScore";
  const timeAttr = player.team === "A" ? "teamATimeMs" : "teamBTimeMs";

  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      await ddb.send(
        new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: TABLE_NAME,
              Item: {
                PK: pk(gameId),
                SK: skAnswer(player.playerId, qId),
                qId,
                selectedOption: option,
                correct,
                points,
                elapsedMs,
                ts: now,
                ttl: ttl24h(),
              },
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
          {
            Update: {
              TableName: TABLE_NAME,
              Key: { PK: pk(gameId), SK: skPlayer(player.playerId) },
              // Never latch `finished` from the pre-read count: two concurrent
              // final answers both see questionCount - 1 and would each claim a
              // finish. repairTugFinish() sets the flag exactly once after the
              // answer is committed.
              UpdateExpression: "ADD score :p, totalTimeMs :e, answeredCount :one SET lastStepAt = :now",
              ExpressionAttributeValues: {
                ":p": points,
                ":e": elapsedMs,
                ":one": 1,
                ":now": now,
              },
            },
          },
          {
            Update: {
              TableName: TABLE_NAME,
              Key: { PK: pk(gameId), SK: SK_META },
              // No #seq bump: allocateSeq() is the SOLE allocator for the publish.
              UpdateExpression: `ADD ${scoreAttr} :p, ${timeAttr} :e`,
              ConditionExpression: "#st = :active AND #ttl > :ttl",
              ExpressionAttributeNames: { "#st": "status", "#ttl": "ttl" },
              ExpressionAttributeValues: {
                ":p": points,
                ":e": elapsedMs,
                ":one": 1,
                ":active": "ACTIVE",
                ":ttl": Math.floor(now / 1000),
              },
            },
          },
        ],
      }),
      );
      break;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "TransactionCanceledException") {
        console.error("tug submit failed", err);
        return serverError();
      }
      const race = await inspectCanceledAnswer(
        gameId,
        player.playerId,
        qId,
        (latest) => latest.status === "ACTIVE",
      );
      if (race.kind === "duplicate") {
        return ok({ accepted: true, duplicate: true, correct: race.correct, points: race.points, yourTotal: player.score, seq: game.seq });
      }
      if (race.kind === "closed") {
        return ok({ accepted: false, duplicate: false, yourTotal: player.score, seq: game.seq });
      }
      if (race.kind === "error") return serverError();
      if (attempt === maxAttempts - 1) {
        console.warn("tug submit transaction retries exhausted", { gameId, playerId: player.playerId });
        return conflict("Answer could not be saved; please retry");
      }
      await conflictBackoff(attempt);
    }
  }

  const fresh = await getGame(gameId);
  const seq = fresh?.seq ?? game.seq + 1;
  const publishSeq = (await allocateSeq(gameId).catch((e: unknown) => {
    console.error("publish seq allocation failed", e, { gameId });
    return null;
  })) ?? seq;

  if (correct && fresh) {
    // Rope sync: ROPE_UPDATE scores ride both channels but the rope is
    // rendered admin-only (nimbus-rules / FR-105). Scores only, never answers.
    const rope = {
      type: "ROPE_UPDATE" as const,
      teamAScore: fresh.teamAScore,
      teamBScore: fresh.teamBScore,
      ropeOffset: ropeOffset(fresh.teamAScore, fresh.teamBScore, game.pointsPerQuestion),
      lastScorerName: player.name,
      lastScorerTeam: player.team as "A" | "B",
    };
    // Await both broadcasts before returning; unawaited fetches can be dropped
    // when the Lambda execution environment freezes. Failures stay non-fatal.
    const { lastScorerTeam: _t, ...playRope } = rope;
    await Promise.all([
      publishAdmin(gameId, publishSeq, rope).catch((e) => console.error("publish rope failed", e)),
      publishPlay(gameId, publishSeq, playRope).catch((e) => console.error("publish rope play failed", e)),
    ]);
  }

  // The scoring transaction deliberately does not latch finishing: concurrent
  // final answers can both pre-read questionCount - 1. The conditional repair
  // below sets the P# flag and increments playersFinished exactly once.
  const repaired = fresh ? await repairTugFinish(gameId, player.playerId, game.questionCount) : false;
  const finalMeta = repaired ? await getGame(gameId) : fresh;

  if (finalMeta && finalMeta.playersFinished >= finalMeta.playerCount && finalMeta.status === "ACTIVE") {
    await finishGame(gameId).catch((e) => console.error("auto finish failed", e));
  }

  // Respond with the published seq so response and broadcast agree. finishGame()
  // allocates its own GAME_OVER sequence when the room closes; clients converge
  // on it via the snapshot/event protocol.
  return ok({
    accepted: true,
    correct,
    points,
    yourTotal: player.score + points,
    seq: publishSeq,
  });
}
