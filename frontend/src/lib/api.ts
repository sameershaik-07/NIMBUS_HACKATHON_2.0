import type {
  CreateGameResponse,
  GameType,
  JoinResponse,
  OptionKey,
  PlayerSnapshot,
  AdminSnapshot,
  SubmitResponse,
} from "../../../shared/types";

const HTTP = (import.meta.env.VITE_HTTP_API as string | undefined) ?? "";

function tokenKey(gameId: string): string {
  return `nimbus.${gameId}.token`;
}

export function saveToken(gameId: string, token: string): void {
  try {
    localStorage.setItem(tokenKey(gameId.toUpperCase()), token);
  } catch {
    /* private mode — resume just won't survive reload */
  }
}

export function loadToken(gameId: string): string | null {
  try {
    return localStorage.getItem(tokenKey(gameId.toUpperCase()));
  } catch {
    return null;
  }
}

async function call<T>(path: string, init: RequestInit, auth?: string): Promise<T> {
  const res = await fetch(`${HTTP}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(auth ? { authorization: auth.startsWith("Bearer ") ? auth : `Bearer ${auth}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  createRoom(args: {
    jwt: string;
    gameType: GameType;
    questions: { text: string; options: Record<OptionKey, string>; correctOption: OptionKey }[];
    timeLimitSec?: number;
    pointsPerQuestion?: number;
  }): Promise<CreateGameResponse> {
    return call<CreateGameResponse>("/games", {
      method: "POST",
      body: JSON.stringify({
        gameType: args.gameType,
        questions: args.questions,
        ...(args.timeLimitSec ? { timeLimitSec: args.timeLimitSec } : {}),
        ...(args.pointsPerQuestion ? { pointsPerQuestion: args.pointsPerQuestion } : {}),
      }),
    }, args.jwt);
  },

  join(roomCode: string, nickname: string, team?: "A" | "B"): Promise<JoinResponse> {
    return call<JoinResponse>("/join", {
      method: "POST",
      body: JSON.stringify({ roomCode: roomCode.toUpperCase(), nickname, ...(team ? { team } : {}) }),
    });
  },

  state(gameId: string, token: string): Promise<PlayerSnapshot> {
    return call<PlayerSnapshot>(`/state?gameId=${encodeURIComponent(gameId.toUpperCase())}`, { method: "GET" }, token);
  },

  adminSnapshot(gameId: string, jwt: string): Promise<AdminSnapshot> {
    return call<AdminSnapshot>(`/games/${encodeURIComponent(gameId.toUpperCase())}`, { method: "GET" }, jwt);
  },

  start(gameId: string, jwt: string): Promise<{ started: boolean; seq: number }> {
    return call(`/games/${encodeURIComponent(gameId.toUpperCase())}/start`, { method: "POST", body: "{}" }, jwt);
  },

  next(gameId: string, jwt: string): Promise<{ advanced: boolean }> {
    return call(`/games/${encodeURIComponent(gameId.toUpperCase())}/next`, { method: "POST", body: "{}" }, jwt);
  },

  lock(gameId: string, index: number, jwt?: string): Promise<{ locked: boolean }> {
    return call(`/games/${encodeURIComponent(gameId.toUpperCase())}/lock`, {
      method: "POST",
      body: JSON.stringify({ index }),
    }, jwt);
  },

  submit(gameId: string, token: string, qId: string, option: OptionKey): Promise<SubmitResponse> {
    return call<SubmitResponse>(`/games/${encodeURIComponent(gameId.toUpperCase())}/submit`, {
      method: "POST",
      body: JSON.stringify({ qId, option }),
    }, token);
  },

  finish(gameId: string, jwt: string): Promise<{ finished: boolean }> {
    return call(`/games/${encodeURIComponent(gameId.toUpperCase())}/finish`, { method: "POST", body: "{}" }, jwt);
  },
};

export function adminJwtKey(): string {
  return "nimbus.admin.jwt";
}

export function saveAdminJwt(jwt: string): void {
  try {
    localStorage.setItem(adminJwtKey(), jwt);
  } catch {
    /* ignore */
  }
}

export function loadAdminJwt(): string | null {
  try {
    return localStorage.getItem(adminJwtKey());
  } catch {
    return null;
  }
}
