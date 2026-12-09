const HTTP = (import.meta.env.VITE_HTTP_API as string | undefined) ?? "";
const CACHE_KEY = "nimbus.backend.probe.v1";

export type BackendStatus = "unknown" | "reachable" | "unreachable" | "unconfigured";

/**
 * One cheap request that proves the HTTP API answers at all.
 * Any HTTP response (even 400/404 for the bogus id) means reachable;
 * a thrown TypeError means network failure. Result is cached per session.
 */
export async function probeBackend(): Promise<BackendStatus> {
  if (!HTTP) return "unconfigured";
  try {
    const cached = sessionStorage.getItem(CACHE_KEY);
    if (cached === "reachable" || cached === "unreachable") return cached;
  } catch {
    /* ignore */
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    await fetch(`${HTTP}/state/PROBE00`, { signal: ctrl.signal });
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
  return HTTP !== "";
}
