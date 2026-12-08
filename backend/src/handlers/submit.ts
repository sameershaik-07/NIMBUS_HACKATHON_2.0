import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { TransactWriteCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import {
  quizPointsForAnswer,
  ropeOffset,
  SubmitRequestSchema,
  type OptionKey,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skPlayer, skQuestion, skAnswer, ttl24h } from "../lib/dynamo.js";
import { authPlayer, getGame } from "../lib/store.js";
import { bad, conflict, notFound, ok, serverError, unauthorized } from "../lib/responses.js";
import { publishAdmin, publishPlay } from "../lib/events.js";
import { handler as lockHandler } from "./lock.js";
import { finishGame } from "../lib/finishGame.js";

function arrivalMs(event: Parameters<APIGatewayProxyHandlerV2>[0]): number {
  const t = (event.requestContext as unknown as { timeEpoch?: unknown })?.timeEpoch;
  return typeof t === "number" ? t : Date.now();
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

  const player = await authPlayer(gameId, event.headers?.authorization).catch(() => null);
  if (!player) return unauthorized("Invalid or expired player token");
  const game = await getGame(gameId);
  if (!game) return notFound("Room not found");
  if (game.status !== "ACTIVE") return conflict("Game is not accepting answers right now");

  const now = arrivalMs(event);

  // Idempotency fast-path: already answered? The TransactWrite below still
  // enforces Put A# condition attribute_not_exists, so this read is only an
  // optimization — correctness never depends on it.
  const prior = await ddb
    .send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: skAnswer(player.playerId, qId) } }))
    .catch(() => null);
  if (prior?.Item) {
    const p = prior.Item as { correct: boolean; points: number };
    return ok({ accepted: true, duplicate: true, correct: p.correct, points: p.points, yourTotal: player.score, seq: game.seq });
  }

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
    .send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: skQuestion(qId) } }))
    .then((r) => r.Item as { correctOption: OptionKey } | undefined);
  if (!q) return notFound("Question not found");

  const correct = option === q.correctOption;
  const elapsedMs = Math.max(0, now - game.questionStartedAt);
  const points = quizPointsForAnswer({ correct, elapsedMs, timeLimitSec: T });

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
              UpdateExpression: "ADD answeredThisQuestion :one, #seq :one",
              ConditionExpression: "currentQuestionIndex = :idx AND #st = :active",
              ExpressionAttributeNames: { "#seq": "seq", "#st": "status" },
              ExpressionAttributeValues: { ":one": 1, ":idx": game.currentQuestionIndex, ":active": "ACTIVE" },
            },
          },
        ],
      }),
    );
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === "TransactionCanceledException") {
      // Lost a race. Re-read the answer row to distinguish "duplicate submit"
      // (return the recorded result) from "question locked under us".
      const raced = await ddb
        .send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: skAnswer(player.playerId, qId) } }))
        .catch(() => null);
      const rec = raced?.Item as { correct: boolean; points: number } | undefined;
      if (rec) return ok({ accepted: true, duplicate: true, correct: rec.correct, points: rec.points, yourTotal: player.score, seq: game.seq });
      return ok({ accepted: false, duplicate: false, yourTotal: player.score, seq: game.seq });
    }
    console.error("quiz submit failed", err);
    return serverError();
  }

  const fresh = await getGame(gameId);
  const seq = fresh?.seq ?? game.seq + 1;
  const answered = fresh?.answeredThisQuestion ?? 0;
  publishAdmin(gameId, seq, {
    type: "ANSWER_PROGRESS",
    answered,
    total: game.playerCount,
    qId,
    index: game.currentQuestionIndex,
  }).catch((e) => console.error("publish progress failed", e));

  // Early lock when everyone answered — invoke the lock handler in-process
  // (no HTTP self-call, so no API Gateway circular dependency at deploy).
  if (fresh && answered >= fresh.playerCount && fresh.status === "ACTIVE") {
    const fakeEvent = {
      pathParameters: { id: gameId },
      body: JSON.stringify({ index: game.currentQuestionIndex }),
      requestContext: {},
      headers: {},
    } as unknown as Parameters<typeof lockHandler>[0];
    await Promise.resolve(lockHandler(fakeEvent, {} as never, (() => undefined) as never)).catch(
      (e: unknown) => console.error("early lock failed", e),
    );
  }

  return ok({ accepted: true, correct, points, yourTotal: player.score + points, seq });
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
    .send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: skQuestion(qId) } }))
    .then((r) => r.Item as { correctOption: OptionKey } | undefined);
  if (!q) return notFound("Question not found");

  const correct = option === q.correctOption;
  const points = correct ? game.pointsPerQuestion : 0;
  const elapsedMs = Math.max(0, now - (player.lastStepAt || game.createdAt));
  const willFinish = player.answeredCount + 1 >= game.questionCount;
  const scoreAttr = player.team === "A" ? "teamAScore" : "teamBScore";
  const timeAttr = player.team === "A" ? "teamATimeMs" : "teamBTimeMs";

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
              UpdateExpression:
                "ADD score :p, totalTimeMs :e, answeredCount :one SET lastStepAt = :now, finished = :fin",
              ExpressionAttributeValues: {
                ":p": points,
                ":e": elapsedMs,
                ":one": 1,
                ":now": now,
                ":fin": willFinish,
              },
            },
          },
          {
            Update: {
              TableName: TABLE_NAME,
              Key: { PK: pk(gameId), SK: SK_META },
              UpdateExpression: `ADD ${scoreAttr} :p, ${timeAttr} :e, #seq :one${willFinish ? ", playersFinished :one" : ""}`,
              ConditionExpression: "#st = :active",
              ExpressionAttributeNames: { "#st": "status", "#seq": "seq" },
              ExpressionAttributeValues: { ":p": points, ":e": elapsedMs, ":one": 1, ":active": "ACTIVE" },
            },
          },
        ],
      }),
    );
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === "TransactionCanceledException") {
      // Lost a race. Re-read to distinguish a duplicate from a mid-flight finish.
      const raced = await ddb
        .send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: skAnswer(player.playerId, qId) } }))
        .catch(() => null);
      const rec = raced?.Item as { correct: boolean; points: number } | undefined;
      if (rec) return ok({ accepted: true, duplicate: true, correct: rec.correct, points: rec.points, yourTotal: player.score, seq: game.seq });
      return ok({ accepted: false, duplicate: false, yourTotal: player.score, seq: game.seq });
    }
    console.error("tug submit failed", err);
    return serverError();
  }

  const fresh = await getGame(gameId);
  const seq = fresh?.seq ?? game.seq + 1;

  if (correct && fresh) {
    // Rope sync goes to BOTH channels (Doomsday Arena: same rope on
    // projector and phones). Scores only — never answers.
    const rope = {
      type: "ROPE_UPDATE" as const,
      teamAScore: fresh.teamAScore,
      teamBScore: fresh.teamBScore,
      ropeOffset: ropeOffset(fresh.teamAScore, fresh.teamBScore, game.pointsPerQuestion),
      lastScorerName: player.name,
      lastScorerTeam: player.team as "A" | "B",
    };
    publishAdmin(gameId, seq, rope).catch((e) => console.error("publish rope failed", e));
    const { lastScorerTeam: _t, ...playRope } = rope;
    publishPlay(gameId, seq, playRope).catch((e) => console.error("publish rope play failed", e));
  }

  if (fresh && fresh.playersFinished >= fresh.playerCount && fresh.status === "ACTIVE") {
    await finishGame(gameId).catch((e) => console.error("auto finish failed", e));
  }

  return ok({ accepted: true, correct, points, yourTotal: player.score + points, seq });
}
