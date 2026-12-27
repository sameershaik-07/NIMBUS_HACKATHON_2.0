import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { BatchGetCommand } from "@aws-sdk/lib-dynamodb";
import {
  quizQuestionsPresented,
  rankPlayers,
  rankQuizPlayers,
  isExcludedFromResults,
  ropeOffset,
  type AdminSnapshot,
  type LeaderboardEntry,
  type OptionKey,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, skQuestion } from "../lib/dynamo.js";
import { getGame, listPlayers } from "../lib/store.js";
import { notFound, ok, unauthorized } from "../lib/responses.js";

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

  const rows = await listPlayers<{
    playerId: string;
    name: string;
    team: "A" | "B" | "SOLO";
    score: number;
    totalTimeMs: number;
    answeredCount: number;
    finished: boolean;
    fullscreenWarnings?: number;
  }>(gameId, "playerId, #n, team, score, totalTimeMs, answeredCount, finished, fullscreenWarnings");

  const questionsPresented = quizQuestionsPresented(game.status, game.currentQuestionIndex);
  const leaderboard: LeaderboardEntry[] =
    game.gameType === "LIVE_QUIZ"
      ? rankQuizPlayers(rows, questionsPresented, game.timeLimitSec ?? 60)
      : rankPlayers(rows);
  const excludedPlayers =
    game.gameType === "LIVE_QUIZ"
      ? rows
          .filter((row) => isExcludedFromResults(row.fullscreenWarnings))
          .map((row) => ({ playerId: row.playerId, name: row.name }))
      : [];
  // Current question for the admin header, WITH the answer key (admin-only).
  let currentQ: AdminSnapshot["currentQuestion"];
  if (game.currentQuestionIndex >= 0 && game.currentQuestionIndex < game.questionIds.length) {
    const qId = game.questionIds[game.currentQuestionIndex];
    const got = await ddb
      .send(
        new BatchGetCommand({
          RequestItems: { [TABLE_NAME]: { Keys: [{ PK: pk(gameId), SK: skQuestion(qId) }] } },
        }),
      )
      .catch(() => null);
    const row = got?.Responses?.[TABLE_NAME]?.[0] as
      | { qId: string; text: string; options: Record<OptionKey, string>; correctOption: OptionKey }
      | undefined;
    if (row) currentQ = { qId: row.qId, text: row.text, options: row.options, correctOption: row.correctOption };
  }
  const snap: AdminSnapshot = {
    gameId,
    gameType: game.gameType,
    status: game.status,
    questionCount: game.questionCount,
    currentQuestionIndex: game.currentQuestionIndex,
    timeLimitSec: game.timeLimitSec,
    playerCount: game.playerCount,
    playersFinished: game.playersFinished,
    answeredThisQuestion: game.answeredThisQuestion,
    teamA: { count: game.teamACount, score: game.teamAScore, totalTimeMs: game.teamATimeMs },
    teamB: { count: game.teamBCount, score: game.teamBScore, totalTimeMs: game.teamBTimeMs },
    ropeOffset: game.gameType === "TUG_OF_WAR" ? ropeOffset(game.teamAScore, game.teamBScore, game.pointsPerQuestion) : 0,
    leaderboard,
    excludedPlayers,
    unsupportedBrowserPolicy: game.unsupportedBrowserPolicy ?? "ALLOW",
    seq: game.seq,
    ...(game.questionDeadlineAt ? { questionDeadlineAt: game.questionDeadlineAt } : {}),
    ...(currentQ ? { currentQuestion: currentQ } : {}),
  };
  return ok(snap);
};
