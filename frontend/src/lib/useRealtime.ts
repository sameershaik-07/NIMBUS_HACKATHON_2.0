import { useEffect, useRef, useState } from "react";
import type { AdminEvent, PlayEvent } from "../../../shared/types";
import { subscribe, type ChannelEvent, type LiveStatus } from "./events";
import { isMockMode } from "./useAdminSnapshot";
import { isRealtimeConfigured } from "./config";
import { mockSubscribe } from "./mock";

interface Opts {
  channel: "play" | "admin";
  gameId: string;
  jwt?: string;
  /** Highest seq already applied from GET /state. Events at or below it are stale. */
  snapshotSeq?: number;
  onEvent: (e: PlayEvent | AdminEvent) => void;
  onSnapshot?: () => void;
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
    if (isMockMode()) return "live";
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
    void cb.current.onSnapshot?.();
    if (isMockMode()) {
      setStatus("live");
      return mockSubscribe(channel, gameId, 0, (_seq, e) => cb.current.onEvent(e));
    }

    const unsub = subscribe({
      channel,
      gameId,
      fromSeq: 0,
      ...(jwt ? { jwt } : {}),
      onEvent: (e: ChannelEvent) => {
        if (e.seq <= minSeq.current) return;
        minSeq.current = e.seq;
        cb.current.onEvent(e.event);
      },
      onGap: () => void cb.current.onSnapshot?.(),
      onStatus: setStatus,
    });
    void cb.current.onSnapshot?.();
    return unsub;
    // gameId/channel/jwt identity only — callbacks flow via ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, gameId, jwt]);

  // Polling keeps the game playable on a missing/expired subscribe key and
  // covers networks where WebSockets are blocked. In the offline demo it is a
  // safety net for a BroadcastChannel message that arrived before this tab
  // subscribed.
  useEffect(() => {
    if (status === "live" && !isMockMode()) return;
    const timer = setInterval(() => void cb.current.onSnapshot?.(), pollMs);
    return () => clearInterval(timer);
  }, [status, pollMs]);

  return { live: status === "live", status };
}
