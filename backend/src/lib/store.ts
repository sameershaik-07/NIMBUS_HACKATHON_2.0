import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME, pk, SK_META, skPlayer } from "./dynamo.js";
import { parsePlayerToken, hashSecret, secretsEqual } from "./identity.js";

export interface GameMeta {
  gameId: string;
  gameType: "TUG_OF_WAR" | "LIVE_QUIZ";
  status: "LOBBY" | "ACTIVE" | "QUESTION_RESULTS" | "FINISHED";
  adminSub: string;
  questionIds: string[];
  questionCount: number;
  timeLimitSec?: number;
  pointsPerQuestion: number;
  currentQuestionIndex: number;
  questionStartedAt?: number;
  questionDeadlineAt?: number;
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
}

export async function getGame(gameId: string): Promise<GameMeta | null> {
  const res = await ddb.send(new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: SK_META } }));
  return (res.Item as GameMeta | undefined) ?? null;
}

export async function getPlayer(gameId: string, playerId: string): Promise<PlayerRow | null> {
  const res = await ddb.send(
    new GetCommand({ TableName: TABLE_NAME, Key: { PK: pk(gameId), SK: skPlayer(playerId) } }),
  );
  return (res.Item as PlayerRow | undefined) ?? null;
}

/** Verify `Authorization: Bearer <playerToken>` for /state and /submit. */
export async function authPlayer(
  gameId: string,
  authHeader: string | undefined,
): Promise<PlayerRow | null> {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const parsed = parsePlayerToken(authHeader.slice(7));
  if (!parsed || parsed.gameId !== gameId) return null;
  const row = await getPlayer(gameId, parsed.playerId);
  if (!row) return null;
  if (!secretsEqual(row.tokenHash, hashSecret(parsed.secret))) return null;
  return row;
}
