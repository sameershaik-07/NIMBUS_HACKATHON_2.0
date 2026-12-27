import { beforeEach, describe, expect, it, vi } from "vitest";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";

const store = vi.hoisted(() => ({
  authPlayer: vi.fn(),
  getGame: vi.fn(),
  getPlayer: vi.fn(),
}));
const ddb = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("../lib/store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/store.js")>();
  return {
    ...actual,
    authPlayer: store.authPlayer,
    getGame: store.getGame,
    getPlayer: store.getPlayer,
  };
});
vi.mock("../lib/dynamo.js", () => ({
  ddb,
  TABLE_NAME: "TestTable",
  pk: (gameId: string) => `GAME#${gameId}`,
  SK_META: "META",
  skPlayer: (playerId: string) => `P#${playerId}`,
}));

import { handler } from "./fullscreenWarning.js";

const GAME = {
  gameId: "ABC234",
  gameType: "LIVE_QUIZ" as const,
  status: "ACTIVE" as const,
  adminSub: "admin-1",
  questionIds: ["q1"],
  questionCount: 1,
  timeLimitSec: 60,
  pointsPerQuestion: 10,
  unsupportedBrowserPolicy: "ALLOW" as const,
  currentQuestionIndex: 0,
  answeredThisQuestion: 0,
  teamACount: 0,
  teamBCount: 0,
  teamAScore: 0,
  teamBScore: 0,
  teamATimeMs: 0,
  teamBTimeMs: 0,
  playerCount: 1,
  playersFinished: 0,
  seq: 5,
  createdAt: 1,
  ttl: 9_999_999_999,
};

const player = {
  playerId: "p-1",
  name: "Ada",
  team: "SOLO" as const,
  score: 500,
  totalTimeMs: 1000,
  order: ["q1"],
  answeredCount: 1,
  finished: false,
  lastStepAt: 0,
  tokenHash: "hash",
  deviceId: "device-0001",
  fullscreenWarnings: 0,
  fullscreenEventId: undefined as string | undefined,
};

function event(args: { body?: unknown; gameId?: string; auth?: string | undefined; deviceId?: string } = {}) {
  const headers: Record<string, string> = {};
  if (args.auth !== undefined) headers.authorization = args.auth;
  else if (args.auth !== null) headers.authorization = "Bearer player-token";
  if (args.deviceId) headers["x-device-id"] = args.deviceId;
  return {
    pathParameters: { id: args.gameId ?? "ABC234" },
    headers,
    body: JSON.stringify(args.body ?? { eventId: "event-0001" }),
  } as unknown as Parameters<typeof handler>[0];
}

async function run(evt: ReturnType<typeof event>) {
  return handler(evt, {} as never, (() => undefined) as never);
}

function bodyOf(response: Awaited<ReturnType<typeof handler>>): Record<string, unknown> {
  return JSON.parse((response as { body: string }).body) as Record<string, unknown>;
}

function statusOf(response: Awaited<ReturnType<typeof handler>>): number {
  return (response as { statusCode: number }).statusCode;
}

