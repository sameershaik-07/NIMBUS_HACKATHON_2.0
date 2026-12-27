// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerSnapshot } from "../../../../shared/types";

const apiMock = vi.hoisted(() => ({
  reportFullscreenWarning: vi.fn(),
}));

vi.mock("../../lib/api", () => ({ api: apiMock }));

import { FullscreenGuard, useQuizFullscreen } from "./FullscreenGuard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let fullscreenEl: Element | null = null;
let fullscreenEnabled = true;
let visibility: DocumentVisibilityState = "visible";
let serverWarnings = 0;

function snap(overrides: Partial<PlayerSnapshot> = {}): PlayerSnapshot {
  return {
    gameId: "ABC234",
    gameType: "LIVE_QUIZ",
    status: "ACTIVE",
    team: "SOLO",
    score: 0,
    totalTimeMs: 0,
    answeredCount: 0,
    questionCount: 2,
    order: ["q1", "q2"],
    fullscreenWarnings: 0,
    excludedFromResults: false,
    unsupportedBrowserPolicy: "ALLOW",
    seq: 1,
    ...overrides,
  };
}

function Harness({
  playerSnap,
  token = "player-token",
  code = "ABC234",
}: {
  playerSnap: PlayerSnapshot;
  token?: string;
  code?: string;
}) {
  const state = useQuizFullscreen({ snap: playerSnap, token, code });
  return (
    <div>
      <output data-testid="guard-state">
        {`${state.warnings}|${String(state.excluded)}|${String(state.needsFullscreen)}`}
      </output>
      <FullscreenGuard state={state} />
    </div>
  );
}

function mount(playerSnap = snap()) {
  act(() => {
    root.render(<Harness playerSnap={playerSnap} />);
  });
}

