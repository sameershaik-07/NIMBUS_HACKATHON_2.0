import { beforeEach, describe, expect, it, vi } from "vitest";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";

const store = vi.hoisted(() => ({
  getGame: vi.fn(),
  listPlayers: vi.fn(),
}));
const events = vi.hoisted(() => ({
  publishAdmin: vi.fn(),
  publishPlay: vi.fn(),
}));
const ddb = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("./store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./store.js")>();
  return { ...actual, getGame: store.getGame, listPlayers: store.listPlayers };
});
vi.mock("./events.js", () => events);
vi.mock("./dynamo.js", () => ({
  ddb,
  TABLE_NAME: "TestTable",
  pk: (gameId: string) => `GAME#${gameId}`,
  SK_META: "META",
}));

import { finishGame } from "./finishGame.js";

const GAME = {
  gameId: "ABC234",
  gameType: "LIVE_QUIZ" as const,
  status: "ACTIVE" as const,
  adminSub: "admin-1",
  questionIds: ["q1"],
  questionCount: 1,
  timeLimitSec: 60,
  pointsPerQuestion: 10,
  currentQuestionIndex: 0,
  answeredThisQuestion: 2,
  teamACount: 0,
  teamBCount: 0,
  teamAScore: 0,
  teamBScore: 0,
  teamATimeMs: 0,
  teamBTimeMs: 0,
  playerCount: 2,
  playersFinished: 0,
  seq: 7,
  createdAt: 1,
  ttl: 9_999_999_999,
};

describe("finishGame fullscreen exclusion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.getGame.mockResolvedValue({ ...GAME });
    events.publishAdmin.mockResolvedValue(undefined);
    events.publishPlay.mockResolvedValue(undefined);
    ddb.send.mockImplementation(async (command: unknown) => {
      if (command instanceof UpdateCommand) {
        return { Attributes: { ...GAME, status: "FINISHED", seq: 8 } };
      }
      throw new Error("unexpected command");
    });
  });

  it("crowns the top eligible player and strips excluded rows from GAME_OVER", async () => {
    store.listPlayers.mockResolvedValue([
      { playerId: "p-1", name: "Ada", team: "SOLO", score: 900, totalTimeMs: 1000, answeredCount: 1, fullscreenWarnings: 3 },
      { playerId: "p-2", name: "Neha", team: "SOLO", score: 500, totalTimeMs: 2000, answeredCount: 1, fullscreenWarnings: 1 },
    ]);

    await finishGame("ABC234");

    expect(events.publishAdmin).toHaveBeenCalledWith(
      "ABC234",
      8,
      expect.objectContaining({
        type: "GAME_OVER",
        winnerText: "Neha Wins! (500 pts)",
        leaderboard: [expect.objectContaining({ playerId: "p-2", rank: 1 })],
      }),
    );
    const adminCall = events.publishAdmin.mock.calls[0]?.[2] as { leaderboard: { playerId: string }[] };
    expect(adminCall.leaderboard).toHaveLength(1);
    expect(events.publishPlay).toHaveBeenCalledWith("ABC234", 8, {
      type: "GAME_OVER",
      winnerText: "Neha Wins! (500 pts)",
    });
  });

  it("publishes Game over with an empty board when all players are excluded", async () => {
    store.listPlayers.mockResolvedValue([
      { playerId: "p-1", name: "Ada", team: "SOLO", score: 900, totalTimeMs: 1000, answeredCount: 1, fullscreenWarnings: 3 },
    ]);

    await finishGame("ABC234");

    expect(events.publishAdmin).toHaveBeenCalledWith(
      "ABC234",
      8,
      expect.objectContaining({ winnerText: "Game over", leaderboard: [] }),
    );
  });
});
