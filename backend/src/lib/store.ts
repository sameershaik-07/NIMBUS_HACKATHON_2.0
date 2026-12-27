import { BatchGetCommand, GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME, pk, SK_META, skPlayer } from "./dynamo.js";
import { parsePlayerToken, hashSecret, secretsEqual } from "./identity.js";
import type { UnsupportedBrowserPolicy } from "../../../shared/types.js";

export interface GameMeta {
  gameId: string;
  gameType: "TUG_OF_WAR" | "LIVE_QUIZ";
  status: "LOBBY" | "ACTIVE" | "QUESTION_RESULTS" | "FINISHED";
  adminSub: string;
  questionIds: string[];
  questionCount: number;
  timeLimitSec?: number;
  pointsPerQuestion: number;
  unsupportedBrowserPolicy?: UnsupportedBrowserPolicy;
  currentQuestionIndex: number;
  questionStartedAt?: number;
  questionDeadlineAt?: number;
  startedAt?: number;
  answeredThisQuestion: number;
  teamACount: number;
  teamBCount: number;
  teamAScore: number;
  teamBScore: number;
  teamATimeMs: number;
  teamBTimeMs: number;
  playerCount: number;
  playersFinished: number;
  seq: number;
  createdAt: number;
  ttl?: number;
}

export interface PlayerRow {
  playerId: string;
  name: string;
  team: "A" | "B" | "SOLO";
  score: number;
  totalTimeMs: number;
  order: string[];
  answeredCount: number;
  finished: boolean;
  lastStepAt: number;
  tokenHash: string;
  deviceId?: string;
  joinIp?: string;
  lastIp?: string;
  lastSeenAt?: number;
  fullscreenWarnings?: number;
  fullscreenEventId?: string;
}

/** Case-insensitive nickname key for the per-room reservation check. */
export function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

/** Best-effort client IP from API Gateway (REST `identity` or HTTP `http`). */
export function getSourceIp(event: unknown): string | undefined {
  if (typeof event !== "object" || event === null) return undefined;
  const rc = (event as { requestContext?: unknown }).requestContext;
  if (typeof rc !== "object" || rc === null) return undefined;
  const httpIp = (rc as { http?: unknown }).http;
  if (typeof httpIp === "object" && httpIp !== null) {
    const ip = (httpIp as { sourceIp?: unknown }).sourceIp;
    if (typeof ip === "string" && ip.length > 0) return ip;
  }
  const identity = (rc as { identity?: unknown }).identity;
  if (typeof identity === "object" && identity !== null) {
    const ip = (identity as { sourceIp?: unknown }).sourceIp;
    if (typeof ip === "string" && ip.length > 0) return ip;
  }
  return undefined;
}

export async function getGame(gameId: string): Promise<GameMeta | null> {
  const res = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: SK_META }, ConsistentRead: true }),
  );
  const game = res.Item as GameMeta | undefined;
  if (!game || (game.ttl != null && game.ttl <= Math.floor(Date.now() / 1000))) return null;
  return game;
}

export async function getPlayer(gameId: string, playerId: string): Promise<PlayerRow | null> {
  const res = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: skPlayer(playerId) }, ConsistentRead: true }),
  );
  const player = res.Item as (PlayerRow & { ttl?: number }) | undefined;
  if (!player || (player.ttl != null && player.ttl <= Math.floor(Date.now() / 1000))) return null;
  return player;
}

/**
 * List ALL players in a room, following pagination. Never truncates at 1 MB —
 * required for correct leaderboards/finish at 500 players.
 */
export async function listPlayers<T = PlayerRow>(
  gameId: string,
  projection?: string,
): Promise<T[]> {
  const out: T[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await ddb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :p)",
        ExpressionAttributeValues: { ":pk": pk(gameId), ":p": "P#" },
        ConsistentRead: true,
        ...(projection
          ? {
              ProjectionExpression: projection,
              // "#n" aliases reserved word `name` — attach only when used.
              ...(projection.includes("#n") ? { ExpressionAttributeNames: { "#n": "name" } } : {}),
            }
          : {}),
        ...(startKey ? { ExclusiveStartKey: startKey } : {}),
      }),
    );
    out.push(...((res.Items ?? []) as T[]));
    startKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (startKey);
  return out;
}

/** BatchGet supports at most 100 keys and may return fewer when keys are throttled. */
export async function batchGetItems<T>(keys: Record<string, string>[], consistentRead = true): Promise<T[]> {
  const chunks: Record<string, string>[][] = [];
  for (let i = 0; i < keys.length; i += 100) chunks.push(keys.slice(i, i + 100));

  const results = await Promise.all(chunks.map(async (chunk) => {
    const items: T[] = [];
    let pending = chunk;
    for (let attempt = 0; pending.length > 0; attempt++) {
      const response = await ddb.send(
        new BatchGetCommand({
          RequestItems: { [TABLE_NAME]: { Keys: pending, ConsistentRead: consistentRead } },
        }),
      );
      items.push(...((response.Responses?.[TABLE_NAME] ?? []) as T[]));
      pending = (response.UnprocessedKeys?.[TABLE_NAME]?.Keys ?? []) as Record<string, string>[];
      if (pending.length > 0) {
        if (attempt >= 4) throw new Error(`BatchGet left ${pending.length} unprocessed keys after retries`);
        const delayMs = 25 * 2 ** attempt + Math.floor(Math.random() * 25);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    return items;
  }));
  return results.flat();
}

/** Verify `Authorization: Bearer <playerToken>` for /state and /submit.
 * When the seat is pinned to a device, the caller must present the same
 * `deviceId` (via `x-device-id`). Seats created before pinning have no
 * `deviceId` and keep working without it. */
export async function authPlayer(
  gameId: string,
  authHeader: string | undefined,
  deviceId?: string,
): Promise<PlayerRow | null> {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const parsed = parsePlayerToken(authHeader.slice(7));
  if (!parsed || parsed.gameId !== gameId) return null;
  const row = await getPlayer(gameId, parsed.playerId);
  if (!row) return null;
  if (!secretsEqual(row.tokenHash, hashSecret(parsed.secret))) return null;
  if (row.deviceId && row.deviceId !== deviceId) return null;
  return row;
}
