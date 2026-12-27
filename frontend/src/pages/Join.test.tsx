// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JoinResponse, RoomInfo } from "../../../shared/types";

const apiMock = vi.hoisted(() => ({
  roomInfo: vi.fn(),
  join: vi.fn(),
}));
const storageMock = vi.hoisted(() => ({
  loadToken: vi.fn(() => null),
  saveToken: vi.fn(),
}));

vi.mock("../lib/api", () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  api: apiMock,
  loadToken: storageMock.loadToken,
  saveToken: storageMock.saveToken,
}));

import { Join } from "./Join";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let fullscreenEl: Element | null = null;
let fullscreenEnabled = true;
let callOrder: string[] = [];

function room(overrides: Partial<RoomInfo> = {}): RoomInfo {
  return {
    gameId: "ABC234",
    gameType: "LIVE_QUIZ",
    status: "LOBBY",
    questionCount: 2,
    playerCount: 0,
    teamACount: 0,
    teamBCount: 0,
    teamCap: 5,
    joinable: true,
    unsupportedBrowserPolicy: "ALLOW",
    ...overrides,
  };
}

function joinResponse(gameType: "LIVE_QUIZ" | "TUG_OF_WAR" = "LIVE_QUIZ"): JoinResponse {
  return {
    playerId: "p-1",
    playerToken: "player-token",
    gameId: "ABC234",
    gameType,
    team: gameType === "LIVE_QUIZ" ? "SOLO" : "A",
    snapshot: {
      gameId: "ABC234",
      gameType,
      status: "LOBBY",
      team: gameType === "LIVE_QUIZ" ? "SOLO" : "A",
      score: 0,
      totalTimeMs: 0,
      answeredCount: 0,
      questionCount: 2,
      order: ["q1", "q2"],
      fullscreenWarnings: 0,
      excludedFromResults: false,
      unsupportedBrowserPolicy: "ALLOW",
      seq: 1,
    },
  };
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mountJoin() {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/join/ABC234"]}>
        <Routes>
          <Route path="/join/:roomCode" element={<Join />} />
          <Route path="/play/:roomCode" element={<div>Play screen</div>} />
        </Routes>
      </MemoryRouter>,
    );
    await Promise.resolve();
    await Promise.resolve();
  });
  await flush();
}

async function fillAndSubmit(name = "Ravi") {
  const input = container.querySelector("#nickname") as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, name);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const form = container.querySelector("form") as HTMLFormElement;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await flush();
  await flush();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  callOrder = [];
  fullscreenEl = null;
  fullscreenEnabled = true;

  Object.defineProperty(document, "fullscreenEnabled", {
    configurable: true,
    get: () => fullscreenEnabled,
  });
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => fullscreenEl,
  });
  document.documentElement.requestFullscreen = vi.fn(async () => {
    callOrder.push("fullscreen");
    fullscreenEl = document.documentElement;
    document.dispatchEvent(new Event("fullscreenchange"));
  });
  document.exitFullscreen = vi.fn(async () => {
    fullscreenEl = null;
  });

  apiMock.roomInfo.mockReset();
  apiMock.join.mockReset();
  apiMock.roomInfo.mockResolvedValue(room());
  apiMock.join.mockImplementation(async () => {
    callOrder.push("join");
    return joinResponse();
  });
  storageMock.loadToken.mockReset();
  storageMock.loadToken.mockReturnValue(null);
  storageMock.saveToken.mockReset();

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  sessionStorage.clear();
});

describe("Join fullscreen flow", () => {
  it("requests fullscreen synchronously in the submit gesture before calling join", async () => {
    await mountJoin();
    expect(container.textContent).toContain("Live Quiz runs in fullscreen");

    await fillAndSubmit();

    expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(["fullscreen", "join"]);
    expect(apiMock.join).toHaveBeenCalledWith("ABC234", "Ravi", "A", true);
    expect(storageMock.saveToken).toHaveBeenCalledWith("ABC234", "player-token");
    expect(container.textContent).toContain("Play screen");
  });

  it("does not request fullscreen for Tug of War", async () => {
    apiMock.roomInfo.mockResolvedValue(room({ gameType: "TUG_OF_WAR" }));
    apiMock.join.mockImplementation(async () => {
      callOrder.push("join");
      return joinResponse("TUG_OF_WAR");
    });
    await mountJoin();
    await fillAndSubmit();

    expect(document.documentElement.requestFullscreen).not.toHaveBeenCalled();
    expect(callOrder).toEqual(["join"]);
    expect(apiMock.join).toHaveBeenCalledWith("ABC234", "Ravi", "A", true);
  });

  it("blocks unsupported browsers when the host chose BLOCK", async () => {
    fullscreenEnabled = false;
    apiMock.roomInfo.mockResolvedValue(room({ unsupportedBrowserPolicy: "BLOCK" }));
    await mountJoin();

    expect(container.textContent).toContain("blocked browsers that can't go fullscreen");
    const button = container.querySelector("button[type='submit']") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await fillAndSubmit();
    expect(apiMock.join).not.toHaveBeenCalled();
  });

  it("allows unsupported browsers without fullscreen when the host chose ALLOW", async () => {
    fullscreenEnabled = false;
    apiMock.roomInfo.mockResolvedValue(room({ unsupportedBrowserPolicy: "ALLOW" }));
    apiMock.join.mockImplementation(async () => {
      callOrder.push("join");
      return joinResponse();
    });
    await mountJoin();
    expect(container.textContent).toContain("Fullscreen isn't available in this browser");

    await fillAndSubmit();

    expect(document.documentElement.requestFullscreen).not.toHaveBeenCalled();
    expect(apiMock.join).toHaveBeenCalledWith("ABC234", "Ravi", "A", false);
    expect(container.textContent).toContain("Play screen");
  });

  it("does not call join when the browser denies the fullscreen request", async () => {
    document.documentElement.requestFullscreen = vi.fn(async () => {
      throw new Error("denied");
    });
    await mountJoin();
    await fillAndSubmit();

    expect(apiMock.join).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Fullscreen is required for Live Quiz");
    expect(container.querySelector("button[type='submit']")?.textContent).toContain("Join the room");
  });
});
