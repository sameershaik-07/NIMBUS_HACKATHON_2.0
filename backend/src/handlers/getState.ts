import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import {
  rankQuizPlayers,
  type OptionKey,
  type PlayerSnapshot,
  type PublicQuestion,
} from "../../../shared/types.js";
import { pk, skQuestion } from "../lib/dynamo.js";
import { authPlayer, batchGetItems, getGame, listPlayers } from "../lib/store.js";
import { bad, notFound, ok, serverError, unauthorized } from "../lib/responses.js";

interface QuestionRow {
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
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
  let lastReveal: PlayerSnapshot["lastReveal"];
  const currentQId =
    game.currentQuestionIndex >= 0 ? game.questionIds[game.currentQuestionIndex] : undefined;
  const needsCurrentRow =
    game.gameType === "LIVE_QUIZ" &&
    !!currentQId &&
    (game.status === "ACTIVE" || game.status === "QUESTION_RESULTS");
  let currentRow: QuestionRow | undefined;
  if (needsCurrentRow && currentQId) {
    let rows: QuestionRow[];
    try {
      rows = await batchGetItems<QuestionRow>([{ PK: pk(gameId), SK: skQuestion(currentQId) }]);
    } catch (err: unknown) {
      console.error("getState question read failed", err, { gameId });
      return serverError();
    }
    currentRow = rows[0];
    if (!currentRow) return serverError("Question data unavailable");
  }

  if (game.gameType === "LIVE_QUIZ" && game.status === "ACTIVE" && currentRow) {
    const now = Date.now();
    const deadlineMs = game.questionDeadlineAt ?? now;
    activeQuestion = {
      qId: currentRow.qId,
      text: currentRow.text,
      options: currentRow.options,
      index: game.currentQuestionIndex,
      deadlineMs,
      remainingMs: Math.max(0, deadlineMs - now),
      timeLimitSec: game.timeLimitSec ?? 60,
    };
  } else if (game.gameType === "LIVE_QUIZ" && game.status === "QUESTION_RESULTS" && currentRow) {
    // Safe post-lock: the question can no longer be answered, so the key may
    // be shown to players even if they missed the QUESTION_LOCKED broadcast.
    lastReveal = {
      qId: currentRow.qId,
      index: game.currentQuestionIndex,
      correctOption: currentRow.correctOption,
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

  let finale: PlayerSnapshot["finale"];
  if (game.status === "FINISHED") {
    if (game.gameType === "TUG_OF_WAR") {
      const winningTeam: "A" | "B" =
        game.teamAScore !== game.teamBScore
          ? game.teamAScore > game.teamBScore
            ? "A"
            : "B"
          : game.teamATimeMs <= game.teamBTimeMs
            ? "A"
            : "B";
      finale = {
        winnerText: `Team ${winningTeam} Wins! (${winningTeam === "A" ? game.teamAScore : game.teamBScore} pts)`,
        winningTeam,
      };
    } else {
      const rows = await listPlayers<{
        playerId: string;
        name: string;
        score: number;
        totalTimeMs: number;
        answeredCount: number;
      }>(gameId, "playerId, #n, score, totalTimeMs, answeredCount");
      const top = rankQuizPlayers(rows, game.questionCount, game.timeLimitSec ?? 60)[0];
      finale = { winnerText: top ? `${top.name} Wins! (${top.score} pts)` : "Game over" };
    }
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
    ...(lastReveal ? { lastReveal } : {}),
    ...(bank ? { bank } : {}),
    ...(finale ? { finale } : {}),
    seq: game.seq,
  };
  return ok(snapshot);
};
