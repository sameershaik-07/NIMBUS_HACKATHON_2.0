import { useEffect, useRef, useState } from "react";
import type { AdminEvent, PlayEvent } from "../../../shared/types";
import { subscribe, type ChannelEvent, type LiveStatus } from "./events";
import { isRealtimeConfigured } from "./config";

interface Opts {
  channel: "play" | "admin";
  gameId: string;
  jwt?: string;
  /** Highest seq already applied from GET /state. Events at or below it are stale. */
  snapshotSeq?: number;
  onEvent: (e: PlayEvent | AdminEvent) => void;
  onSnapshot?: () => void | Promise<unknown>;
  /** Snapshot polling cadence when the socket is unavailable. */
  pollMs?: number;
}

export interface RealtimeState {
  live: boolean;
  status: LiveStatus;
}

/**
 * Snapshot-first realtime hook.
 * - ignores events with seq <= the latest snapshot
 * - re-fetches on socket gaps/reconnects
 * - falls back to polling when the subscribe key/JWT is missing or rejected
 */
export function useRealtime({
  channel,
  gameId,
  jwt,
  snapshotSeq = 0,
  onEvent,
  onSnapshot,
  pollMs = 2500,
}: Opts): RealtimeState {
  const [status, setStatus] = useState<LiveStatus>(() => {
    if (!isRealtimeConfigured()) return "offline";
    return "connecting";
  });
  const cb = useRef({ onEvent, onSnapshot });
  cb.current = { onEvent, onSnapshot };
  const minSeq = useRef(snapshotSeq);

  useEffect(() => {
    minSeq.current = Math.max(minSeq.current, snapshotSeq);
  }, [snapshotSeq]);

  useEffect(() => {
    // Snapshot first, then subscribe with the snapshot's seq. Subscribing
    // first lets an event advance minSeq before the snapshot lands, and the
    // snapshot then overwrites fresher event state.
    let cancelled = false;
    let unsub: (() => void) | undefined;
    void (async () => {
      try {
        await cb.current.onSnapshot?.();
      } catch {
        /* a failed snapshot must not block the socket */
      }
      if (cancelled) return;
      unsub = subscribe({
        channel,
        gameId,
        fromSeq: minSeq.current,
        ...(jwt ? { jwt } : {}),
        onEvent: (e: ChannelEvent) => {
          if (e.seq <= minSeq.current) return;
          minSeq.current = e.seq;
          cb.current.onEvent(e.event);
        },
        onGap: () => void cb.current.onSnapshot?.(),
        onStatus: setStatus,
      });
    })();
    return () => {
      cancelled = true;
      unsub?.();
    };
    // gameId/channel/jwt identity only — callbacks flow via ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, gameId, jwt]);

  // Polling keeps the game playable on a missing/expired subscribe key and
  // covers networks where WebSockets are blocked. A slow poll also runs while
  // live: a dropped frame on an otherwise healthy socket must not strand a
  // player for the whole 5-minute keep-alive window.
  useEffect(() => {
    const cadence = status === "live" ? Math.max(pollMs * 2, 5000) : pollMs;
    const timer = setInterval(() => void cb.current.onSnapshot?.(), cadence);
    return () => clearInterval(timer);
  }, [status, pollMs]);

  return { live: status === "live", status };
}
