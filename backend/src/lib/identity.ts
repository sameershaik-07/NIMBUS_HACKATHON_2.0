import { randomBytes, randomInt, createHash, timingSafeEqual } from "node:crypto";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "../../../shared/types.js";

export function newRoomCode(rand: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(rand() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function newId(prefix = ""): string {
  return `${prefix}${randomBytes(8).toString("hex")}`;
}

export function secureShuffle<T>(values: readonly T[]): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function newPlayerSecret(): string {
  return randomBytes(24).toString("base64url");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** playerToken = base64url(`${gameId}.${playerId}.${secret}`) */
export function mintPlayerToken(gameId: string, playerId: string, secret: string): string {
  return Buffer.from(`${gameId}.${playerId}.${secret}`, "utf8").toString("base64url");
}

export function parsePlayerToken(token: string): { gameId: string; playerId: string; secret: string } | null {
  try {
    const raw = Buffer.from(token, "base64url").toString("utf8");
    const [gameId, playerId, secret] = raw.split(".");
    if (!gameId || !playerId || !secret) return null;
    return { gameId, playerId, secret };
  } catch {
    return null;
  }
}

export function secretsEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, "hex");
  const b = Buffer.from(bHex, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
