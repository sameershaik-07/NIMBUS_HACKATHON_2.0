import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { UpdateCommand, type UpdateCommandOutput } from "@aws-sdk/lib-dynamodb";
import { toPublicQuestion, type OptionKey } from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skQuestion } from "../lib/dynamo.js";
import { batchGetItems, getGame } from "../lib/store.js";
import { bad, conflict, notFound, ok, serverError, unauthorized } from "../lib/responses.js";
import { publishAdmin, publishPlay } from "../lib/events.js";
import { scheduleLock } from "../lib/scheduler.js";

function adminSubOf(event: Parameters<APIGatewayProxyHandlerV2>[0]): string | null {
  return (
    // @ts-expect-error authorizer shape varies
    event.requestContext?.authorizer?.jwt?.claims?.sub ??
    // @ts-expect-error
    event.requestContext?.authorizer?.claims?.sub ??
    null
  );
}

interface QRow {
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
}

async function loadBank(gameId: string, ids: string[]): Promise<QRow[]> {
  const out = await batchGetItems<QRow>(ids.map((qId) => ({ PK: pk(gameId), SK: skQuestion(qId) })));
  const pos = new Map(ids.map((id, i) => [id, i]));
  return out.sort((a, b) => (pos.get(a.qId) ?? 0) - (pos.get(b.qId) ?? 0));
}

/** POST /games/{id}/start — Tug: shuffle + broadcast bank. Quiz: push Q1 + arm timer. */
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const adminSub = adminSubOf(event);
  if (!adminSub) return unauthorized("Admin login required");
  const gameId = (event.pathParameters?.id ?? "").toUpperCase();
  const game = await getGame(gameId);
  if (!game) return notFound("Room not found");
  if (game.adminSub !== adminSub) return unauthorized("Not your room");
  if (game.status !== "LOBBY") return conflict("Game already started");
  if (game.playerCount < 1) return bad("No players joined yet");
  if (game.gameType === "TUG_OF_WAR" && (game.teamACount < 1 || game.teamBCount < 1)) {
    return bad("Tug of War needs at least 1 player in each team");
  }

  const bank = await loadBank(gameId, game.questionIds);
  if (bank.length !== game.questionIds.length) return serverError("Question bank incomplete");
  const now = Date.now();
  const ttlNow = Math.floor(now / 1000);

  if (game.gameType === "TUG_OF_WAR") {
    let updated: UpdateCommandOutput;
    try {
      updated = await ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: pk(gameId), SK: SK_META },
          UpdateExpression: "SET #st = :active, startedAt = :now ADD #seq :one",
          ConditionExpression: "#st = :lobby AND #ttl > :ttl",
          ExpressionAttributeNames: { "#st": "status", "#seq": "seq", "#ttl": "ttl" },
          ExpressionAttributeValues: { ":active": "ACTIVE", ":lobby": "LOBBY", ":one": 1, ":now": now, ":ttl": ttlNow },
          ReturnValues: "ALL_NEW",
        }),
      );
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") return conflict("Already started");
      console.error("start tug state update failed", err, { gameId });
      return serverError();
    }
    const seq = (updated.Attributes as { seq: number }).seq;

    const publicBank = bank.map(toPublicQuestion);
    // Players fetch the sanitized bank via GET /state (bank included when ACTIVE).
    await publishPlay(gameId, seq, { type: "GAME_STARTED", gameType: "TUG_OF_WAR", questionCount: bank.length }).catch(
      (e) => console.error("publish start failed", e),
    );
    return ok({ started: true, seq, bank: publicBank });
  }

  // LIVE_QUIZ — push question 1.
  const T = game.timeLimitSec ?? 60;
  const deadline = now + T * 1000;
  let upd: UpdateCommandOutput;
  try {
    upd = await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: SK_META },
        UpdateExpression:
          "SET #st = :active, startedAt = :now, currentQuestionIndex = :zero, questionStartedAt = :now, questionDeadlineAt = :dl, answeredThisQuestion = :zero ADD #seq :one",
        ConditionExpression: "#st = :lobby AND #ttl > :ttl",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq", "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":active": "ACTIVE",
          ":lobby": "LOBBY",
          ":zero": 0,
          ":now": now,
          ":dl": deadline,
          ":one": 1,
          ":ttl": ttlNow,
        },
        ReturnValues: "ALL_NEW",
      }),
    );
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === "ConditionalCheckFailedException") return conflict("Already started");
    console.error("start quiz state update failed", err, { gameId });
    return serverError();
  }
  const seq = (upd.Attributes as { seq: number }).seq;
  const q = bank[0];
  await Promise.all([
    publishPlay(gameId, seq, {
      type: "QUESTION_PUSHED",
      qId: q.qId,
      index: 0,
      text: q.text,
      options: q.options,
      timeLimitSec: T,
      deadlineMs: deadline,
    }).catch((e) => console.error("publish q1 failed", e)),
    publishAdmin(gameId, seq, { type: "ANSWER_PROGRESS", answered: 0, total: game.playerCount, qId: q.qId, index: 0 }).catch(
      () => undefined,
    ),
    scheduleLock(gameId, 0, deadline),
  ]);
  return ok({ started: true, seq, index: 0 });
};
