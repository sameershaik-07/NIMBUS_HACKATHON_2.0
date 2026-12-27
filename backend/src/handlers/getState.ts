import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import {
  quizQuestionsPresented,
  rankQuizPlayers,
  isExcludedFromResults,
  DEVICE_ID_HEADER,
  type OptionKey,
  type PlayerSnapshot,
  type PublicQuestion,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, skPlayer, skQuestion } from "../lib/dynamo.js";
import { authPlayer, batchGetItems, getGame, getSourceIp, listPlayers } from "../lib/store.js";
import { bad, notFound, ok, serverError, unauthorized } from "../lib/responses.js";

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

/** Best-effort last-seen refresh. Never fails the response — polling converges anyway. */
function refreshLastSeen(
  event: Parameters<APIGatewayProxyHandlerV2>[0],
  gameId: string,
  playerId: string,
): void {
  try {
    const t = (event.requestContext as unknown as { timeEpoch?: unknown })?.timeEpoch;
    const now = typeof t === "number" ? t : Date.now();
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
      .catch(() => console.debug("[skip] getState last-seen refresh failed", { gameId }));
  } catch {
    console.debug("[skip] getState last-seen refresh failed", { gameId });
  }
}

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
    authPlayer(gameId, event.headers?.authorization, deviceIdOf(event)).catch(() => null),
    getGame(gameId),
  ]);
  if (!player) return unauthorized("Invalid or expired player token");
  if (!game) return notFound("Room not found");
  refreshLastSeen(event, gameId, player.playerId);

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
        fullscreenWarnings?: number;
      }>(gameId, "playerId, #n, score, totalTimeMs, answeredCount, fullscreenWarnings");
      const top = rankQuizPlayers(
        rows,
        quizQuestionsPresented(game.status, game.currentQuestionIndex),
        game.timeLimitSec ?? 60,
      )[0];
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
          Math.max(0, quizQuestionsPresented(game.status, game.currentQuestionIndex) - player.answeredCount) *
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
    fullscreenWarnings: player.fullscreenWarnings ?? 0,
    excludedFromResults: isExcludedFromResults(player.fullscreenWarnings),
    unsupportedBrowserPolicy: game.unsupportedBrowserPolicy ?? "ALLOW",
    seq: game.seq,
  };
  return ok(snapshot);
};
