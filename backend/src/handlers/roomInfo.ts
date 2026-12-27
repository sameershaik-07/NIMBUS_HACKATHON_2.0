import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { MAX_TEAM_SIZE, type RoomInfo } from "../../../shared/types.js";
import { getGame } from "../lib/store.js";
import { bad, notFound, ok, serverError } from "../lib/responses.js";

/**
 * GET /rooms/{id} — public room card used before a player joins.
 * No auth by design: the six-character code is the capability, and this
 * response deliberately exposes only mode/status/counts.
 */
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const gameId = (event.pathParameters?.id ?? "").toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(gameId)) return bad("Invalid room code");

  try {
    const game = await getGame(gameId);
    if (!game) return notFound("Room not found");

    const info: RoomInfo = {
      gameId,
      gameType: game.gameType,
      status: game.status,
      questionCount: game.questionCount,
      playerCount: game.playerCount,
      teamACount: game.teamACount,
      teamBCount: game.teamBCount,
      teamCap: MAX_TEAM_SIZE,
      joinable: game.status === "LOBBY",
      unsupportedBrowserPolicy: game.unsupportedBrowserPolicy ?? "ALLOW",
    };
    return ok(info);
  } catch (err: unknown) {
    console.error("room info read failed", err, { gameId });
    return serverError();
  }
};
