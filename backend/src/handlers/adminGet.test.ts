import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  getGame: vi.fn(),
  listPlayers: vi.fn(),
}));
const ddb = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("../lib/dynamo.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/dynamo.js")>();
  return { ...actual, ddb };
});
vi.mock("../lib/store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/store.js")>();
  return { ...actual, getGame: store.getGame, listPlayers: store.listPlayers };
});

import { handler } from "./adminGet.js";

const GAME = {
  gameId: "ABC234",
  gameType: "LIVE_QUIZ" as const,
  status: "ACTIVE" as const,
  adminSub: "admin-1",
  questionIds: ["q1"],
  questionCount: 1,
  timeLimitSec: 60,
  pointsPerQuestion: 10,
  unsupportedBrowserPolicy: "BLOCK" as const,
  currentQuestionIndex: 0,
  answeredThisQuestion: 1,
  teamACount: 0,
  teamBCount: 0,
  teamAScore: 0,
  teamBScore: 0,
  teamATimeMs: 0,
  teamBTimeMs: 0,
  playerCount: 3,
  playersFinished: 0,
  seq: 7,
  createdAt: 1,
  ttl: 9_999_999_999,
};

function adminEvent() {
  return {
    pathParameters: { id: "ABC234" },
    headers: { authorization: "Bearer admin-token" },
    requestContext: { authorizer: { jwt: { claims: { sub: "admin-1" } } } },
  } as unknown as Parameters<typeof handler>[0];
}

async function run(evt: ReturnType<typeof adminEvent>) {
  return handler(evt, {} as never, (() => undefined) as never);
}

function bodyOf(response: Awaited<ReturnType<typeof handler>>): Record<string, unknown> {
  return JSON.parse((response as { body: string }).body) as Record<string, unknown>;
}

describe("admin snapshot fullscreen exclusion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.getGame.mockResolvedValue({ ...GAME });
    store.listPlayers.mockResolvedValue([
      { playerId: "p-1", name: "Ada", team: "SOLO", score: 900, totalTimeMs: 1000, answeredCount: 1, finished: false, fullscreenWarnings: 3 },
      { playerId: "p-2", name: "Neha", team: "SOLO", score: 500, totalTimeMs: 2000, answeredCount: 1, finished: false, fullscreenWarnings: 1 },
      { playerId: "p-3", name: "Ravi", team: "SOLO", score: 400, totalTimeMs: 3000, answeredCount: 1, finished: false },
    ]);
    ddb.send.mockResolvedValue({
      Responses: {
        TestTable: [
          { qId: "q1", text: "Q1", options: { A: "a", B: "b", C: "c", D: "d" }, correctOption: "A" },
        ],
      },
    });
  });

  it("drops disqualified players from the board and exposes excludedPlayers", async () => {
    const snapshot = bodyOf(await run(adminEvent()));
    const leaderboard = snapshot.leaderboard as { playerId: string; rank: number }[];
    expect(leaderboard.map((entry) => entry.playerId)).toEqual(["p-2", "p-3"]);
    expect(leaderboard.map((entry) => entry.rank)).toEqual([1, 2]);
    expect(snapshot.excludedPlayers).toEqual([{ playerId: "p-1", name: "Ada" }]);
    expect(snapshot.unsupportedBrowserPolicy).toBe("BLOCK");
  });

  it("keeps excludedPlayers empty for Tug of War rooms", async () => {
    store.getGame.mockResolvedValue({ ...GAME, gameType: "TUG_OF_WAR", unsupportedBrowserPolicy: "ALLOW" });
    const snapshot = bodyOf(await run(adminEvent()));
    expect(snapshot.excludedPlayers).toEqual([]);
  });
});
