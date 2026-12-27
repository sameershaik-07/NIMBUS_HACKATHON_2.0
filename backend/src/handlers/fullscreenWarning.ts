import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import {
  DEVICE_ID_HEADER,
  FULLSCREEN_WARNING_LIMIT,
  FullscreenWarningRequestSchema,
  isExcludedFromResults,
  type FullscreenWarningResponse,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skPlayer } from "../lib/dynamo.js";
import { authPlayer, getGame, getPlayer } from "../lib/store.js";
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

function warningResponse(warnings: number): FullscreenWarningResponse {
  return {
    warnings,
    remainingWarnings: Math.max(0, FULLSCREEN_WARNING_LIMIT - warnings),
    excludedFromResults: isExcludedFromResults(warnings),
  };
}

function isRetryableConflict(err: unknown): boolean {
  if ((err as { name?: string })?.name !== "TransactionCanceledException") return false;
  const reasons =
    (err as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? [];
  return reasons.some((reason) => reason.Code === "TransactionConflict");
}

/**
 * POST /games/{id}/fullscreen-warning — Record one explicit fullscreen exit for
 * a Live Quiz player. Refreshes/rejoins are not counted by the client; only
 * live `fullscreenchange`/`visibilitychange` violations call this route.
 * `eventId` makes retries idempotent. The META ConditionCheck in the same
 * transaction stops a warning from landing after `finishGame()` writes FINISHED.
 */
export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  const gameId = (event.pathParameters?.id ?? "").toUpperCase();
  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return bad("Invalid JSON body");
  }
  const parsed = FullscreenWarningRequestSchema.safeParse(body);
  if (!parsed.success) return bad("Invalid fullscreen warning", parsed.error.flatten());
  const { eventId } = parsed.data;

  const [player, game] = await Promise.all([
    authPlayer(gameId, event.headers?.authorization, deviceIdOf(event)).catch(() => null),
    getGame(gameId),
  ]);
  if (!player) return unauthorized("Invalid or expired player token");
  if (!game) return notFound("Room not found");
  if (game.gameType !== "LIVE_QUIZ") return bad("Fullscreen warnings are for Live Quiz only");

  const currentWarnings = player.fullscreenWarnings ?? 0;
  // Finished rooms keep their result, and duplicate/late exits are harmless no-ops.
  if (
    game.status === "FINISHED" ||
    currentWarnings >= FULLSCREEN_WARNING_LIMIT ||
    player.fullscreenEventId === eventId
  ) {
    return ok(warningResponse(currentWarnings));
  }

  const ttlNow = Math.floor(Date.now() / 1000);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await ddb.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: TABLE_NAME,
                Key: { PK: pk(gameId), SK: skPlayer(player.playerId) },
                UpdateExpression:
                  "SET fullscreenWarnings = if_not_exists(fullscreenWarnings, :zero) + :one, fullscreenEventId = :eventId",
                ConditionExpression:
                  "(attribute_not_exists(fullscreenWarnings) OR fullscreenWarnings < :limit) AND (attribute_not_exists(fullscreenEventId) OR fullscreenEventId <> :eventId)",
                ExpressionAttributeValues: {
                  ":zero": 0,
                  ":one": 1,
                  ":limit": FULLSCREEN_WARNING_LIMIT,
                  ":eventId": eventId,
                },
              },
            },
            {
              ConditionCheck: {
                TableName: TABLE_NAME,
                Key: { PK: pk(gameId), SK: SK_META },
                ConditionExpression: "#st <> :fin AND #ttl > :ttl",
                ExpressionAttributeNames: { "#st": "status", "#ttl": "ttl" },
                ExpressionAttributeValues: { ":fin": "FINISHED", ":ttl": ttlNow },
              },
            },
          ],
        }),
      );
      // A concurrent warning may have committed before this one; read back the
      // stored count so the client always mirrors the authoritative value.
      const latest = await getPlayer(gameId, player.playerId).catch(() => null);
      return ok(warningResponse(latest?.fullscreenWarnings ?? currentWarnings + 1));
    } catch (err: unknown) {
      if (isRetryableConflict(err)) {
        if (attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** attempt + Math.floor(Math.random() * 25)));
          continue;
        }
        // Out of internal retries: surface a 5xx so the client retries the same
        // eventId instead of treating an unrecorded warning as success.
        console.error("fullscreen warning conflicted after retries", err, {
          gameId,
          playerId: player.playerId,
        });
        return serverError();
      }
      const name = (err as { name?: string })?.name;
      if (name === "TransactionCanceledException" || name === "ConditionalCheckFailedException") {
        // Another request won the race, the eventId was already recorded, the
        // player reached the limit, or the room finished. Return stored truth.
        const latest = await getPlayer(gameId, player.playerId).catch(() => null);
        return ok(warningResponse(latest?.fullscreenWarnings ?? currentWarnings));
      }
      console.error("fullscreen warning update failed", err, { gameId, playerId: player.playerId });
      return serverError();
    }
  }
  return serverError();
};
