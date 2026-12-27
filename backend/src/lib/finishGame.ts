import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import {
  LEADERBOARD_EVENT_TOP_N,
  quizQuestionsPresented,
  rankPlayers,
  rankQuizPlayers,
  ropeOffset,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META } from "./dynamo.js";
import { getGame, listPlayers, type GameMeta } from "./store.js";
import { publishAdmin, publishPlay } from "./events.js";

/**
 * Resolve and broadcast the final result. The conditional FINISHED write is
 * the serialization point: any submit that commits first is included in the
 * following strongly consistent player query; later submits fail their META
 * status condition.
 */
export async function finishGame(gameId: string): Promise<boolean> {
  const existing = await getGame(gameId);
  if (!existing || existing.status === "FINISHED") return false;

  let game: GameMeta;
  const ttlNow = Math.floor(Date.now() / 1000);
  try {
    const upd = await ddb.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: SK_META },
        UpdateExpression: "SET #st = :fin ADD #seq :one",
        ConditionExpression: "#st <> :fin AND #ttl > :ttl",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq", "#ttl": "ttl" },
        ExpressionAttributeValues: { ":fin": "FINISHED", ":one": 1, ":ttl": ttlNow },
        ReturnValues: "ALL_NEW",
      }),
    );
    game = upd.Attributes as GameMeta;
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === "ConditionalCheckFailedException") return false;
    console.error("finish state update failed", err, { gameId });
    throw err;
  }

  const rows = await listPlayers<{
    playerId: string;
    name: string;
    team: "A" | "B" | "SOLO";
    score: number;
    totalTimeMs: number;
    answeredCount: number;
    fullscreenWarnings?: number;
  }>(gameId, "playerId, #n, team, score, totalTimeMs, answeredCount, fullscreenWarnings");

  let winnerText = "";
  let winningTeam: "A" | "B" | undefined;
  if (game.gameType === "TUG_OF_WAR") {
    if (game.teamAScore !== game.teamBScore) {
      winningTeam = game.teamAScore > game.teamBScore ? "A" : "B";
    } else {
      winningTeam = game.teamATimeMs <= game.teamBTimeMs ? "A" : "B";
    }
    winnerText = `Team ${winningTeam} Wins! (${winningTeam === "A" ? game.teamAScore : game.teamBScore} pts)`;
  } else {
    const leaderboard = rankQuizPlayers(
      rows,
      quizQuestionsPresented(game.status, game.currentQuestionIndex),
      game.timeLimitSec ?? 60,
    );
    const top = leaderboard[0];
    winnerText = top ? `${top.name} Wins! (${top.score} pts)` : "Game over";
  }

  const seq = game.seq;
  if (game.gameType === "TUG_OF_WAR") {
    const adminEvt = {
      type: "GAME_OVER" as const,
      winnerText,
      winningTeam,
      teamAScore: game.teamAScore,
      teamBScore: game.teamBScore,
    };
    // One play event per sequence. A separate final rope event with this same
    // seq would cause clients to drop whichever event arrived second.
    await Promise.all([
      publishAdmin(gameId, seq, adminEvt).catch((e) => console.error("publish gameover admin failed", e)),
      publishPlay(gameId, seq, {
        type: "GAME_OVER" as const,
        winnerText,
        winningTeam,
        ropeOffset: ropeOffset(game.teamAScore, game.teamBScore, game.pointsPerQuestion),
      }).catch((e) => console.error("publish gameover play failed", e)),
    ]);
  } else {
    const leaderboard = rankQuizPlayers(
      rows,
      quizQuestionsPresented(game.status, game.currentQuestionIndex),
      game.timeLimitSec ?? 60,
    ).slice(0, LEADERBOARD_EVENT_TOP_N);
    await Promise.all([
      publishAdmin(gameId, seq, { type: "GAME_OVER" as const, winnerText, leaderboard }).catch(() => undefined),
      publishPlay(gameId, seq, { type: "GAME_OVER" as const, winnerText }).catch(() => undefined),
    ]);
  }
  return true;
}
