import { beforeEach, describe, expect, it, vi } from "vitest";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";

const store = vi.hoisted(() => ({
  getGame: vi.fn(),
  listPlayers: vi.fn(),
}));
const events = vi.hoisted(() => ({
  publishAdmin: vi.fn(),
  publishPlay: vi.fn(),
}));
const ddb = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("../lib/store.js", () => ({ getGame: store.getGame, listPlayers: store.listPlayers }));
vi.mock("../lib/events.js", () => ({ publishAdmin: events.publishAdmin, publishPlay: events.publishPlay }));
vi.mock("../lib/dynamo.js", () => ({
  ddb,
  TABLE_NAME: "TestTable",
  pk: (gameId: string) => `GAME#${gameId}`,
  SK_META: "META",
  skQuestion: (qId: string) => `Q#${qId}`,
}));

import { handler } from "./lock.js";

const game = {
  gameId: "ABC234",
  gameType: "LIVE_QUIZ" as const,
  status: "ACTIVE" as const,
  adminSub: "admin-1",
  questionIds: ["q1"],
  questionCount: 1,
  timeLimitSec: 60,
  pointsPerQuestion: 10,
  currentQuestionIndex: 0,
  questionStartedAt: 1,
  questionDeadlineAt: 9_999_999_999_999,
  answeredThisQuestion: 4,
  teamACount: 0,
  teamBCount: 0,
  teamAScore: 0,
  teamBScore: 0,
  teamATimeMs: 0,
  teamBTimeMs: 0,
  playerCount: 10,
  playersFinished: 0,
  seq: 5,
  createdAt: 1,
  ttl: 9_999_999_999,
};

function ownerEvent() {
  return {
    pathParameters: { id: "ABC234" },
    body: JSON.stringify({ index: 0 }),
    headers: { authorization: "Bearer admin-token" },
    requestContext: {
      timeEpoch: 2_000,
      authorizer: { jwt: { claims: { sub: "admin-1" } } },
    },
  } as unknown as Parameters<typeof handler>[0];
}

async function run(event: ReturnType<typeof ownerEvent>) {
  return handler(event, {} as never, (() => undefined) as never);
}

function bodyOf(response: Awaited<ReturnType<typeof handler>>): Record<string, unknown> {
  return JSON.parse((response as { body: string }).body) as Record<string, unknown>;
}

function sentUpdate(): boolean {
  return ddb.send.mock.calls.some(([command]) => command instanceof UpdateCommand);
}

