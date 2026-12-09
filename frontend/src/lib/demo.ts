const KEY = "nimbus.demo.v1";

export function isDemoMode(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setDemoMode(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode — demo just won't survive reload */
  }
}

/** fetch() throws TypeError on network failure (DNS, refused, CORS, offline). */
export function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError;
}
