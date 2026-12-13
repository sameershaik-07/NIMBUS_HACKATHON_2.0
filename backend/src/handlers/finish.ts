import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { getGame } from "../lib/store.js";
import { finishGame } from "../lib/finishGame.js";
import { notFound, ok, unauthorized } from "../lib/responses.js";

/** POST /games/{id}/finish — admin force-finish (both game types). */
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
  // Idempotent like lock's already:true: an admin double-click is success.
  if (game.status === "FINISHED") return ok({ finished: true, already: true });
  const done = await finishGame(gameId);
  // `done === false` means a concurrent caller finished first — the room is
  // FINISHED either way, so report success with the race noted.
  if (!done) {
    const now = await getGame(gameId);
    return ok({ finished: now?.status === "FINISHED", raceLost: now?.status === "FINISHED" });
  }
  return ok({ finished: true });
};
