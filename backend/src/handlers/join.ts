import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { JoinRequestSchema, MAX_TEAM_SIZE, type JoinResponse } from "../../../shared/types.js";
import { ddb, TABLE_NAME, pk, SK_META, skPlayer, ttl24h } from "../lib/dynamo.js";
import { getGame } from "../lib/store.js";
import { newId, newPlayerSecret, hashSecret, mintPlayerToken } from "../lib/identity.js";
import { bad, conflict, created, notFound, serverError } from "../lib/responses.js";
import { publishAdmin } from "../lib/events.js";

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  let body: unknown;
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return bad("Invalid JSON body");
  }
  const parsed = JoinRequestSchema.safeParse(body);
  if (!parsed.success) return bad("Invalid join request", parsed.error.flatten());
  const { roomCode, nickname, team } = parsed.data;
  const gameId = roomCode.toUpperCase();

  const game = await getGame(gameId);
  if (!game) return notFound("Room not found");
  if (game.status !== "LOBBY") return conflict("Game already started — ask admin for the next round");

  let playerTeam: "A" | "B" | "SOLO";
  if (game.gameType === "TUG_OF_WAR") {
    if (!team) return bad("Pick Team A or Team B");
    playerTeam = team;
  } else {
    playerTeam = "SOLO";
  }

  const playerId = newId("p-").slice(0, 13);
  const secret = newPlayerSecret();
  const now = Date.now();

  // Tug orders are assigned at start; quiz order = server order.
  const order = game.gameType === "LIVE_QUIZ" ? [...game.questionIds] : [];

  const countAttr = playerTeam === "A" ? "teamACount" : playerTeam === "B" ? "teamBCount" : null;
  // Concurrent joins to the same room can transaction-conflict on META even when
  // no condition fails (DynamoDB optimistic locking). Retry those; only a
  // ConditionalCheckFailed on the META update means the team is genuinely full.
  let joinOutcome: "ok" | "conflict" = "ok";
  for (let attempt = 0; attempt < 3; attempt++) {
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
                  lastStepAt: now,
                  tokenHash: hashSecret(secret),
                  ttl: ttl24h(),
                },
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
            {
              Update: {
                TableName: TABLE_NAME,
                Key: { PK: pk(gameId), SK: SK_META },
                UpdateExpression: countAttr
                  ? "ADD playerCount :one, #seq :one SET #count = if_not_exists(#count, :zero) + :one"
                  : "ADD playerCount :one, #seq :one",
                ...(countAttr
                  ? {
                      // if_not_exists is illegal in ConditionExpression — spell out the null case.
                      ConditionExpression: `attribute_not_exists(#count) OR #count < :max`,
                      ExpressionAttributeNames: { "#seq": "seq", "#count": countAttr },
                    }
                  : { ExpressionAttributeNames: { "#seq": "seq" } }),
                ExpressionAttributeValues: countAttr
                  ? { ":one": 1, ":zero": 0, ":max": MAX_TEAM_SIZE }
                  : { ":one": 1 },
                ReturnValuesOnConditionCheckFailure: "ALL_OLD",
              },
            },
          ],
        }),
      );
      joinOutcome = "ok";
      break;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "TransactionCanceledException") {
        console.error("join failed", err);
        return serverError();
      }
      const reasons = (err as { CancellationReasons?: { Code?: string }[] }).CancellationReasons ?? [];
      // META update is TransactItems[1]; ConditionalCheckFailed there = team genuinely full.
      if (countAttr && (reasons[1]?.Code === "ConditionalCheckFailed" || reasons.length === 0)) {
        joinOutcome = "conflict";
        break;
      }
      if (attempt === 2) {
        // Retries exhausted — same user-facing result as before (client retries).
        joinOutcome = "conflict";
        break;
      }
      // Transient write-write conflict on META — back off and retry.
      await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
    }
  }
  if (joinOutcome === "conflict") {
    return countAttr
      ? conflict(`Team ${playerTeam} is full (max ${MAX_TEAM_SIZE})`)
      : conflict("Join failed — please try again");
  }

  const updated = await getGame(gameId);
  const seq = updated?.seq ?? 0;
  await publishAdmin(gameId, seq, {
    type: "PLAYER_JOINED",
    playerId,
    name: nickname,
    team: playerTeam,
    playerCount: updated?.playerCount ?? 1,
    teamA: updated?.teamACount ?? 0,
    teamB: updated?.teamBCount ?? 0,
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
      order,
      seq,
    },
  };
  return created(res);
};
