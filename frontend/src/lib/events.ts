import type { AdminEvent, PlayEvent } from "../../../shared/types";

const REALTIME = (import.meta.env.VITE_EVENT_REALTIME as string | undefined) ?? "";
const HTTP_DOMAIN = (import.meta.env.VITE_EVENT_HTTP as string | undefined) ?? "";
const API_KEY = (import.meta.env.VITE_EVENT_API_KEY as string | undefined) ?? "";

export type ChannelEvent = {
  seq: number;
  ts: number;
  event: PlayEvent | AdminEvent;
};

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
  onStatus?: (s: "connecting" | "live" | "reconnecting") => void;
}

function b64url(obj: unknown): string {
  return btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function authFor(jwt?: string): Record<string, string> {
  const host = { host: HTTP_DOMAIN };
  if (jwt) return { ...host, Authorization: jwt };
  return { ...host, "x-api-key": API_KEY };
}

function opAuth(jwt?: string): Record<string, string> {
  if (jwt) return { Authorization: jwt };
  return { "x-api-key": API_KEY };
}

interface WireMsg {
  type?: string;
  id?: string;
  event?: unknown;
  connectionTimeoutMs?: number;
}

/**
 * Subscribe-only AppSync Events client.
 * Flow: GET /state first (caller), subscribe, apply only seq > fromSeq,
 * re-GET /state on every reconnect. Never publishes.
 */
export function subscribe(opts: SubscribeOpts): () => void {
  const channelPath = `/${opts.channel}/${opts.gameId.toUpperCase()}`;
  let dead = false;
  let ws: WebSocket | null = null;
  let maxSeq = opts.fromSeq;
  let kaTimer: ReturnType<typeof setTimeout> | null = null;
  let backoff = 1000;
  let everLive = false;
  const subId = `sub-${Math.random().toString(36).slice(2, 10)}`;

  const status = (s: "connecting" | "live" | "reconnecting") => opts.onStatus?.(s);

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

  function handleData(raw: unknown): void {
    let env: { seq: unknown; ts: unknown; event: unknown } | null = null;
    try {
      const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (typeof parsed === "object" && parsed !== null) {
        env = parsed as { seq: unknown; ts: unknown; event: unknown };
      }
    } catch {
      return;
    }
    if (!env || typeof env.seq !== "number") return; // stale or malformed
    const seq: number = env.seq;
    if (seq <= maxSeq) return; // duplicate or snapshot already has it
    maxSeq = seq;
    opts.onEvent({
      seq,
      ts: typeof env.ts === "number" ? env.ts : Date.now(),
      event: env.event as PlayEvent | AdminEvent,
    });
  }

  function connect(): void {
    if (dead) return;
    status(everLive ? "reconnecting" : "connecting");
    const proto = `header-${b64url(authFor(opts.jwt))}`;
    let sock: WebSocket;
    try {
      sock = new WebSocket(`wss://${REALTIME}/event/realtime`, ["aws-appsync-event-ws", proto]);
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
    }, 10000);

    sock.onopen = () => {
      // Optional per protocol; wait for ack when the server sends one.
      sock.send(JSON.stringify({ type: "connection_init" }));
      sock.send(
        JSON.stringify({
          id: subId,
          type: "subscribe",
          channel: channelPath,
          authorization: opAuth(opts.jwt),
        }),
      );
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
        armKaWatchdog(typeof msg.connectionTimeoutMs === "number" ? msg.connectionTimeoutMs : 300000);
        return;
      }
      if (msg.type === "ka") {
        armKaWatchdog(300000);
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
        // Single-subscription fallback: accept channel data without id.
        handleData(msg.event);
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
    if (dead) return;
    status("reconnecting");
    // Full jitter on exponential backoff; playable again in well under 2 s on flaps.
    const delay = Math.min(15000, backoff * (0.5 + Math.random()));
    backoff = Math.min(15000, backoff * 2);
    setTimeout(() => {
      if (!dead) {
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

export function isRealtimeConfigured(): boolean {
  return REALTIME.length > 0 && HTTP_DOMAIN.length > 0;
}

/** Countdown source of truth: server deadline minus local clock. Never a client duration. */
export function msUntil(deadlineMs: number): number {
  return Math.max(0, deadlineMs - Date.now());
}
