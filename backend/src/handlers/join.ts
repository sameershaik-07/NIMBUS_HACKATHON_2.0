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
                    ConditionExpression: `if_not_exists(#count, :zero) < :max`,
                    ExpressionAttributeNames: { "#seq": "seq", "#count": countAttr },
                  }
                : { ExpressionAttributeNames: { "#seq": "seq" } }),
              ExpressionAttributeValues: { ":one": 1, ":zero": 0, ":max": MAX_TEAM_SIZE },
              ReturnValuesOnConditionCheckFailure: "ALL_OLD",
            },
          },
        ],
      }),
    );
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === "TransactionCanceledException") {
      return countAttr
        ? conflict(`Team ${playerTeam} is full (max ${MAX_TEAM_SIZE})`)
        : conflict("Join failed — please try again");
    }
    console.error("join failed", err);
    return serverError();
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
