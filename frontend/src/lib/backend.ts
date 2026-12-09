import { HTTP_BASE, isHttpConfigured as configured } from "./config";

const CACHE_KEY = "nimbus.backend.probe.v2";

export type BackendStatus = "unknown" | "reachable" | "unreachable" | "unconfigured";

/**
 * One cheap request that proves the HTTP API answers at all.
 * Any HTTP response (even 401/404 for the bogus id) means reachable;
 * a thrown TypeError means network failure. Result is cached per session.
 */
export async function probeBackend(): Promise<BackendStatus> {
  if (!configured()) return "unconfigured";
  try {
    const cached = sessionStorage.getItem(CACHE_KEY);
    if (cached === "reachable" || cached === "unreachable") return cached;
  } catch {
    /* ignore */
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    await fetch(`${HTTP_BASE}/state?gameId=PROBE00`, { signal: ctrl.signal });
    try {
      sessionStorage.setItem(CACHE_KEY, "reachable");
    } catch {
      /* ignore */
    }
    return "reachable";
  } catch (e) {
    if (e instanceof TypeError) {
      try {
        sessionStorage.setItem(CACHE_KEY, "unreachable");
      } catch {
        /* ignore */
      }
      return "unreachable";
    }
    try {
      sessionStorage.setItem(CACHE_KEY, "reachable");
    } catch {
      /* ignore */
    }
    return "reachable";
  } finally {
    clearTimeout(t);
  }
}

export function isHttpConfigured(): boolean {
  return configured();
}

export function clearProbeCache(): void {
  try {
    sessionStorage.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}