describe("POST /games/{id}/fullscreen-warning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.authPlayer.mockImplementation(async () => ({ ...player }));
    store.getGame.mockImplementation(async () => ({ ...GAME }));
    store.getPlayer.mockImplementation(async () => ({ ...player }));
    ddb.send.mockImplementation(async (command: unknown) => {
      if (command instanceof TransactWriteCommand) {
        const update = command.input.TransactItems?.[0]?.Update;
        const eventId = (update?.ExpressionAttributeValues as Record<string, unknown> | undefined)?.[":eventId"];
        player.fullscreenWarnings = (player.fullscreenWarnings ?? 0) + 1;
        player.fullscreenEventId = typeof eventId === "string" ? eventId : undefined;
        return {};
      }
      return {};
    });
    player.fullscreenWarnings = 0;
    player.fullscreenEventId = undefined;
  });

  it("records warnings 1, 2 and 3, then excludes the player", async () => {
    const first = await run(event({ body: { eventId: "event-0001" } }));
    expect(statusOf(first)).toBe(200);
    expect(bodyOf(first)).toEqual({ warnings: 1, remainingWarnings: 2, excludedFromResults: false });

    store.authPlayer.mockImplementation(async () => ({ ...player }));
    const second = await run(event({ body: { eventId: "event-0002" } }));
    expect(bodyOf(second)).toEqual({ warnings: 2, remainingWarnings: 1, excludedFromResults: false });

    store.authPlayer.mockImplementation(async () => ({ ...player }));
    const third = await run(event({ body: { eventId: "event-0003" } }));
    expect(bodyOf(third)).toEqual({ warnings: 3, remainingWarnings: 0, excludedFromResults: true });

    const txCalls = ddb.send.mock.calls.filter(([cmd]) => cmd instanceof TransactWriteCommand);
    expect(txCalls).toHaveLength(3);

    // Already at the limit: no further transaction is attempted.
    store.authPlayer.mockImplementation(async () => ({ ...player }));
    ddb.send.mockClear();
    const fourth = await run(event({ body: { eventId: "event-0004" } }));
    expect(bodyOf(fourth)).toEqual({ warnings: 3, remainingWarnings: 0, excludedFromResults: true });
    expect(ddb.send).not.toHaveBeenCalled();
  });

  it("is idempotent for a retried eventId", async () => {
    await run(event({ body: { eventId: "event-same" } }));
    expect(player.fullscreenWarnings).toBe(1);
    store.authPlayer.mockImplementation(async () => ({ ...player }));
    ddb.send.mockClear();
    const retry = await run(event({ body: { eventId: "event-same" } }));
    expect(bodyOf(retry)).toEqual({ warnings: 1, remainingWarnings: 2, excludedFromResults: false });
    expect(ddb.send).not.toHaveBeenCalled();
  });

  it("guards the write with a limit/event condition and a META FINISHED ConditionCheck", async () => {
    await run(event());
    const command = ddb.send.mock.calls
      .map(([cmd]) => cmd)
      .find((cmd) => cmd instanceof TransactWriteCommand) as TransactWriteCommand | undefined;
    expect(command).toBeDefined();
    const items = command?.input.TransactItems ?? [];
    const update = items[0]?.Update;
    const check = items[1]?.ConditionCheck;
    expect(update?.ConditionExpression).toContain("fullscreenWarnings < :limit");
    expect(update?.ConditionExpression).toContain("fullscreenEventId <> :eventId");
    expect(update?.UpdateExpression).toContain("if_not_exists(fullscreenWarnings, :zero) + :one");
    expect(check?.ConditionExpression).toContain("#st <> :fin");
    expect(check?.Key).toEqual({ PK: "GAME#ABC234", SK: "META" });
  });

  it("does not increment once the room is FINISHED", async () => {
    store.getGame.mockResolvedValue({ ...GAME, status: "FINISHED" });
    ddb.send.mockClear();
    const response = await run(event());
    expect(statusOf(response)).toBe(200);
    expect(bodyOf(response)).toEqual({ warnings: 0, remainingWarnings: 3, excludedFromResults: false });
    expect(ddb.send).not.toHaveBeenCalled();
  });

  it("returns stored truth when the transaction condition loses (e.g. finish race)", async () => {
    player.fullscreenWarnings = 2;
    store.authPlayer.mockResolvedValue({ ...player });
    store.getPlayer.mockResolvedValue({ ...player, fullscreenWarnings: 2 });
    ddb.send.mockRejectedValueOnce(
      Object.assign(new Error("Transaction cancelled"), {
        name: "TransactionCanceledException",
        CancellationReasons: [{ Code: "None" }, { Code: "ConditionalCheckFailed" }],
      }),
    );
    const response = await run(event());
    expect(statusOf(response)).toBe(200);
    expect(bodyOf(response)).toEqual({ warnings: 2, remainingWarnings: 1, excludedFromResults: false });
  });

  it("retries a transaction conflict and then records the warning", async () => {
    ddb.send
      .mockRejectedValueOnce(
        Object.assign(new Error("Transaction cancelled"), {
          name: "TransactionCanceledException",
          CancellationReasons: [{ Code: "TransactionConflict" }],
        }),
      )
      .mockImplementationOnce(async () => {
        player.fullscreenWarnings = 1;
        return {};
      });
    const response = await run(event());
    expect(statusOf(response)).toBe(200);
    expect(bodyOf(response).warnings).toBe(1);
    expect(ddb.send).toHaveBeenCalledTimes(2);
  });

  it("returns 5xx instead of a false success when conflicts exhaust internal retries", async () => {
    player.fullscreenWarnings = 0;
    store.authPlayer.mockResolvedValue({ ...player });
    ddb.send.mockRejectedValue(
      Object.assign(new Error("Transaction cancelled"), {
        name: "TransactionCanceledException",
        CancellationReasons: [{ Code: "TransactionConflict" }],
      }),
    );
    const response = await run(event());
    expect(statusOf(response)).toBe(500);
    expect(ddb.send).toHaveBeenCalledTimes(4);
  });

  it("rejects Tug of War rooms and malformed bodies", async () => {
    store.getGame.mockResolvedValue({ ...GAME, gameType: "TUG_OF_WAR" });
    const tug = await run(event());
    expect(statusOf(tug)).toBe(400);
    expect(bodyOf(tug).error).toContain("Live Quiz only");

    store.getGame.mockResolvedValue({ ...GAME });
    const malformed = await run(event({ body: { eventId: "short" } }));
    expect(statusOf(malformed)).toBe(400);
  });

  it("requires a valid player token and forwards the device id", async () => {
    store.authPlayer.mockResolvedValue(null);
    const unauthorized = await run(event());
    expect(statusOf(unauthorized)).toBe(401);

    store.authPlayer.mockImplementation(async () => ({ ...player }));
    await run(event({ deviceId: "device-0001" }));
    expect(store.authPlayer).toHaveBeenCalledWith("ABC234", "Bearer player-token", "device-0001");
  });
});