describe("lock question read ordering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.getGame.mockResolvedValue({ ...game });
    store.listPlayers.mockResolvedValue([]);
    events.publishAdmin.mockResolvedValue(undefined);
    events.publishPlay.mockResolvedValue(undefined);
  });

  it("does not lock the room when the answer key cannot be read", async () => {
    ddb.send.mockImplementation(async (command: unknown) => {
      if (command instanceof UpdateCommand) return { Attributes: { ...game, seq: 6 } };
      if (command instanceof GetCommand) throw new Error("throttled");
      throw new Error("unexpected command");
    });

    const response = await run(ownerEvent());

    expect((response as { statusCode: number }).statusCode).toBe(500);
    expect(sentUpdate()).toBe(false);
    expect(events.publishPlay).not.toHaveBeenCalled();
  });

  it("owner locks early and reveals the answer exactly once", async () => {
    ddb.send.mockImplementation(async (command: unknown) => {
      if (command instanceof GetCommand) return { Item: { correctOption: "B" } };
      if (command instanceof UpdateCommand) {
        return { Attributes: { ...game, status: "QUESTION_RESULTS", seq: 6 } };
      }
      throw new Error("unexpected command");
    });

    const response = await run(ownerEvent());
    const body = bodyOf(response);

    expect((response as { statusCode: number }).statusCode).toBe(200);
    expect(body.locked).toBe(true);
    expect(events.publishPlay).toHaveBeenCalledWith(
      "ABC234",
      6,
      expect.objectContaining({ type: "QUESTION_LOCKED", qId: "q1", correctOption: "B" }),
    );
  });

  it("owner retries a committed lock at a fresh seq so snapshot holders see the reveal", async () => {
    store.getGame.mockResolvedValue({ ...game, status: "QUESTION_RESULTS", seq: 6 });
    ddb.send.mockImplementation(async (command: unknown) => {
      if (command instanceof GetCommand) return { Item: { correctOption: "B" } };
      if (command instanceof UpdateCommand) {
        return { Attributes: { ...game, status: "QUESTION_RESULTS", seq: 7 } };
      }
      throw new Error("unexpected command");
    });

    const response = await run(ownerEvent());
    const body = bodyOf(response);

    // Same-seq replay would be dropped by a client already holding snapshot 6.
    expect(body).toMatchObject({ locked: false, already: true, seq: 7 });
    expect(events.publishPlay).toHaveBeenCalledWith(
      "ABC234",
      7,
      expect.objectContaining({ type: "QUESTION_LOCKED", qId: "q1", correctOption: "B" }),
    );
    expect(events.publishAdmin).toHaveBeenCalledWith(
      "ABC234",
      7,
      expect.objectContaining({ type: "LEADERBOARD_UPDATE", qId: "q1", index: 0 }),
    );
  });

  it("drops players with three fullscreen warnings from the live leaderboard", async () => {
    store.listPlayers.mockResolvedValue([
      { playerId: "p1", name: "Ada", score: 1000, totalTimeMs: 1000, answeredCount: 1, fullscreenWarnings: 3 },
      { playerId: "p2", name: "Neha", score: 500, totalTimeMs: 2000, answeredCount: 1, fullscreenWarnings: 1 },
    ]);
    ddb.send.mockImplementation(async (command: unknown) => {
      if (command instanceof GetCommand) return { Item: { correctOption: "B" } };
      if (command instanceof UpdateCommand) {
        return { Attributes: { ...game, status: "QUESTION_RESULTS", seq: 6 } };
      }
      throw new Error("unexpected command");
    });

    const response = await run(ownerEvent());
    const body = bodyOf(response);
    const leaderboard = body.leaderboard as { playerId: string; rank: number }[];
    expect(leaderboard.map((entry) => entry.playerId)).toEqual(["p2"]);
    expect(leaderboard.map((entry) => entry.rank)).toEqual([1]);
    expect(events.publishAdmin).toHaveBeenCalledWith(
      "ABC234",
      6,
      expect.objectContaining({
        type: "LEADERBOARD_UPDATE",
        leaderboard: [expect.objectContaining({ playerId: "p2", rank: 1 })],
      }),
    );
    const projection = store.listPlayers.mock.calls[0]?.[1] as string | undefined;
    expect(projection).toContain("fullscreenWarnings");
  });

  it("does not expose the full leaderboard to a public lock caller", async () => {
    store.getGame.mockResolvedValue({ ...game, questionDeadlineAt: 1_000 });
    store.listPlayers.mockResolvedValue([
      { playerId: "p1", name: "Ada", score: 1000, totalTimeMs: 1000, answeredCount: 1 },
    ]);
    ddb.send.mockImplementation(async (command: unknown) => {
      if (command instanceof GetCommand) return { Item: { correctOption: "B" } };
      if (command instanceof UpdateCommand) {
        return { Attributes: { ...game, status: "QUESTION_RESULTS", seq: 6 } };
      }
      throw new Error("unexpected command");
    });
    const publicEvent = ownerEvent();
    delete (publicEvent.requestContext as { authorizer?: unknown }).authorizer;

    const response = await run(publicEvent);
    const body = bodyOf(response);

    expect((response as { statusCode: number }).statusCode).toBe(200);
    expect(body.locked).toBe(true);
    expect(body.leaderboard).toBeUndefined();
  });

  it("does not republish when a public retry finds the lock committed", async () => {
    store.getGame.mockResolvedValue({ ...game, status: "QUESTION_RESULTS", seq: 6 });
    const publicEvent = ownerEvent();
    delete (publicEvent.requestContext as { authorizer?: unknown }).authorizer;

    const response = await run(publicEvent);
    const body = bodyOf(response);

    expect(body).toMatchObject({ locked: false, already: true });
    expect(sentUpdate()).toBe(false);
    expect(events.publishPlay).not.toHaveBeenCalled();
  });
});
