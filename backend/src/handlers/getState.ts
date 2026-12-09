import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import type { OptionKey, PlayerSnapshot, PublicQuestion } from "../../../shared/types.js";
import { pk, skQuestion } from "../lib/dynamo.js";
import { authPlayer, batchGetItems, getGame } from "../lib/store.js";
import { bad, notFound, ok, serverError, unauthorized } from "../lib/responses.js";

interface QuestionRow {
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
}

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const gameId = (event.queryStringParameters?.gameId ?? "").toUpperCase();
  if (!gameId) return bad("Missing ?gameId=");
  const [player, game] = await Promise.all([
    authPlayer(gameId, event.headers?.authorization).catch(() => null),
    getGame(gameId),
  ]);
  if (!player) return unauthorized("Invalid or expired player token");
  if (!game) return notFound("Room not found");

  let activeQuestion: PlayerSnapshot["activeQuestion"];
  if (game.gameType === "LIVE_QUIZ" && game.status === "ACTIVE" && game.currentQuestionIndex >= 0) {
    const qId = game.questionIds[game.currentQuestionIndex];
    let rows: QuestionRow[];
    try {
      rows = await batchGetItems<QuestionRow>([{ PK: pk(gameId), SK: skQuestion(qId) }]);
    } catch (err: unknown) {
      console.error("getState question read failed", err, { gameId });
      return serverError();
    }
    const full = rows[0];
    if (!full) return serverError("Question data unavailable");
    const now = Date.now();
    const deadlineMs = game.questionDeadlineAt ?? now;
    activeQuestion = {
      qId,
      text: full.text,
      options: full.options,
      index: game.currentQuestionIndex,
      deadlineMs,
      remainingMs: Math.max(0, deadlineMs - now),
      timeLimitSec: game.timeLimitSec ?? 60,
    };
  }

  let bank: PublicQuestion[] | undefined;
  if (game.gameType === "TUG_OF_WAR" && game.status !== "LOBBY") {
    // BatchGet caps at 100 keys per call — chunk for 200-question banks.
    let bankRows: QuestionRow[];
    try {
      bankRows = await batchGetItems<QuestionRow>(
        game.questionIds.map((qId) => ({ PK: pk(gameId), SK: skQuestion(qId) })),
        false,
      );
    } catch (err: unknown) {
      console.error("getState bank read failed", err, { gameId });
      return serverError();
    }
    if (bankRows.length !== game.questionIds.length) return serverError("Question bank incomplete");
    // Restore server order for stable UI (player uses their own `order` to index).
    // Explicit field pick is the sanitizer here: BatchGet returns whole Q# rows,
    // including correctOption and TTL. Never return those objects directly.
    const pos = new Map(game.questionIds.map((id, i) => [id, i]));
    bank = bankRows
      .sort((a, b) => (pos.get(a.qId) ?? 0) - (pos.get(b.qId) ?? 0))
      .map(({ qId, text, options }) => ({ qId, text, options }));
  }

  const snapshot: PlayerSnapshot = {
    gameId,
    gameType: game.gameType,
    status: game.status,
    team: player.team,
    score: player.score,
    totalTimeMs:
      game.gameType === "LIVE_QUIZ"
        ? player.totalTimeMs +
          Math.max(
            0,
            (game.currentQuestionIndex < 0
              ? 0
              : game.status === "ACTIVE"
                ? game.currentQuestionIndex
                : game.currentQuestionIndex + 1) - player.answeredCount,
          ) *
            (game.timeLimitSec ?? 60) *
            1000
        : player.totalTimeMs,
    answeredCount: player.answeredCount,
    questionCount: game.questionCount,
    order:
      game.gameType === "TUG_OF_WAR" && game.status === "LOBBY"
        ? []
        : player.order.length
          ? player.order
          : game.questionIds,
    ...(activeQuestion ? { activeQuestion } : {}),
    ...(bank ? { bank } : {}),
    seq: game.seq,
  };
  return ok(snapshot);
};
