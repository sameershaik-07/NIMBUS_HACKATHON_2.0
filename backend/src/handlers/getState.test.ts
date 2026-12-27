import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  authPlayer: vi.fn(),
  getGame: vi.fn(),
  batchGetItems: vi.fn(),
  listPlayers: vi.fn(),
}));

const ddb = vi.hoisted(() => ({ send: vi.fn(async (..._args: unknown[]) => ({})) }));

vi.mock("../lib/dynamo.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/dynamo.js")>();
  return { ...actual, ddb };
});

vi.mock("../lib/store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/store.js")>();
  return {
    ...actual,
    authPlayer: store.authPlayer,
    getGame: store.getGame,
    batchGetItems: store.batchGetItems,
    listPlayers: store.listPlayers,
  };
});

import { handler } from "./getState.js";

const OPTIONS = { A: "one", B: "two", C: "three", D: "four" };

function event(gameId = "ABC234") {
  return {
    queryStringParameters: { gameId },
    headers: { authorization: "Bearer player-token" },
  } as unknown as Parameters<typeof handler>[0];
}

async function run(evt: ReturnType<typeof event>) {
  return handler(evt, {} as never, (() => undefined) as never);
}

function bodyOf(response: Awaited<ReturnType<typeof handler>>): Record<string, unknown> {
  return JSON.parse((response as { body: string }).body) as Record<string, unknown>;
}

const BASE_GAME = {
  gameId: "ABC234",
  gameType: "TUG_OF_WAR" as const,
  status: "ACTIVE" as const,
  adminSub: "admin",
  questionIds: ["q1", "q2"],
  questionCount: 2,
  pointsPerQuestion: 10,
  currentQuestionIndex: -1,
  answeredThisQuestion: 0,
  teamACount: 1,
  teamBCount: 1,
  teamAScore: 10,
  teamBScore: 0,
  teamATimeMs: 1000,
  teamBTimeMs: 0,
  playerCount: 2,
  playersFinished: 0,
  seq: 7,
  createdAt: 1,
  ttl: 9999999999,
};

