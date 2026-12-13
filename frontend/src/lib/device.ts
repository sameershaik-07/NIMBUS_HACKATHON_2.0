/** Stable per-phone id for the single-session seat pin.
 * One UUID per browser profile, persisted in localStorage. Never a secret —
 * the player token stays the credential; this only names the device. */

const STORAGE_KEY = "nimbus.device.v1";

function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through to the Math fallback */
  }
  return `dev-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}

let memoryFallback: string | null = null;

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const fresh = randomId();
    localStorage.setItem(STORAGE_KEY, fresh);
    return fresh;
  } catch {
    if (!memoryFallback) memoryFallback = randomId();
    return memoryFallback;
  }
}
