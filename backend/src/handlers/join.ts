import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import {
  JoinRequestSchema,
  MAX_TEAM_SIZE,
  isExcludedFromResults,
  type JoinResponse,
} from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skName, skPlayer, ttl24h } from "../lib/dynamo.js";
import { getGame, getPlayer, getSourceIp, listPlayers, normalizeName } from "../lib/store.js";
import { newId, newPlayerSecret, hashSecret, mintPlayerToken, secureShuffle } from "../lib/identity.js";
import { bad, conflict, created, notFound, ok, serverError } from "../lib/responses.js";
import { publishAdmin } from "../lib/events.js";
import { allocateSeq } from "../lib/seq.js";

function arrivalMs(event: Parameters<APIGatewayProxyHandlerV2>[0]): number {
  const t = (event.requestContext as unknown as { timeEpoch?: unknown })?.timeEpoch;
  return typeof t === "number" ? t : Date.now();
}

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return bad("Invalid JSON body");
  }
  const parsed = JoinRequestSchema.safeParse(body);
  if (!parsed.success) return bad("Invalid join request", parsed.error.flatten());
  const { roomCode, nickname, team, deviceId, supportsFullscreen } = parsed.data;
  const gameId = roomCode.toUpperCase();
  const now = arrivalMs(event);
  const ip = getSourceIp(event);

  const game = await getGame(gameId);
  if (!game) return notFound("Room not found");
  if (game.status !== "LOBBY") return conflict("Game already started — ask admin for the next round");
  if (
    game.gameType === "LIVE_QUIZ" &&
    (game.unsupportedBrowserPolicy ?? "ALLOW") === "BLOCK" &&
    supportsFullscreen === false
  ) {
    return conflict("This Live Quiz requires a browser with fullscreen support");
  }

  // Single-session lookup: one phone keeps one seat per room. Reuses the
  // existing listPlayers Query pattern (no scan, no new GSI); the match
  // happens in code on exact deviceId equality.
  let knownPlayers: { playerId: string; name: string; deviceId?: string }[] = [];
  try {
    knownPlayers = await listPlayers<{ playerId: string; name: string; deviceId?: string }>(
      gameId,
      "playerId, #n, deviceId",
    );
  } catch (err: unknown) {
    // Never degrade to a fresh join: a denied/expired lookup would mint a
    // second seat and bypass the nickname lock. Fail visibly instead.
    console.error("join device lookup failed", err, { gameId });
    return serverError();
  }

  const existing = knownPlayers.find((p) => p.deviceId === deviceId);
  if (existing) {
    // Idempotent resume: same seat, rotated secret, no new row, no
    // META/count/seq bump, no join broadcast. The client re-GETs state.
    const secret = newPlayerSecret();
    let resumed = false;
    try {
      await ddb.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: { PK: pk(gameId), SK: skPlayer(existing.playerId) },
          UpdateExpression: ip === undefined
            ? "SET tokenHash = :h, lastSeenAt = :now, #ttl = :ttl"
            : "SET tokenHash = :h, lastIp = :ip, lastSeenAt = :now, #ttl = :ttl",
          ConditionExpression: "attribute_exists(PK)",
          ExpressionAttributeNames: { "#ttl": "ttl" },
          ExpressionAttributeValues: {
            ":h": hashSecret(secret),
            ":now": now,
            ":ttl": ttl24h(),
            ...(ip === undefined ? {} : { ":ip": ip }),
          },
        }),
      );
      resumed = true;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        // The seat expired between the lookup and the write: fall through to
        // a fresh join. Drop it from the nickname check so its own name can't
        // block the rejoin.
        console.debug("[skip] resume race lost; falling through to fresh join", { gameId });
        knownPlayers = knownPlayers.filter((p) => p.playerId !== existing.playerId);
      } else {
        console.error("join resume failed", err, { gameId });
        return serverError();
      }
    }
    if (resumed) {
      const row = await getPlayer(gameId, existing.playerId).catch(() => null);
      const res: JoinResponse = {
        playerId: existing.playerId,
        playerToken: mintPlayerToken(gameId, existing.playerId, secret),
        gameId,
        gameType: game.gameType,
        team: row?.team ?? (game.gameType === "TUG_OF_WAR" ? team ?? "A" : "SOLO"),
        snapshot: {
          gameId,
          gameType: game.gameType,
          status: game.status,
          team: row?.team ?? (game.gameType === "TUG_OF_WAR" ? team ?? "A" : "SOLO"),
          score: row?.score ?? 0,
          totalTimeMs: row?.totalTimeMs ?? 0,
          answeredCount: row?.answeredCount ?? 0,
          questionCount: game.questionCount,
          order: game.gameType === "TUG_OF_WAR" ? [] : (row?.order?.length ? row.order : game.questionIds),
          fullscreenWarnings: row?.fullscreenWarnings ?? 0,
          excludedFromResults: isExcludedFromResults(row?.fullscreenWarnings),
          unsupportedBrowserPolicy: game.unsupportedBrowserPolicy ?? "ALLOW",
          seq: game.seq,
        },
        resumed: true,
      };
      return ok(res);
    }
  }

  const wanted = normalizeName(nickname);
  if (knownPlayers.some((p) => normalizeName(p.name) === wanted)) {
    return conflict("That name is taken in this room");
  }

  let playerTeam: "A" | "B" | "SOLO";
  if (game.gameType === "TUG_OF_WAR") {
    if (!team) return bad("Pick Team A or Team B");
    playerTeam = team;
  } else {
    playerTeam = "SOLO";
  }

  const playerId = newId("p-").slice(0, 13);
  const secret = newPlayerSecret();

  // Assign Tug order before the player row is committed. Start can then flip
  // the room active without racing a second pass over all player rows.
  const order = game.gameType === "LIVE_QUIZ" ? [...game.questionIds] : secureShuffle(game.questionIds);

  const countAttr = playerTeam === "A" ? "teamACount" : playerTeam === "B" ? "teamBCount" : null;
  // Concurrent joins to the same room can transaction-conflict on META even when
  // no condition fails (DynamoDB optimistic locking). Retry those; inspect the
  // latest META only when the atomic lobby/cap condition fails.
  let joined = false;
  const maxAttempts = 8;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      await ddb.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: TABLE_NAME,
                Item: {
                  PK: pk(gameId),
                  SK: skPlayer(playerId),
                  playerId,
                  name: nickname,
                  team: playerTeam,
                  score: 0,
                  totalTimeMs: 0,
                  order,
                  answeredCount: 0,
                  finished: false,
                  fullscreenWarnings: 0,
                  lastStepAt: now,
                  tokenHash: hashSecret(secret),
                  deviceId,
                  joinIp: ip,
                  lastIp: ip,
                  lastSeenAt: now,
                  ttl: ttl24h(),
                },
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
            {
              Update: {
                TableName: TABLE_NAME,
                Key: { PK: pk(gameId), SK: SK_META },
                // No #seq bump here: allocateSeq() below is the SOLE allocator, so
                // concurrent joins can never share a published sequence number.
                UpdateExpression: countAttr
                  ? "ADD playerCount :one SET #count = if_not_exists(#count, :zero) + :one"
                  : "ADD playerCount :one",
                ...(countAttr
                  ? {
                      // if_not_exists is illegal in ConditionExpression — spell out the null case.
                      ConditionExpression: `#st = :lobby AND #ttl > :ttl AND (attribute_not_exists(#count) OR #count < :max)`,
                      ExpressionAttributeNames: { "#count": countAttr, "#st": "status", "#ttl": "ttl" },
                    }
                  : {
                      ConditionExpression: "#st = :lobby AND #ttl > :ttl",
                      ExpressionAttributeNames: { "#st": "status", "#ttl": "ttl" },
                    }),
                ExpressionAttributeValues: countAttr
                  ? { ":one": 1, ":zero": 0, ":max": MAX_TEAM_SIZE, ":lobby": "LOBBY", ":ttl": Math.floor(now / 1000) }
                  : { ":one": 1, ":lobby": "LOBBY", ":ttl": Math.floor(now / 1000) },
                ReturnValuesOnConditionCheckFailure: "ALL_OLD",
              },
            },
            {
              // Atomic nickname reservation: the JS-side check is only a fast
              // 409, this Put makes duplicate names impossible under concurrency.
              Put: {
                TableName: TABLE_NAME,
                Item: {
                  PK: pk(gameId),
                  SK: skName(wanted),
                  playerId,
                  ttl: ttl24h(),
                },
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
          ],
        }),
      );
      joined = true;
      break;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "TransactionCanceledException") {
        console.error("join failed", err);
        return serverError();
      }
      const reasons = (err as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? [];
      // A lost nickname race is final: retrying with the same name cannot win.
      if (reasons[2]?.Code === "ConditionalCheckFailed") {
        return conflict("That name is taken in this room");
      }
      // The META condition protects both room status and team capacity inside
      // the transaction, so a concurrent Start cannot admit a late player.
      if (reasons[1]?.Code === "ConditionalCheckFailed") {
        const latest = await getGame(gameId);
        if (!latest) return notFound("Room not found");
        if (latest.status !== "LOBBY") return conflict("Game already started — ask admin for the next round");
        if (countAttr && latest[countAttr] >= MAX_TEAM_SIZE) {
          return conflict(`Team ${playerTeam} is full (max ${MAX_TEAM_SIZE})`);
        }
      }
      if (attempt === maxAttempts - 1) return conflict("Room is busy — please try again");
      // META is a hot item during a join wave. Exponential jitter avoids a
      // synchronized retry wave while keeping ordinary joins fast.
      const maxDelayMs = Math.min(25 * 2 ** attempt, 500);
      await new Promise((r) => setTimeout(r, Math.floor(Math.random() * maxDelayMs)));
    }
  }
  if (!joined) return conflict("Room is busy — please try again");

  const updated = await getGame(gameId);
  const readSeq = updated?.seq ?? 0;
  // Atomic allocation so concurrent joins never share a seq (invariant 3).
  const seq = (await allocateSeq(gameId).catch((e: unknown) => {
    console.error("publish seq allocation failed", e, { gameId });
    return null;
  })) ?? readSeq;
  await publishAdmin(gameId, seq, {
    type: "PLAYER_JOINED",
    playerId,
    name: nickname,
    team: playerTeam,
    playerCount: updated?.playerCount ?? 1,
    teamA: updated?.teamACount ?? 0,
    teamB: updated?.teamBCount ?? 0,
    ...(ip ? { ip } : {}),
  }).catch((e) => console.error("publish join failed", e));

  const res: JoinResponse = {
    playerId,
    playerToken: mintPlayerToken(gameId, playerId, secret),
    gameId,
    gameType: game.gameType,
    team: playerTeam,
    snapshot: {
      gameId,
      gameType: game.gameType,
      status: "LOBBY",
      team: playerTeam,
      score: 0,
      totalTimeMs: 0,
      answeredCount: 0,
      questionCount: game.questionCount,
      order: game.gameType === "TUG_OF_WAR" ? [] : order,
      fullscreenWarnings: 0,
      excludedFromResults: false,
      unsupportedBrowserPolicy: game.unsupportedBrowserPolicy ?? "ALLOW",
      seq,
    },
  };
  return created(res);
};
