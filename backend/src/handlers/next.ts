import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { GetCommand, UpdateCommand, type UpdateCommandOutput } from "@aws-sdk/lib-dynamodb";
import type { OptionKey } from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skQuestion } from "../lib/dynamo.js";
import { getGame } from "../lib/store.js";
import { bad, conflict, notFound, ok, serverError, unauthorized } from "../lib/responses.js";
import { publishAdmin, publishPlay } from "../lib/events.js";
import { scheduleLock } from "../lib/scheduler.js";

/** POST /games/{id}/next — advance the Live Quiz to the next question (or finish). */
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const adminSub =
    // @ts-expect-error authorizer shape varies
    event.requestContext?.authorizer?.jwt?.claims?.sub ??
    // @ts-expect-error
    event.requestContext?.authorizer?.claims?.sub;
  if (!adminSub) return unauthorized("Admin login required");
  const gameId = (event.pathParameters?.id ?? "").toUpperCase();
  const game = await getGame(gameId);
  if (!game) return notFound("Room not found");
  if (game.adminSub !== adminSub) return unauthorized("Not your room");
  if (game.gameType !== "LIVE_QUIZ") return bad("Next is for Live Quiz only");
  if (game.status !== "QUESTION_RESULTS") return conflict("Lock the current question first");

  const nextIdx = game.currentQuestionIndex + 1;
  if (nextIdx >= game.questionCount) {
    const { finishGame } = await import("../lib/finishGame.js");
    await finishGame(gameId);
    return ok({ finished: true });
  }

  const qId = game.questionIds[nextIdx];
  const question = await ddb
    .send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: skQuestion(qId) },
        ConsistentRead: true,
      }),
    )
    .catch((err: unknown) => {
      console.error("next question read failed", err, { gameId, index: nextIdx });
      return null;
    });
  const q = question?.Item as { text: string; options: Record<OptionKey, string> } | undefined;
  if (!q) return serverError("Question data unavailable");

  const now = Date.now();
  const T = game.timeLimitSec ?? 60;
  const deadline = now + T * 1000;
  let upd: UpdateCommandOutput;
  try {
    upd = await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: SK_META },
        UpdateExpression:
          "SET currentQuestionIndex = :idx, questionStartedAt = :now, questionDeadlineAt = :dl, answeredThisQuestion = :zero, #st = :active ADD #seq :one",
        ConditionExpression: "#st = :res AND currentQuestionIndex = :cur AND #ttl > :ttl",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq", "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":idx": nextIdx,
          ":now": now,
          ":dl": deadline,
          ":zero": 0,
          ":active": "ACTIVE",
          ":res": "QUESTION_RESULTS",
          ":cur": game.currentQuestionIndex,
          ":one": 1,
          ":ttl": Math.floor(now / 1000),
        },
        ReturnValues: "ALL_NEW",
      }),
    );
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
      return conflict("State changed, refresh admin view");
    }
    console.error("next state update failed", err, { gameId, index: nextIdx });
    return serverError();
  }
  const seq = (upd.Attributes as { seq: number }).seq;

  await Promise.all([
    publishPlay(gameId, seq, {
      type: "QUESTION_PUSHED",
      qId,
      index: nextIdx,
      text: q.text,
      options: q.options,
      timeLimitSec: T,
      deadlineMs: deadline,
    }).catch((e) => console.error("publish next failed", e)),
    publishAdmin(gameId, seq, { type: "ANSWER_PROGRESS", answered: 0, total: game.playerCount, qId, index: nextIdx }).catch(
      () => undefined,
    ),
    scheduleLock(gameId, nextIdx, deadline),
  ]);
  return ok({ index: nextIdx, seq });
};
