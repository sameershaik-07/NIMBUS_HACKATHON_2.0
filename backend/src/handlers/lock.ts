import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { UpdateCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { LEADERBOARD_EVENT_TOP_N, rankPlayers } from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META } from "../lib/dynamo.js";
import { getGame } from "../lib/store.js";
import { bad, conflict, notFound, ok, unauthorized } from "../lib/responses.js";
import { publishAdmin, publishPlay } from "../lib/events.js";

/**
 * POST /games/{id}/lock — idempotent question lock (Live Quiz).
 * Called by: EventBridge Scheduler at the deadline, early-lock when all
 * answered, or the admin's Reveal/Skip button. All paths converge here;
 * the conditional update makes repeats safe.
 */
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const gameId = (event.pathParameters?.id ?? "").toUpperCase();
  let index: number | undefined;
  try {
    const body = JSON.parse(event.body ?? "{}") as { index?: number };
    if (typeof body.index === "number") index = body.index;
  } catch {
    /* ignore */
  }

  const game = await getGame(gameId);
  if (!game) return notFound("Room not found");
  if (game.gameType !== "LIVE_QUIZ") return bad("Lock is for Live Quiz only");
  const idx = index ?? game.currentQuestionIndex;
  if (idx < 0) return bad("No active question");

  const upd = await ddb
    .send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: SK_META },
        UpdateExpression: "SET #st = :res ADD #seq :one",
        ConditionExpression: "#st = :active AND currentQuestionIndex = :idx",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq" },
        ExpressionAttributeValues: { ":res": "QUESTION_RESULTS", ":active": "ACTIVE", ":idx": idx, ":one": 1 },
        ReturnValues: "ALL_NEW",
      }),
    )
    .catch(() => null);
  if (!upd) return ok({ locked: false, already: true }); // already locked / moved on
  const seq = (upd.Attributes as { seq: number }).seq;

  // Everyone who didn't answer gets +T to totalTimeMs so they rank below answerers.
  const T = game.timeLimitSec ?? 60;
  const pages = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :p)",
      ExpressionAttributeValues: { ":pk": pk(gameId), ":p": "P#" },
      ProjectionExpression: "playerId, #n, score, totalTimeMs, answeredCount",
      ExpressionAttributeNames: { "#n": "name" },
    }),
  );
  const rows = (pages.Items ?? []) as {
    playerId: string;
    name: string;
    score: number;
    totalTimeMs: number;
    answeredCount: number;
  }[];

  const qId = game.questionIds[idx];
  // Late/non-answerers: answeredCount <= idx means they missed this question.
  for (const r of rows) {
    if (r.answeredCount <= idx) {
      r.totalTimeMs += T * 1000;
      await ddb
        .send(
          new UpdateCommand({
            TableName: TABLE_NAME,
            Key: { PK: pk(gameId), SK: `P#${r.playerId}` },
            UpdateExpression: "ADD totalTimeMs :t",
            ExpressionAttributeValues: { ":t": T * 1000 },
          }),
        )
        .catch((e) => console.error("timeout penalty failed", r.playerId, e));
    }
  }

  const leaderboard = rankPlayers(rows);

  // Reveal correct answer on the play channel ONLY at lock time.
  const qRow = await ddb
    .send(new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND SK = :sk",
      ExpressionAttributeValues: { ":pk": pk(gameId), ":sk": `Q#${qId}` },
    }))
    .then((r) => r.Items?.[0] as { correctOption: "A" | "B" | "C" | "D" } | undefined)
    .catch(() => undefined);

  if (qRow) {
    await publishPlay(gameId, seq, { type: "QUESTION_LOCKED", qId, index: idx, correctOption: qRow.correctOption }).catch(
      (e) => console.error("publish locked failed", e),
    );
  }
  await publishAdmin(gameId, seq, {
    type: "LEADERBOARD_UPDATE",
    leaderboard: leaderboard.slice(0, LEADERBOARD_EVENT_TOP_N),
    qId,
    index: idx,
  }).catch((e) => console.error("publish leaderboard failed", e));

  return ok({ locked: true, seq, leaderboard });
};

export const _auth = unauthorized;
export const _conflict = conflict;
