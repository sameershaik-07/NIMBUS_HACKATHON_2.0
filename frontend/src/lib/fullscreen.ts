import type { PlayerSnapshot } from "../../../shared/types";

/** True when this browser can fullscreen a regular page (iPhone Safari cannot). */
export function fullscreenSupported(doc: Document = document): boolean {
  return Boolean(
    doc.fullscreenEnabled &&
      doc.documentElement &&
      typeof doc.documentElement.requestFullscreen === "function",
  );
}

export function isFullscreenActive(doc: Document = document): boolean {
  return Boolean(doc.fullscreenElement);
}

/** Must be called from a user gesture (tap/click). Returns whether fullscreen is active. */
export async function enterFullscreen(doc: Document = document): Promise<boolean> {
  if (isFullscreenActive(doc)) return true;
  if (!fullscreenSupported(doc)) return false;
  try {
    await doc.documentElement.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

export async function leaveFullscreen(doc: Document = document): Promise<void> {
  if (!isFullscreenActive(doc) || typeof doc.exitFullscreen !== "function") return;
  try {
    await doc.exitFullscreen();
  } catch {
    /* the browser may already have left fullscreen */
  }
}

/** Live Quiz stays enforced from join through QUESTION_RESULTS, releasing on FINISHED. */
export function quizFullscreenInEffect(
  snap: Pick<PlayerSnapshot, "gameType" | "status"> | null | undefined,
): boolean {
  return Boolean(snap && snap.gameType === "LIVE_QUIZ" && snap.status !== "FINISHED");
}

/** Only browsers that support fullscreen can enforce warnings; ALLOW rooms admit
 *  unsupported browsers without enforcement, BLOCK rooms reject them at join. */
export function shouldEnforceFullscreen(
  snap: Pick<PlayerSnapshot, "gameType" | "status"> | null | undefined,
  supported: boolean = fullscreenSupported(),
): boolean {
  return supported && quizFullscreenInEffect(snap);
}

/** Idempotency key for one warning report (8–64 chars for the shared schema). */
export function newFullscreenEventId(): string {
  const cryptoObj = typeof globalThis.crypto !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") return cryptoObj.randomUUID();
  return `fs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
