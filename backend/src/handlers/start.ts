import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { QueryCommand, UpdateCommand, BatchGetCommand } from "@aws-sdk/lib-dynamodb";
import { shuffled, toPublicQuestion, type OptionKey } from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skPlayer, skQuestion, ttl24h } from "../lib/dynamo.js";
import { getGame } from "../lib/store.js";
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
  const out: QRow[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const got = await ddb.send(
      new BatchGetCommand({
        RequestItems: { [TABLE_NAME]: { Keys: chunk.map((qId) => ({ PK: pk(gameId), SK: skQuestion(qId) })) } },
      }),
    );
    out.push(...((got.Responses?.[TABLE_NAME] ?? []) as unknown as QRow[]));
  }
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
  if (!bank.length) return serverError("Question bank missing");

  if (game.gameType === "TUG_OF_WAR") {
    // Assign per-player Fisher-Yates orders.
    const players = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :p)",
        ExpressionAttributeValues: { ":pk": pk(gameId), ":p": "P#" },
        ProjectionExpression: "playerId",
      }),
    );
    const ids = ((players.Items ?? []) as { playerId: string }[]).map((p) => p.playerId);
    // Apply orders with targeted updates (keeps the rest of each player row intact).
    for (const playerId of ids) {
      await ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: pk(gameId), SK: skPlayer(playerId) },
          UpdateExpression: "SET #o = :o, lastStepAt = :now",
          ExpressionAttributeNames: { "#o": "order" },
          ExpressionAttributeValues: { ":o": shuffled(game.questionIds), ":now": Date.now() },
        }),
      );
    }

    const updated = await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: SK_META },
        UpdateExpression: "SET #st = :active ADD #seq :one",
        ConditionExpression: "#st = :lobby",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq" },
        ExpressionAttributeValues: { ":active": "ACTIVE", ":lobby": "LOBBY", ":one": 1 },
        ReturnValues: "ALL_NEW",
      }),
    ).catch(() => null);
    if (!updated) return conflict("Already started");
    const seq = (updated.Attributes as { seq: number }).seq;

    const publicBank = bank.map(toPublicQuestion);
    // Players fetch the sanitized bank via GET /state (bank included when ACTIVE).
    await publishPlay(gameId, seq, { type: "GAME_STARTED", gameType: "TUG_OF_WAR", questionCount: bank.length }).catch(
      (e) => console.error("publish start failed", e),
    );
    void ttl24h;
    return ok({ started: true, seq, bank: publicBank });
  }

  // LIVE_QUIZ — push question 1.
  const now = Date.now();
  const T = game.timeLimitSec ?? 60;
  const deadline = now + T * 1000;
  const upd = await ddb
    .send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: SK_META },
        UpdateExpression:
          "SET #st = :active, currentQuestionIndex = :zero, questionStartedAt = :now, questionDeadlineAt = :dl, answeredThisQuestion = :zero ADD #seq :one",
        ConditionExpression: "#st = :lobby",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq" },
        ExpressionAttributeValues: { ":active": "ACTIVE", ":lobby": "LOBBY", ":zero": 0, ":now": now, ":dl": deadline, ":one": 1 },
        ReturnValues: "ALL_NEW",
      }),
    )
    .catch(() => null);
  if (!upd) return conflict("Already started");
  const seq = (upd.Attributes as { seq: number }).seq;
  const q = bank[0];
  await publishPlay(gameId, seq, {
    type: "QUESTION_PUSHED",
    qId: q.qId,
    index: 0,
    text: q.text,
    options: q.options,
    timeLimitSec: T,
    deadlineMs: deadline,
  }).catch((e) => console.error("publish q1 failed", e));
  await publishAdmin(gameId, seq, { type: "ANSWER_PROGRESS", answered: 0, total: game.playerCount, qId: q.qId, index: 0 }).catch(
    () => undefined,
  );
  await scheduleLock(gameId, 0, deadline);
  return ok({ started: true, seq, index: 0 });
};