async function clickButton(label: string) {
  const buttons = [...container.querySelectorAll("button")];
  const button = buttons.find((candidate) => candidate.textContent?.includes(label));
  expect(button, `button "${label}"`).toBeTruthy();
  await act(async () => {
    button?.click();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function dispatchFullscreenChange(active: boolean) {
  fullscreenEl = active ? document.documentElement : null;
  await act(async () => {
    document.dispatchEvent(new Event("fullscreenchange"));
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function dispatchVisibility(next: DocumentVisibilityState) {
  visibility = next;
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  serverWarnings = 0;
  fullscreenEl = null;
  fullscreenEnabled = true;
  visibility = "visible";

  Object.defineProperty(document, "fullscreenEnabled", {
    configurable: true,
    get: () => fullscreenEnabled,
  });
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => fullscreenEl,
  });
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  document.documentElement.requestFullscreen = vi.fn(async () => {
    fullscreenEl = document.documentElement;
    document.dispatchEvent(new Event("fullscreenchange"));
  });
  document.exitFullscreen = vi.fn(async () => {
    fullscreenEl = null;
    document.dispatchEvent(new Event("fullscreenchange"));
  });

  apiMock.reportFullscreenWarning.mockReset();
  apiMock.reportFullscreenWarning.mockImplementation(async () => {
    serverWarnings = Math.min(3, serverWarnings + 1);
    return {
      warnings: serverWarnings,
      remainingWarnings: Math.max(0, 3 - serverWarnings),
      excludedFromResults: serverWarnings >= 3,
    };
  });

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

describe("FullscreenGuard", () => {
  it("gates a refreshed/rejoined quiz behind Enter fullscreen without consuming a warning", async () => {
    fullscreenEl = null;
    mount();
    expect(container.textContent).toContain("Enter fullscreen to continue");
    expect(apiMock.reportFullscreenWarning).not.toHaveBeenCalled();

    await clickButton("Enter fullscreen");
    expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".fullscreen-guard-overlay")).toBeNull();
    expect(apiMock.reportFullscreenWarning).not.toHaveBeenCalled();
  });

  it("does not count tab hiding while sitting at the refresh gate", async () => {
    fullscreenEl = null;
    mount();
    expect(container.textContent).toContain("Enter fullscreen to continue");

    await dispatchVisibility("hidden");
    await dispatchVisibility("visible");
    expect(apiMock.reportFullscreenWarning).not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='guard-state']")?.textContent).toBe("0|false|true");

    await clickButton("Enter fullscreen");
    await dispatchVisibility("hidden");
    expect(apiMock.reportFullscreenWarning).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Fullscreen warning 1 of 3");
  });

  it("ignores unload visibility/fullscreen teardown during refresh or navigation", async () => {
    fullscreenEl = document.documentElement;
    mount();

    await act(async () => {
      window.dispatchEvent(new Event("beforeunload"));
      window.dispatchEvent(new Event("pagehide"));
      visibility = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
      fullscreenEl = null;
      document.dispatchEvent(new Event("fullscreenchange"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiMock.reportFullscreenWarning).not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='guard-state']")?.textContent).toBe("0|false|true");
  });

  it("shows warning 1 then 2, returns to fullscreen on tap, and excludes after the third exit", async () => {
    fullscreenEl = document.documentElement;
    mount();
    expect(container.querySelector(".fullscreen-guard-overlay")).toBeNull();

    await dispatchFullscreenChange(false);
    expect(apiMock.reportFullscreenWarning).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Fullscreen warning 1 of 3");
    expect(container.textContent).toContain("2 warnings left");
    expect(container.querySelector("[data-testid='guard-state']")?.textContent).toBe("1|false|true");

    await clickButton("Return to fullscreen");
    expect(container.querySelector(".fullscreen-guard-overlay")).toBeNull();
    expect(container.querySelector("[data-testid='guard-state']")?.textContent).toBe("1|false|false");

    await dispatchFullscreenChange(false);
    expect(container.textContent).toContain("Fullscreen warning 2 of 3");
    expect(container.textContent).toContain("1 warning left");
    await clickButton("Return to fullscreen");

    await dispatchFullscreenChange(false);
    expect(apiMock.reportFullscreenWarning).toHaveBeenCalledTimes(3);
    expect(container.textContent).toContain("Not listed in the results");
    expect(container.textContent).toContain("all 3 fullscreen warnings");
    expect(container.querySelector("[data-testid='guard-state']")?.textContent).toBe("3|true|true");
  });

  it("coalesces a visibility hide and fullscreen exit into one warning", async () => {
    fullscreenEl = document.documentElement;
    mount();

    await dispatchVisibility("hidden");
    fullscreenEl = null;
    await act(async () => {
      document.dispatchEvent(new Event("fullscreenchange"));
      await Promise.resolve();
    });
    await dispatchVisibility("visible");

    expect(apiMock.reportFullscreenWarning).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Fullscreen warning 1 of 3");
  });

  it("re-arms after a background interruption that kept fullscreen active", async () => {
    fullscreenEl = document.documentElement;
    mount();

    await dispatchVisibility("hidden");
    expect(apiMock.reportFullscreenWarning).toHaveBeenCalledTimes(1);
    await dispatchVisibility("visible");
    // Still fullscreen: the dialog offers Continue and dismisses.
    await clickButton("Continue");
    expect(container.querySelector(".fullscreen-guard-overlay")).toBeNull();

    await dispatchFullscreenChange(false);
    expect(apiMock.reportFullscreenWarning).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Fullscreen warning 2 of 3");
  });

  it("stops counting warnings once the game is FINISHED", async () => {
    fullscreenEl = document.documentElement;
    mount(snap({ status: "FINISHED" }));
    expect(container.querySelector(".fullscreen-guard-overlay")).toBeNull();

    await dispatchFullscreenChange(false);
    expect(apiMock.reportFullscreenWarning).not.toHaveBeenCalled();
    expect(container.querySelector(".fullscreen-guard-overlay")).toBeNull();
  });

  it("skips enforcement on unsupported browsers in ALLOW rooms", async () => {
    fullscreenEnabled = false;
    fullscreenEl = null;
    mount();
    expect(container.querySelector(".fullscreen-guard-overlay")).toBeNull();
    await dispatchVisibility("hidden");
    expect(apiMock.reportFullscreenWarning).not.toHaveBeenCalled();
  });

  it("retries a failed warning report without double-counting", async () => {
    vi.useFakeTimers();
    apiMock.reportFullscreenWarning
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ warnings: 1, remainingWarnings: 2, excludedFromResults: false });
    fullscreenEl = document.documentElement;
    mount();

    await act(async () => {
      fullscreenEl = null;
      document.dispatchEvent(new Event("fullscreenchange"));
      await Promise.resolve();
    });
    expect(apiMock.reportFullscreenWarning).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(900);
    });
    expect(apiMock.reportFullscreenWarning).toHaveBeenCalledTimes(2);
    expect(apiMock.reportFullscreenWarning.mock.calls[0]?.[2]).toBe(
      apiMock.reportFullscreenWarning.mock.calls[1]?.[2],
    );
    expect(container.querySelector("[data-testid='guard-state']")?.textContent).toBe("1|false|true");
  });

  it("trusts the server's FINISHED snapshot after an exit races the finish", async () => {
    // The server ignored the exit because the room finished; it returned the
    // existing count (2). The local optimistic third warning must not exclude.
    apiMock.reportFullscreenWarning.mockResolvedValueOnce({
      warnings: 2,
      remainingWarnings: 1,
      excludedFromResults: false,
    });
    fullscreenEl = document.documentElement;
    mount(snap({ fullscreenWarnings: 2 }));
    await dispatchFullscreenChange(false);
    expect(container.querySelector("[data-testid='guard-state']")?.textContent).toBe("3|true|true");

    await act(async () => {
      root.render(
        <Harness
          playerSnap={snap({
            status: "FINISHED",
            fullscreenWarnings: 2,
            excludedFromResults: false,
          })}
        />,
      );
      await Promise.resolve();
    });
    expect(container.querySelector(".fullscreen-guard-overlay")).toBeNull();
    expect(container.querySelector("[data-testid='guard-state']")?.textContent).toBe("3|false|false");
  });

  it("releases fullscreen when the quiz player leaves the Play screen", () => {
    fullscreenEl = document.documentElement;
    mount();
    act(() => root.unmount());
    expect(document.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(apiMock.reportFullscreenWarning).not.toHaveBeenCalled();
    root = createRoot(container);
  });
});
