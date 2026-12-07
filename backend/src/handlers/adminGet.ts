import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { QueryCommand, BatchGetCommand } from "@aws-sdk/lib-dynamodb";
import {
  rankPlayers,
  ropeOffset,
  LEADERBOARD_EVENT_TOP_N,
  type AdminSnapshot,
  type LeaderboardEntry,
  type OptionKey,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, skQuestion } from "../lib/dynamo.js";
import { getGame } from "../lib/store.js";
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

  const pages = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :p)",
      ExpressionAttributeValues: { ":pk": pk(gameId), ":p": "P#" },
      ProjectionExpression: "playerId, #n, team, score, totalTimeMs, answeredCount, finished",
      ExpressionAttributeNames: { "#n": "name" },
    }),
  );
  const rows = (pages.Items ?? []) as {
    playerId: string;
    name: string;
    team: "A" | "B" | "SOLO";
    score: number;
    totalTimeMs: number;
    answeredCount: number;
    finished: boolean;
  }[];

  const leaderboard: LeaderboardEntry[] = rankPlayers(rows);

  // Current question text for the admin header (no answer needed here).
  let currentQ: { qId: string; text: string; options: Record<OptionKey, string> } | undefined;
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
      | { qId: string; text: string; options: Record<OptionKey, string> }
      | undefined;
    if (row) currentQ = { qId: row.qId, text: row.text, options: row.options };
  }
  void LEADERBOARD_EVENT_TOP_N;

  const snap: AdminSnapshot & { currentQuestion?: typeof currentQ } = {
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
    ropeOffset: game.gameType === "TUG_OF_WAR" ? ropeOffset(game.teamAScore, game.teamBScore) : 0,
    leaderboard,
    seq: game.seq,
    ...(currentQ ? { currentQuestion: currentQ } : {}),
  };
  return ok(snap);
};
