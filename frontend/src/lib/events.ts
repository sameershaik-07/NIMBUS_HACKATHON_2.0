import type { AdminEvent, PlayEvent } from "../../../shared/types";
import { EVENT_API_KEY, EVENT_HTTP, EVENT_REALTIME, isRealtimeConfigured } from "./config";

export type ChannelEvent = {
  seq: number;
  ts: number;
  event: PlayEvent | AdminEvent;
};

export type LiveStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface SubscribeOpts {
  channel: "play" | "admin";
  gameId: string;
  /** Snapshot seq: only events with seq greater than this are delivered. */
  fromSeq: number;
  /** Cognito JWT for /admin/* (and /play/* fallback). API key subscribes /play/* only. */
  jwt?: string;
  onEvent: (e: ChannelEvent) => void;
  /** Called on reconnect — caller must re-GET /state to close the gap. */
  onGap?: () => void;
  onStatus?: (s: LiveStatus) => void;
}

interface WireMsg {
  type?: string;
  id?: string;
  event?: unknown;
  connectionTimeoutMs?: number;
  errors?: { errorType?: string; errorCode?: number; message?: string }[];
}

function b64url(obj: unknown): string {
  return btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function authFor(jwt?: string): Record<string, string> {
  const host = { host: EVENT_HTTP };
  if (jwt) return { ...host, Authorization: jwt };
  return { ...host, "x-api-key": EVENT_API_KEY };
}

function opAuth(jwt?: string): Record<string, string> {
  if (jwt) return { Authorization: jwt };
  return { "x-api-key": EVENT_API_KEY };
}

/** An auth failure will not heal by retrying; polling takes over instead. */
function isAuthFailure(msg: WireMsg): boolean {
  const errors = msg.errors ?? [];
  return errors.some(
    (e) => e.errorType === "UnauthorizedException" || e.errorType === "ForbiddenException" ||
      e.errorCode === 401 || e.errorCode === 403,
  );
}

/**
 * Subscribe-only AppSync Events client.
 * Flow: GET /state first (caller), subscribe, apply only seq > snapshot.seq,
 * re-GET /state on every reconnect. Never publishes.
 */
export function subscribe(opts: SubscribeOpts): () => void {
  const channelPath = `/${opts.channel}/${opts.gameId.toUpperCase()}`;
  const canAuth = opts.channel === "play" ? EVENT_API_KEY.length > 0 || !!opts.jwt : !!opts.jwt;
  if (!isRealtimeConfigured() || !canAuth) {
    // The app stays fully usable through snapshot polling. Do this async so
    // callers can install their state setters before the callback runs.
    queueMicrotask(() => opts.onStatus?.("offline"));
    return () => undefined;
  }

  let dead = false;
  let fatal = false;
  let ws: WebSocket | null = null;
  let maxSeq = opts.fromSeq;
  let kaTimer: ReturnType<typeof setTimeout> | null = null;
  let backoff = 1000;
  let everLive = false;
  const subId = `sub-${Math.random().toString(36).slice(2, 10)}`;

  const status = (s: LiveStatus) => opts.onStatus?.(s);

  function armKaWatchdog(timeoutMs: number): void {
    if (kaTimer) clearTimeout(kaTimer);
    kaTimer = setTimeout(() => {
      if (dead) return;
      try {
        ws?.close();
      } catch {
        /* reconnect loop handles it */
      }
    }, timeoutMs);
  }

  /**
   * AppSync delivers `{"type":"data","event":["<stringified envelope>", …]}` —
   * an ARRAY of JSON-stringified events (up to five per publish). Decode each
   * one; a single object is accepted for local tests only.
   */
  function handleData(raw: unknown): void {
    const payloads: unknown[] = Array.isArray(raw) ? raw : [raw];
    for (const payload of payloads) {
      let env: { seq: unknown; ts: unknown; event: unknown } | null = null;
      try {
        const parsed: unknown = typeof payload === "string" ? JSON.parse(payload) : payload;
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          env = parsed as { seq: unknown; ts: unknown; event: unknown };
        }
      } catch {
        continue;
      }
      if (!env || typeof env.seq !== "number" || !env.event || typeof env.event !== "object") continue;
      // Never trust the wire: drop frames with an unknown event discriminant
      // instead of letting a malformed payload crash a QuestionCard or board.
      const type = (env.event as { type?: unknown }).type;
      const known =
        opts.channel === "play"
          ? type === "GAME_STARTED" || type === "QUESTION_PUSHED" || type === "QUESTION_LOCKED" ||
            type === "GAME_OVER" || type === "ROPE_UPDATE"
          : type === "PLAYER_JOINED" || type === "ROPE_UPDATE" || type === "ANSWER_PROGRESS" ||
            type === "LEADERBOARD_UPDATE" || type === "GAME_OVER";
      if (!known) continue;
      const seq: number = env.seq;
      if (seq <= maxSeq) continue; // duplicate or snapshot already has it
      if (seq > maxSeq + 1) opts.onGap?.(); // a jump means a frame was lost → snapshot repair
      maxSeq = seq;
      opts.onEvent({
        seq,
        ts: typeof env.ts === "number" ? env.ts : Date.now(),
        event: env.event as PlayEvent | AdminEvent,
      });
    }
  }

  function connect(): void {
    if (dead || fatal) return;
    status(everLive ? "reconnecting" : "connecting");
    const proto = `header-${b64url(authFor(opts.jwt))}`;
    let sock: WebSocket;
    try {
      sock = new WebSocket(`wss://${EVENT_REALTIME}/event/realtime`, ["aws-appsync-event-ws", proto]);
    } catch {
      scheduleReconnect();
      return;
    }
    ws = sock;

    const openTimer = setTimeout(() => {
      try {
        sock.close();
      } catch {
        /* handled by onclose */
      }
    }, 10_000);

    const sendSubscribe = () => {
      sock.send(
        JSON.stringify({
          id: subId,
          type: "subscribe",
          channel: channelPath,
          authorization: opAuth(opts.jwt),
        }),
      );
    };

    sock.onopen = () => {
      // The protocol requires connection_ack before any subscribe message.
      sock.send(JSON.stringify({ type: "connection_init" }));
    };

    sock.onmessage = (m) => {
      let msg: WireMsg;
      try {
        msg = JSON.parse(m.data as string) as WireMsg;
      } catch {
        return;
      }
      if (msg.type === "connection_ack") {
        clearTimeout(openTimer);
        armKaWatchdog(typeof msg.connectionTimeoutMs === "number" ? msg.connectionTimeoutMs : 300_000);
        sendSubscribe();
        return;
      }
      if (msg.type === "ka") {
        armKaWatchdog(300_000);
        return;
      }
      if (msg.type === "subscribe_success" && msg.id === subId) {
        clearTimeout(openTimer);
        backoff = 1000;
        status("live");
        if (everLive) opts.onGap?.();
        everLive = true;
        return;
      }
      if ((msg.type === "data" || msg.type === "message") && msg.id === subId) {
        handleData(msg.event);
        return;
      }
      if (msg.type === "data" && !msg.id) {
        handleData(msg.event);
        return;
      }
      if (
        msg.type === "connection_error" || msg.type === "error" ||
        msg.type === "subscribe_error" || msg.type === "broadcast_error"
      ) {
        if (isAuthFailure(msg)) {
          // Expired/wrong key or JWT: do not reconnect forever, fall back to polling.
          fatal = true;
          status("offline");
        } else if (msg.type === "subscribe_error") {
          // A rejected subscription leaves a ka-fed socket with no events.
          status("offline");
        }
        try {
          sock.close();
        } catch {
          /* already closed */
        }
      }
    };

    sock.onclose = () => {
      clearTimeout(openTimer);
      if (kaTimer) clearTimeout(kaTimer);
      scheduleReconnect();
    };
    sock.onerror = () => {
      try {
        sock.close();
      } catch {
        /* onclose drives reconnect */
      }
    };
  }

  function scheduleReconnect(): void {
    if (dead || fatal) return;
    status("reconnecting");
    const delay = Math.min(15_000, backoff * (0.5 + Math.random()));
    backoff = Math.min(15_000, backoff * 2);
    setTimeout(() => {
      if (!dead && !fatal) {
        opts.onGap?.();
        connect();
      }
    }, delay);
  }

  connect();
  return () => {
    dead = true;
    if (kaTimer) clearTimeout(kaTimer);
    try {
      ws?.send(JSON.stringify({ id: subId, type: "unsubscribe" }));
      ws?.close();
    } catch {
      /* closing */
    }
  };
}

export function isSocketConfigured(): boolean {
  return isRealtimeConfigured() && EVENT_HTTP.length > 0 && EVENT_REALTIME.length > 0;
}

/** Countdown source of truth: server deadline minus local clock. Never a client duration. */
export function msUntil(deadlineMs: number): number {
  return Math.max(0, deadlineMs - Date.now());
}
