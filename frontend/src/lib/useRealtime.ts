import { useEffect, useRef, useState } from "react";
import type { AdminEvent, PlayEvent } from "../../../shared/types";
import { subscribe, type ChannelEvent } from "./events";
import { isMockMode } from "./useAdminSnapshot";
import { mockSubscribe } from "./mock";

interface Opts {
  channel: "play" | "admin";
  gameId: string;
  jwt?: string;
  onEvent: (e: PlayEvent | AdminEvent) => void;
  onSnapshot?: () => void;
}

/** Shared subscribe + snapshot-then-delta + gap-resync wiring (mock-aware). */
export function useRealtime({ channel, gameId, jwt, onEvent, onSnapshot }: Opts): boolean {
  const [live, setLive] = useState(false);
  const cb = useRef({ onEvent, onSnapshot });
  cb.current = { onEvent, onSnapshot };

  useEffect(() => {
    void onSnapshot?.();
    if (isMockMode()) {
      setLive(true);
      return mockSubscribe(channel, gameId, 0, (_seq, e) => cb.current.onEvent(e));
    }
    const unsub = subscribe({
      channel,
      gameId,
      fromSeq: 0,
      ...(jwt ? { jwt } : {}),
      onEvent: (e: ChannelEvent) => cb.current.onEvent(e.event),
      onGap: () => void cb.current.onSnapshot?.(),
      onStatus: (s) => setLive(s === "live"),
    });
    void cb.current.onSnapshot?.();
    return unsub;
    // gameId/channel identity only — callbacks flow via ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, gameId]);

  return live;
}
