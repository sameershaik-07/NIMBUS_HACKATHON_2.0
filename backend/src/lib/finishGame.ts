import { QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { rankPlayers, ropeOffset } from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META } from "./dynamo.js";
import { getGame } from "./store.js";
import { publishAdmin, publishPlay } from "./events.js";

/**
 * Resolve the winner and broadcast GAME_OVER. Idempotent: only the first
 * caller flips status -> FINISHED; losers of the race return silently.
 */
export async function finishGame(gameId: string): Promise<boolean> {
  const game = await getGame(gameId);
  if (!game || game.status === "FINISHED") return false;

  const pages = await ddb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :p)",
      ExpressionAttributeValues: { ":pk": pk(gameId), ":p": "P#" },
      ProjectionExpression: "playerId, #n, team, score, totalTimeMs",
      ExpressionAttributeNames: { "#n": "name" },
    }),
  );
  const rows = (pages.Items ?? []) as {
    playerId: string;
    name: string;
    team: "A" | "B" | "SOLO";
    score: number;
    totalTimeMs: number;
  }[];

  let winnerText = "";
  let winningTeam: "A" | "B" | undefined;
  if (game.gameType === "TUG_OF_WAR") {
    if (game.teamAScore !== game.teamBScore) {
      winningTeam = game.teamAScore > game.teamBScore ? "A" : "B";
    } else {
      winningTeam = game.teamATimeMs <= game.teamBTimeMs ? "A" : "B"; // tie-break: faster team
    }
    winnerText = `Team ${winningTeam} Wins! (${winningTeam === "A" ? game.teamAScore : game.teamBScore} pts)`;
  } else {
    const top = rankPlayers(rows)[0];
    winnerText = top ? `${top.name} Wins! (${top.score} pts)` : "Game over";
  }

  const upd = await ddb
    .send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { PK: pk(gameId), SK: SK_META },
        UpdateExpression: "SET #st = :fin ADD #seq :one",
        ConditionExpression: "#st <> :fin",
        ExpressionAttributeNames: { "#st": "status", "#seq": "seq" },
        ExpressionAttributeValues: { ":fin": "FINISHED", ":one": 1 },
        ReturnValues: "ALL_NEW",
      }),
    )
    .catch(() => null);
  if (!upd) return false; // another caller finished first
  const seq = (upd.Attributes as { seq: number }).seq;

  if (game.gameType === "TUG_OF_WAR") {
    const evt = {
      type: "GAME_OVER" as const,
      winnerText,
      winningTeam,
      teamAScore: game.teamAScore,
      teamBScore: game.teamBScore,
    };
    await publishAdmin(gameId, seq, evt).catch((e) => console.error("publish gameover admin failed", e));
    await publishPlay(gameId, seq, evt).catch((e) => console.error("publish gameover play failed", e));
  } else {
    const leaderboard = rankPlayers(rows).slice(0, 50);
    await publishAdmin(gameId, seq, { type: "GAME_OVER" as const, winnerText, leaderboard }).catch(() => undefined);
    await publishPlay(gameId, seq, { type: "GAME_OVER" as const, winnerText }).catch(() => undefined);
  }
  void ropeOffset;
  return true;
}
