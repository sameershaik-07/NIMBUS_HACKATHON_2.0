import { useCallback, useEffect, useState } from "react";
import type { AdminSnapshot } from "../../../shared/types";
import { api, loadAdminJwt } from "./api";
import { mockApi } from "./mock";

export function isMockMode(): boolean {
  return (
    (import.meta.env.VITE_MOCK as string | undefined) === "true" ||
    (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("mock"))
  );
}

/** Admin snapshot with 2s polling fallback (covers missed admin events). */
export function useAdminSnapshot(code: string): {
  snap: AdminSnapshot | null;
  err: string;
  refresh: () => Promise<void>;
} {
  const [snap, setSnap] = useState<AdminSnapshot | null>(null);
  const [err, setErr] = useState("");

  const refresh = useCallback(async () => {
    try {
      const s = isMockMode() ? mockApi.adminSnapshot(code) : await api.adminSnapshot(code, loadAdminJwt() ?? "");
      setSnap(s);
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't load the room.");
    }
  }, [code]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [refresh]);

  return { snap, err, refresh };
}
