import type {
  AdminSnapshot,
  CreateGameResponse,
  FinishResponse,
  FullscreenWarningResponse,
  GameType,
  JoinResponse,
  LockResponse,
  NextResponse,
  OptionKey,
  PlayerSnapshot,
  RoomInfo,
  StartResponse,
  SubmitResponse,
  UnsupportedBrowserPolicy,
} from "../../../shared/types";
import { DEVICE_ID_HEADER } from "../../../shared/types";
import { HTTP_BASE } from "./config";
import { getDeviceId } from "./device";
import {
  clearAdminSession,
  currentAdminJwt,
  getValidAdminJwt,
  refreshAdminSession,
} from "./auth";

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

export function clearToken(gameId: string): void {
  try {
    localStorage.removeItem(tokenKey(gameId.toUpperCase()));
  } catch {
    /* ignore */
  }
}

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface CallOpts {
  method?: "GET" | "POST";
  body?: unknown;
  auth?: string;
  timeoutMs?: number;
  /** Send the stable per-phone id (`x-device-id`) with player calls. */
  deviceId?: string;
}

async function call<T>(path: string, opts: CallOpts = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 12_000);
  try {
    const storedAdminJwt = currentAdminJwt();
    const isAdminCall = !!opts.auth && !!storedAdminJwt &&
      (opts.auth.startsWith("Bearer ") ? opts.auth.slice(7) : opts.auth) === storedAdminJwt;
    let auth = opts.auth;
    if (isAdminCall) auth = (await getValidAdminJwt()) ?? auth;
    const request = (token?: string) => fetch(`${HTTP_BASE}${path}`, {
      method: opts.method ?? "GET",
      signal: controller.signal,
      headers: {
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token
          ? { authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}` }
          : {}),
        ...(opts.deviceId ? { [DEVICE_ID_HEADER]: opts.deviceId } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    let res = await request(auth);
    if (res.status === 401 && isAdminCall) {
      const renewed = await refreshAdminSession(true);
      if (renewed) {
        auth = renewed.idToken;
        res = await request(auth);
      }
    }
    const raw = await res.text();
    let body: unknown = {};
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = {};
      }
    }
    if (!res.ok) {
      const message =
        (body as { error?: string; message?: string }).error ??
        (body as { message?: string }).message ??
        `HTTP ${res.status}`;
      throw new ApiError(message, res.status);
    }
    // Inbound boundary check: never hand a non-object to a renderer. A malformed
    // frame surfaces as a generic error, never a crash in QuestionCard or the
    // boards. (Wire events are discriminant-checked in lib/events.ts; REST peers
    // are first-party, so this stays a shape guard rather than full zod parsing.)
    if (typeof body !== "object" || body === null) {
      throw new ApiError("The arena sent an unreadable reply. Try again.", 0);
    }
    return body as T;
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("The arena took too long to answer. Try again.", 0);
    }
    throw new ApiError("Can't reach the arena. Check your connection.", 0);
  } finally {
    clearTimeout(timeout);
  }
}

export const api = {
  roomInfo(gameId: string): Promise<RoomInfo> {
    return call<RoomInfo>(`/rooms/${encodeURIComponent(gameId.toUpperCase())}`, { timeoutMs: 6000 });
  },

  createRoom(args: {
    jwt: string;
    gameType: GameType;
    questions: { text: string; options: Record<OptionKey, string>; correctOption: OptionKey }[];
    timeLimitSec?: number;
    pointsPerQuestion?: number;
    unsupportedBrowserPolicy?: UnsupportedBrowserPolicy;
  }): Promise<CreateGameResponse> {
    return call<CreateGameResponse>("/games", {
      method: "POST",
      auth: args.jwt,
      body: {
        gameType: args.gameType,
        questions: args.questions,
        ...(args.gameType === "LIVE_QUIZ" && args.timeLimitSec ? { timeLimitSec: args.timeLimitSec } : {}),
        ...(args.pointsPerQuestion ? { pointsPerQuestion: args.pointsPerQuestion } : {}),
        ...(args.gameType === "LIVE_QUIZ" && args.unsupportedBrowserPolicy
          ? { unsupportedBrowserPolicy: args.unsupportedBrowserPolicy }
          : {}),
      },
    });
  },

  join(
    roomCode: string,
    nickname: string,
    team?: "A" | "B",
    supportsFullscreen?: boolean,
  ): Promise<JoinResponse> {
    return call<JoinResponse>("/join", {
      method: "POST",
      body: {
        roomCode: roomCode.toUpperCase(),
        nickname,
        ...(team ? { team } : {}),
        deviceId: getDeviceId(),
        ...(typeof supportsFullscreen === "boolean" ? { supportsFullscreen } : {}),
      },
    });
  },

  state(gameId: string, token: string): Promise<PlayerSnapshot> {
    return call<PlayerSnapshot>(`/state?gameId=${encodeURIComponent(gameId.toUpperCase())}`, {
      auth: token,
      deviceId: getDeviceId(),
      // Tug banks ride along on /state after start; phones on slow mobile
      // links need longer than the default 12 s to pull them in.
      timeoutMs: 20_000,
    });
  },

  adminSnapshot(gameId: string, jwt: string): Promise<AdminSnapshot> {
    return call<AdminSnapshot>(`/games/${encodeURIComponent(gameId.toUpperCase())}`, { auth: jwt });
  },

  start(gameId: string, jwt: string): Promise<StartResponse> {
    return call<StartResponse>(`/games/${encodeURIComponent(gameId.toUpperCase())}/start`, {
      method: "POST",
      body: {},
      auth: jwt,
    });
  },

  next(gameId: string, jwt: string): Promise<NextResponse> {
    return call<NextResponse>(`/games/${encodeURIComponent(gameId.toUpperCase())}/next`, {
      method: "POST",
      body: {},
      auth: jwt,
    });
  },

  /** Owner-only early lock/reveal. */
  lock(gameId: string, index: number, jwt: string): Promise<LockResponse> {
    return call<LockResponse>(`/games/${encodeURIComponent(gameId.toUpperCase())}/lock`, {
      method: "POST",
      body: { index },
      auth: jwt,
    });
  },

  /** Public deadline/all-answered fallback; the server repeats the guard. */
  lockPublic(gameId: string, index: number): Promise<LockResponse> {
    return call<LockResponse>(`/games/${encodeURIComponent(gameId.toUpperCase())}/lock-public`, {
      method: "POST",
      body: { index },
      timeoutMs: 8000,
    });
  },

  submit(gameId: string, token: string, qId: string, option: OptionKey): Promise<SubmitResponse> {
    return call<SubmitResponse>(`/games/${encodeURIComponent(gameId.toUpperCase())}/submit`, {
      method: "POST",
      body: { qId, option },
      auth: token,
      deviceId: getDeviceId(),
    });
  },

  reportFullscreenWarning(
    gameId: string,
    token: string,
    eventId: string,
  ): Promise<FullscreenWarningResponse> {
    return call<FullscreenWarningResponse>(
      `/games/${encodeURIComponent(gameId.toUpperCase())}/fullscreen-warning`,
      {
        method: "POST",
        body: { eventId },
        auth: token,
        deviceId: getDeviceId(),
        timeoutMs: 8000,
      },
    );
  },

  finish(gameId: string, jwt: string): Promise<FinishResponse> {
    return call<FinishResponse>(`/games/${encodeURIComponent(gameId.toUpperCase())}/finish`, {
      method: "POST",
      body: {},
      auth: jwt,
    });
  },
};

export function adminJwtKey(): string {
  return "nimbus.admin.jwt";
}

export function saveAdminJwt(jwt: string): void {
  try {
    sessionStorage.setItem(adminJwtKey(), jwt);
    localStorage.removeItem(adminJwtKey());
  } catch {
    /* ignore */
  }
}

export function loadAdminJwt(): string | null {
  try {
    localStorage.removeItem(adminJwtKey());
    const legacy = sessionStorage.getItem(adminJwtKey());
    // Pre-removal demo sessions stored a "MOCK-ADMIN" placeholder here; it is
    // not a real credential and must never unlock the console.
    if (legacy === "MOCK-ADMIN") {
      sessionStorage.removeItem(adminJwtKey());
      return currentAdminJwt();
    }
    return currentAdminJwt() ?? legacy;
  } catch {
    return null;
  }
}

export function clearAdminJwt(): void {
  try {
    clearAdminSession();
    sessionStorage.removeItem(adminJwtKey());
    localStorage.removeItem(adminJwtKey());
  } catch {
    /* ignore */
  }
}
