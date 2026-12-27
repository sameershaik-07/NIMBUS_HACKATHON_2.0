import { describe, expect, it, vi } from "vitest";
import {
  enterFullscreen,
  fullscreenSupported,
  isFullscreenActive,
  leaveFullscreen,
  newFullscreenEventId,
  quizFullscreenInEffect,
  shouldEnforceFullscreen,
} from "./fullscreen";

function makeDoc(options: { enabled?: boolean; active?: boolean; deny?: boolean } = {}) {
  let active = Boolean(options.active);
  const requestFullscreen = vi.fn(async () => {
    if (options.deny) throw new Error("denied");
    active = true;
  });
  const exitFullscreen = vi.fn(async () => {
    active = false;
  });
  const doc = {
    fullscreenEnabled: options.enabled ?? true,
    get fullscreenElement() {
      return active ? {} : null;
    },
    documentElement: { requestFullscreen },
    exitFullscreen,
  } as unknown as Document;
  return { doc, requestFullscreen, exitFullscreen };
}

describe("fullscreen helpers", () => {
  it("detects browser support from fullscreenEnabled and requestFullscreen", () => {
    expect(fullscreenSupported(makeDoc({ enabled: true }).doc)).toBe(true);
    expect(fullscreenSupported(makeDoc({ enabled: false }).doc)).toBe(false);
    const missing = {
      fullscreenEnabled: true,
      documentElement: {},
    } as unknown as Document;
    expect(fullscreenSupported(missing)).toBe(false);
  });

  it("reports active fullscreen and enters through the document element", async () => {
    const { doc, requestFullscreen } = makeDoc();
    expect(isFullscreenActive(doc)).toBe(false);
    await expect(enterFullscreen(doc)).resolves.toBe(true);
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(isFullscreenActive(doc)).toBe(true);
    // Already fullscreen: no duplicate request.
    await expect(enterFullscreen(doc)).resolves.toBe(true);
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
  });

  it("returns false instead of throwing when fullscreen is denied or unsupported", async () => {
    await expect(enterFullscreen(makeDoc({ deny: true }).doc)).resolves.toBe(false);
    await expect(enterFullscreen(makeDoc({ enabled: false }).doc)).resolves.toBe(false);
  });

  it("leaves fullscreen only when it is active", async () => {
    const { doc, exitFullscreen } = makeDoc({ active: true });
    await leaveFullscreen(doc);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    await leaveFullscreen(doc);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it("enforces Live Quiz from lobby until results, releasing on FINISHED", () => {
    expect(quizFullscreenInEffect({ gameType: "LIVE_QUIZ", status: "LOBBY" })).toBe(true);
    expect(quizFullscreenInEffect({ gameType: "LIVE_QUIZ", status: "ACTIVE" })).toBe(true);
    expect(quizFullscreenInEffect({ gameType: "LIVE_QUIZ", status: "QUESTION_RESULTS" })).toBe(true);
    expect(quizFullscreenInEffect({ gameType: "LIVE_QUIZ", status: "FINISHED" })).toBe(false);
    expect(quizFullscreenInEffect({ gameType: "TUG_OF_WAR", status: "ACTIVE" })).toBe(false);
    expect(quizFullscreenInEffect(null)).toBe(false);
  });

  it("skips enforcement for unsupported browsers when the room allows them", () => {
    const quiz = { gameType: "LIVE_QUIZ" as const, status: "ACTIVE" as const };
    expect(shouldEnforceFullscreen(quiz, true)).toBe(true);
    expect(shouldEnforceFullscreen(quiz, false)).toBe(false);
    expect(shouldEnforceFullscreen({ gameType: "LIVE_QUIZ", status: "FINISHED" }, true)).toBe(false);
    expect(shouldEnforceFullscreen({ gameType: "TUG_OF_WAR", status: "ACTIVE" }, true)).toBe(false);
  });

  it("mints distinct event ids within the schema bounds", () => {
    const first = newFullscreenEventId();
    const second = newFullscreenEventId();
    expect(first.length).toBeGreaterThanOrEqual(8);
    expect(first.length).toBeLessThanOrEqual(64);
    expect(second.length).toBeGreaterThanOrEqual(8);
    expect(second.length).toBeLessThanOrEqual(64);
    expect(first).not.toBe(second);
  });
});