describe("getState player snapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.authPlayer.mockResolvedValue({
      playerId: "p-1",
      name: "player",
      team: "A",
      score: 10,
      totalTimeMs: 1000,
      order: ["q1", "q2"],
      answeredCount: 1,
      finished: false,
      lastStepAt: 0,
      tokenHash: "hash",
    });
    store.getGame.mockResolvedValue(BASE_GAME);
    store.batchGetItems.mockResolvedValue([
      { PK: "GAME#ABC234", SK: "Q#q1", qId: "q1", text: "Q1", options: OPTIONS, correctOption: "C", ttl: 9999999999 },
      { PK: "GAME#ABC234", SK: "Q#q2", qId: "q2", text: "Q2", options: OPTIONS, correctOption: "D", ttl: 9999999999 },
    ]);
    store.listPlayers.mockResolvedValue([]);
  });

  it("does not expose correctOption in the Tug bank snapshot", async () => {
    const snapshot = bodyOf(await run(event()));
    expect(snapshot.bank).toEqual([
      { qId: "q1", text: "Q1", options: OPTIONS },
      { qId: "q2", text: "Q2", options: OPTIONS },
    ]);
    expect(JSON.stringify(snapshot)).not.toContain("correctOption");
  });

  it("reveals the locked question key only after QUESTION_RESULTS", async () => {
    store.getGame.mockResolvedValue({
      ...BASE_GAME,
      gameType: "LIVE_QUIZ",
      status: "QUESTION_RESULTS",
      currentQuestionIndex: 0,
      questionStartedAt: 100,
      questionDeadlineAt: 6100,
    });
    store.authPlayer.mockResolvedValue({
      ...(await store.authPlayer()),
      team: "SOLO",
      order: ["q1", "q2"],
    });
    const snapshot = bodyOf(await run(event()));
    expect(snapshot.lastReveal).toEqual({ qId: "q1", index: 0, correctOption: "C" });
    expect(snapshot.activeQuestion).toBeUndefined();
  });

  it("returns a final result on the snapshot so polling clients can finish", async () => {
    store.getGame.mockResolvedValue({
      ...BASE_GAME,
      status: "FINISHED",
      teamAScore: 20,
      teamBScore: 10,
    });
    const snapshot = bodyOf(await run(event()));
    expect(snapshot.finale).toEqual({ winnerText: "Team A Wins! (20 pts)", winningTeam: "A" });
  });

  it("includes fullscreen warning state and excludes disqualified winners from the finale", async () => {
    store.getGame.mockResolvedValue({
      ...BASE_GAME,
      gameType: "LIVE_QUIZ",
      status: "FINISHED",
      currentQuestionIndex: 0,
      questionCount: 1,
      timeLimitSec: 60,
      unsupportedBrowserPolicy: "BLOCK",
    });
    store.authPlayer.mockResolvedValue({
      ...(await store.authPlayer()),
      team: "SOLO",
      score: 900,
      answeredCount: 1,
      fullscreenWarnings: 3,
      order: ["q1"],
    });
    store.listPlayers.mockResolvedValue([
      {
        playerId: "p-1",
        name: "player",
        score: 900,
        totalTimeMs: 1000,
        answeredCount: 1,
        fullscreenWarnings: 3,
      },
      {
        playerId: "p-2",
        name: "Neha",
        score: 500,
        totalTimeMs: 2000,
        answeredCount: 1,
        fullscreenWarnings: 1,
      },
    ]);
    const snapshot = bodyOf(await run(event()));
    expect(snapshot.fullscreenWarnings).toBe(3);
    expect(snapshot.excludedFromResults).toBe(true);
    expect(snapshot.unsupportedBrowserPolicy).toBe("BLOCK");
    expect(snapshot.finale).toEqual({ winnerText: "Neha Wins! (500 pts)" });
  });

  it("falls back to Game over when every quiz player is excluded", async () => {
    store.getGame.mockResolvedValue({
      ...BASE_GAME,
      gameType: "LIVE_QUIZ",
      status: "FINISHED",
      currentQuestionIndex: 0,
      questionCount: 1,
      timeLimitSec: 60,
    });
    store.authPlayer.mockResolvedValue({
      ...(await store.authPlayer()),
      team: "SOLO",
      fullscreenWarnings: 3,
      order: ["q1"],
    });
    store.listPlayers.mockResolvedValue([
      {
        playerId: "p-1",
        name: "player",
        score: 900,
        totalTimeMs: 1000,
        answeredCount: 1,
        fullscreenWarnings: 3,
      },
    ]);
    const snapshot = bodyOf(await run(event()));
    expect(snapshot.finale).toEqual({ winnerText: "Game over" });
  });

  it("forwards the device id to auth so the pinned seat loads", async () => {
    const pinned = {
      playerId: "p-1",
      name: "player",
      team: "A",
      score: 10,
      totalTimeMs: 1000,
      order: ["q1", "q2"],
      answeredCount: 1,
      finished: false,
      lastStepAt: 0,
      tokenHash: "hash",
    };
    store.authPlayer.mockImplementation(
      async (_g: string, _a?: string, d?: string) => (d === "device-0001-x" ? pinned : null),
    );
    const evt = {
      ...event(),
      headers: { authorization: "Bearer player-token", "x-device-id": "device-0001-x" },
    } as unknown as Parameters<typeof handler>[0];
    const res = await run(evt);
    expect((res as { statusCode: number }).statusCode).toBe(200);
    expect(store.authPlayer).toHaveBeenCalledWith("ABC234", "Bearer player-token", "device-0001-x");
  });

  it("rejects a copied token on a second device without leaking the score", async () => {
    store.authPlayer.mockResolvedValue(null);
    const evt = {
      ...event(),
      headers: { authorization: "Bearer player-token", "x-device-id": "device-9999-x" },
    } as unknown as Parameters<typeof handler>[0];
    const res = await run(evt);
    expect((res as { statusCode: number }).statusCode).toBe(401);
    expect(JSON.stringify(bodyOf(res))).not.toContain("score");
  });

  it("grandfathers a legacy seat without device id end to end", async () => {
    // Base mock resolves a seat with no deviceId and no device header is sent.
    const res = await run(event());
    expect((res as { statusCode: number }).statusCode).toBe(200);
  });

  it("omits the ip binding when the client IP is unavailable", async () => {
    const seen: unknown[] = [];
    ddb.send.mockImplementation(async (cmd: unknown) => {
      seen.push(cmd);
      return {};
    });
    // event() carries no requestContext, so getSourceIp() is undefined here.
    await run(event());
    const updates = seen.filter(
      (cmd) => (cmd as { constructor?: { name?: string } })?.constructor?.name === "UpdateCommand",
    );
    expect(updates.length).toBeGreaterThan(0);
    for (const update of updates) {
      const values = (update as { input: { ExpressionAttributeValues: Record<string, unknown> } }).input
        .ExpressionAttributeValues;
      expect(":ip" in values).toBe(false);
    }
  });
});
