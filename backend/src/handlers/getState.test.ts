import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  authPlayer: vi.fn(),
  getGame: vi.fn(),
  batchGetItems: vi.fn(),
}));

vi.mock("../lib/store.js", () => ({
  authPlayer: store.authPlayer,
  getGame: store.getGame,
  batchGetItems: store.batchGetItems,
}));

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
    store.getGame.mockResolvedValue({
      gameId: "ABC234",
      gameType: "TUG_OF_WAR",
      status: "ACTIVE",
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
    });
    store.batchGetItems.mockResolvedValue([
      { PK: "GAME#ABC234", SK: "Q#q1", qId: "q1", text: "Q1", options: OPTIONS, correctOption: "C", ttl: 9999999999 },
      { PK: "GAME#ABC234", SK: "Q#q2", qId: "q2", text: "Q2", options: OPTIONS, correctOption: "D", ttl: 9999999999 },
    ]);
  });

  it("does not expose correctOption in the Tug bank snapshot", async () => {
    const snapshot = bodyOf(await run(event()));
    expect(snapshot.bank).toEqual([
      { qId: "q1", text: "Q1", options: OPTIONS },
      { qId: "q2", text: "Q2", options: OPTIONS },
    ]);
    expect(JSON.stringify(snapshot)).not.toContain("correctOption");
  });
});
