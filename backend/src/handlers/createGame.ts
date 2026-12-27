import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { DeleteCommand, PutCommand, BatchWriteCommand } from "@aws-sdk/lib-dynamodb";
import {
  CreateGameRequestSchema,
  type CreateGameResponse,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skQuestion, ttl24h } from "../lib/dynamo.js";
import { newRoomCode, newId } from "../lib/identity.js";
import { bad, created, serverError, unauthorized } from "../lib/responses.js";

const FRONTEND_BASE = process.env.FRONTEND_BASE_URL ?? "https://nimbus-arena.example.com";

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const adminSub =
    // @ts-expect-error authorizer shape varies
    event.requestContext?.authorizer?.jwt?.claims?.sub ??
    // @ts-expect-error
    event.requestContext?.authorizer?.claims?.sub;
  if (!adminSub) return unauthorized("Admin login required");

  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return bad("Invalid JSON body");
  }
  const parsed = CreateGameRequestSchema.safeParse(body);
  if (!parsed.success) return bad("Invalid question bank", parsed.error.flatten());
  const { gameType, questions, timeLimitSec, pointsPerQuestion, unsupportedBrowserPolicy } = parsed.data;
  if (gameType === "LIVE_QUIZ" && !timeLimitSec) return bad("timeLimitSec is required for LIVE_QUIZ");
  if (gameType === "TUG_OF_WAR" && questions.length < 1) return bad("Need at least 1 question");

  const questionIds = questions.map((_, i) => `q${i + 1}`);
  const now = Date.now();

  for (let attempt = 0; attempt < 5; attempt++) {
    const gameId = newRoomCode();
    try {
      await ddb.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            PK: pk(gameId),
            SK: SK_META,
            gameId,
            gameType,
            status: "LOBBY",
            adminSub,
            questionIds,
            questionCount: questions.length,
            timeLimitSec: timeLimitSec ?? 60,
            pointsPerQuestion: pointsPerQuestion ?? 10,
            unsupportedBrowserPolicy:
              gameType === "LIVE_QUIZ" ? (unsupportedBrowserPolicy ?? "ALLOW") : "ALLOW",
            currentQuestionIndex: -1,
            answeredThisQuestion: 0,
            teamACount: 0,
            teamBCount: 0,
            teamAScore: 0,
            teamBScore: 0,
            teamATimeMs: 0,
            teamBTimeMs: 0,
            playerCount: 0,
            playersFinished: 0,
            seq: 0,
            createdAt: now,
            ttl: ttl24h(),
          },
          ConditionExpression: "attribute_not_exists(PK)",
        }),
      );

      // Questions as separate items (avoids 400KB single-item limit).
      const chunkSize = 25;
      try {
        for (let i = 0; i < questions.length; i += chunkSize) {
          const chunk = questions.slice(i, i + chunkSize);
          let pending = chunk.map((q, j) => ({
            PutRequest: {
              Item: {
                PK: pk(gameId),
                SK: skQuestion(questionIds[i + j]),
                qId: questionIds[i + j],
                text: q.text,
                options: q.options,
                correctOption: q.correctOption,
                ttl: ttl24h(),
              },
            },
          }));
          for (let attempt = 0; pending.length > 0; attempt++) {
            const result = await ddb.send(
              new BatchWriteCommand({ RequestItems: { [TABLE_NAME]: pending } }),
            );
            pending = (result.UnprocessedItems?.[TABLE_NAME] ?? []) as typeof pending;
            if (pending.length > 0) {
              if (attempt >= 4) throw new Error(`Question batch left ${pending.length} unprocessed items`);
              const delayMs = 25 * 2 ** attempt + Math.floor(Math.random() * 25);
              await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
          }
        }
      } catch (bankErr) {
        // Don't leave an orphan META with a partial bank — roll back the room.
        await ddb
          .send(new DeleteCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: SK_META } }))
          .catch(() => undefined);
        throw bankErr;
      }

      const res: CreateGameResponse = {
        gameId,
        roomCode: gameId,
        joinUrl: `${FRONTEND_BASE}/join/${gameId}`,
        gameType,
        questionCount: questions.length,
      };
      return created(res);
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") continue;
      console.error("createGame failed", err, { requestId: newId("req-") });
      return serverError();
    }
  }
  return serverError("Could not allocate room code, retry");
};
