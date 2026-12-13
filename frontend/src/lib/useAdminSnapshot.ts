import { useCallback, useEffect, useRef, useState } from "react";
import type { AdminSnapshot } from "../../../shared/types";
import { api, loadAdminJwt } from "./api";

/** Admin snapshot with 2s polling fallback (covers missed admin events). */
export function useAdminSnapshot(code: string): {
  snap: AdminSnapshot | null;
  err: string;
  refresh: () => Promise<void>;
} {
  const [snap, setSnap] = useState<AdminSnapshot | null>(null);
  const [err, setErr] = useState("");
  // Same stampede guard as the player refresh: the 2 s interval must not
  // stack concurrent snapshots on a slow link.
  const inflight = useRef(false);

  const refresh = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const s = await api.adminSnapshot(code, loadAdminJwt() ?? "");
      setSnap(s);
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't load the room.");
    } finally {
      inflight.current = false;
    }
  }, [code]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [refresh]);

  return { snap, err, refresh };
}
