import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { BatchGetCommand } from "@aws-sdk/lib-dynamodb";
import type { OptionKey, PlayerSnapshot, PublicQuestion } from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, skQuestion } from "../lib/dynamo.js";
import { authPlayer, getGame } from "../lib/store.js";
import { bad, notFound, ok, unauthorized } from "../lib/responses.js";

interface QuestionRow {
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
}

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const gameId = (event.queryStringParameters?.gameId ?? "").toUpperCase();
  if (!gameId) return bad("Missing ?gameId=");
  const player = await authPlayer(gameId, event.headers?.authorization).catch(() => null);
  if (!player) return unauthorized("Invalid or expired player token");
  const game = await getGame(gameId);
  if (!game) return notFound("Room not found");

  let activeQuestion: PlayerSnapshot["activeQuestion"];
  if (game.gameType === "LIVE_QUIZ" && game.status === "ACTIVE" && game.currentQuestionIndex >= 0) {
    const qId = game.questionIds[game.currentQuestionIndex];
    const got = await ddb
      .send(
        new BatchGetCommand({
          RequestItems: { [TABLE_NAME]: { Keys: [{ PK: pk(gameId), SK: skQuestion(qId) }] } },
        }),
      )
      .catch(() => null);
    const full = (got?.Responses?.[TABLE_NAME]?.[0] ?? null) as unknown as QuestionRow | null;
    if (full) {
      const deadlineMs = game.questionDeadlineAt ?? Date.now();
      activeQuestion = {
        qId,
        text: full.text,
        options: full.options,
        index: game.currentQuestionIndex,
        deadlineMs,
        remainingMs: Math.max(0, deadlineMs - Date.now()),
        timeLimitSec: game.timeLimitSec ?? 60,
      };
    }
  }

  let bank: PublicQuestion[] | undefined;
  if (game.gameType === "TUG_OF_WAR" && game.status !== "LOBBY") {
    // BatchGet caps at 100 keys per call — chunk for 200-question banks.
    const bankRows: QuestionRow[] = [];
    for (let i = 0; i < game.questionIds.length; i += 100) {
      const chunk = game.questionIds.slice(i, i + 100);
      const got = await ddb
        .send(
          new BatchGetCommand({
            RequestItems: {
              [TABLE_NAME]: { Keys: chunk.map((qId) => ({ PK: pk(gameId), SK: skQuestion(qId) })) },
            },
          }),
        )
        .catch(() => null);
      bankRows.push(
        ...(((got?.Responses?.[TABLE_NAME] ?? []) as unknown as QuestionRow[]).map(({ qId, text, options }) => ({
          qId,
          text,
          options,
        })) as QuestionRow[]),
      );
    }
    // Restore server order for stable UI (player uses their own `order` to index).
    const pos = new Map(game.questionIds.map((id, i) => [id, i]));
    bank = bankRows.sort((a, b) => (pos.get(a.qId) ?? 0) - (pos.get(b.qId) ?? 0));
  }

  const snapshot: PlayerSnapshot = {
    gameId,
    gameType: game.gameType,
    status: game.status,
    team: player.team,
    score: player.score,
    totalTimeMs: player.totalTimeMs,
    answeredCount: player.answeredCount,
    questionCount: game.questionCount,
    order: player.order.length ? player.order : game.questionIds,
    ...(activeQuestion ? { activeQuestion } : {}),
    ...(bank ? { bank } : {}),
    seq: game.seq,
  };
  return ok(snapshot);
};
