import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  players: [] as { playerId: string; name: string; deviceId?: string }[],
  game: {
    gameId: "ABC234",
    gameType: "TUG_OF_WAR" as const,
    status: "LOBBY" as const,
    adminSub: "admin-1",
    questionIds: ["q1", "q2"],
    questionCount: 2,
    pointsPerQuestion: 10,
    currentQuestionIndex: -1,
    answeredThisQuestion: 0,
    teamACount: 0,
    teamBCount: 0,
    teamAScore: 0,
    teamBScore: 0,
    teamATimeMs: 0,
    teamBTimeMs: 0,
    playerCount: 0,
    playersFinished: 0,
    seq: 5,
    createdAt: 1,
    ttl: 9_999_999_999,
  },
}));

const ddb = vi.hoisted(() => ({ send: vi.fn() }));
const events = vi.hoisted(() => ({ publishAdmin: vi.fn(() => Promise.resolve()) }));

vi.mock("../lib/dynamo.js", () => ({
  ddb,
  TABLE_NAME: "TestTable",
  pk: (gameId: string) => `GAME#${gameId}`,
  SK_META: "META",
  skPlayer: (playerId: string) => `P#${playerId}`,
  skQuestion: (qId: string) => `Q#${qId}`,
  skAnswer: (p: string, q: string) => `A#${p}#${q}`,
  skName: (name: string) => `N#${name}`,
  ttl24h: () => 9_999_999_999,
}));

vi.mock("../lib/store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/store.js")>();
  return {
    ...actual,
    getGame: vi.fn(async () => ({ ...fake.game, playerCount: fake.players.length })),
    listPlayers: vi.fn(async () => fake.players.map((p) => ({ ...p }))),
  };
});

vi.mock("../lib/events.js", () => events);

import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { getGame, listPlayers } from "../lib/store.js";
import { handler } from "./join.js";

function joinEvent(args: {
  deviceId: string;
  nickname: string;
  team?: "A" | "B";
  ip?: string | null;
  supportsFullscreen?: boolean;
}) {
  const ip = args.ip === null ? undefined : (args.ip ?? "203.0.113.7");
  return {
    body: JSON.stringify({
      roomCode: "ABC234",
      nickname: args.nickname,
      team: args.team ?? "A",
      deviceId: args.deviceId,
      ...(typeof args.supportsFullscreen === "boolean"
        ? { supportsFullscreen: args.supportsFullscreen }
        : {}),
    }),
    headers: {},
    requestContext: {
      timeEpoch: 1_000,
      http: { sourceIp: ip },
      identity: { sourceIp: ip },
    },
  } as unknown as Parameters<typeof handler>[0];
}

async function run(evt: Parameters<typeof handler>[0]) {
  return handler(evt, {} as never, (() => undefined) as never);
}

function bodyOf(response: Awaited<ReturnType<typeof handler>>): Record<string, unknown> {
  return JSON.parse((response as { body: string }).body) as Record<string, unknown>;
}

function statusOf(response: Awaited<ReturnType<typeof handler>>): number {
  return (response as { statusCode: number }).statusCode;
}

describe("join single-session", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fake.players = [];
    vi.mocked(getGame).mockImplementation(async () => ({
      ...fake.game,
      playerCount: fake.players.length,
    }));
    vi.mocked(listPlayers).mockImplementation(async () => fake.players.map((p) => ({ ...p })));
    ddb.send.mockImplementation(async (cmd: { input?: unknown }) => {
      const input = (cmd?.input ?? {}) as { TransactItems?: unknown[]; Key?: unknown; UpdateExpression?: string };
      if (Array.isArray(input.TransactItems)) {
        const put = (input.TransactItems[0] as { Put?: { Item?: Record<string, unknown> } }).Put?.Item;
        if (put && typeof put.playerId === "string" && typeof put.name === "string") {
          fake.players.push({
            playerId: put.playerId,
            name: put.name,
            deviceId: put.deviceId as string | undefined,
          });
        }
        return {};
      }
      if (typeof input.UpdateExpression === "string" && input.Key) {
        return {};
      }
      return {};
    });
  });

  it("resumes the same playerId for the same device without growing counts", async () => {
    const firstRes = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    expect(statusOf(firstRes)).toBe(201);
    const first = bodyOf(firstRes);
    const second = bodyOf(await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi2" })));
    expect(second.playerId).toBe(first.playerId);
    expect(second.resumed).toBe(true);
    expect(fake.players).toHaveLength(1);
  });

  it("rejects the same nickname from another device with 409", async () => {
    const firstRes = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    expect(statusOf(firstRes)).toBe(201);
    const res = await run(joinEvent({ deviceId: "device-0002", nickname: " ravi " }));
    expect(statusOf(res)).toBe(409);
    expect(fake.players).toHaveLength(1);
  });

  it("falls through to a fresh join when the seat vanished mid-resume", async () => {
    const firstRes = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    expect(statusOf(firstRes)).toBe(201);
    ddb.send.mockRejectedValueOnce(
      Object.assign(new Error("The conditional request failed"), { name: "ConditionalCheckFailedException" }),
    );
    const second = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    expect(statusOf(second)).toBe(201);
    expect(bodyOf(second).resumed).toBeUndefined();
    expect(fake.players).toHaveLength(2);
  });

  it("fails loudly when the device lookup is denied instead of minting a duplicate seat", async () => {
    vi.mocked(listPlayers).mockRejectedValueOnce(new Error("AccessDeniedException"));
    const res = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    expect(statusOf(res)).toBe(500);
    expect(fake.players).toHaveLength(0);
  });

  it("omits lastIp on resume when the client IP is unavailable", async () => {
    await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    ddb.send.mockClear();
    await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi", ip: null }));
    const update = ddb.send.mock.calls
      .map(([cmd]) => (cmd as { input?: Record<string, unknown> }).input)
      .find((input) => typeof input?.UpdateExpression === "string");
    expect(update?.UpdateExpression).not.toContain("lastIp");
    expect(update?.ExpressionAttributeValues).toEqual({ ":h": expect.anything(), ":now": expect.anything(), ":ttl": expect.anything() });
  });

  it("reserves the nickname atomically inside the join transaction", async () => {
    const res = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    expect(statusOf(res)).toBe(201);
    const tx = ddb.send.mock.calls
      .map(([cmd]) => (cmd as { input?: { TransactItems?: unknown[] } }).input)
      .find((input) => Array.isArray(input?.TransactItems));
    const items = tx?.TransactItems as { Put?: { Item?: Record<string, unknown>; ConditionExpression?: string } }[] | undefined;
    const reservation = items?.find((item) => typeof item.Put?.Item?.SK === "string" && item.Put.Item.SK.startsWith("N#"));
    expect(reservation?.Put?.Item?.SK).toBe("N#ravi");
    expect(reservation?.Put?.ConditionExpression).toBe("attribute_not_exists(PK)");
  });

  it("returns 409 when a concurrent join wins the nickname reservation", async () => {
    ddb.send.mockImplementationOnce(async () => {
      throw Object.assign(new Error("Transaction cancelled"), {
        name: "TransactionCanceledException",
        CancellationReasons: [
          { Code: "None" },
          { Code: "None" },
          { Code: "ConditionalCheckFailed" },
        ],
      });
    });
    const res = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    expect(statusOf(res)).toBe(409);
    expect(bodyOf(res).error).toContain("name is taken");
  });

  it("allocates the broadcast seq exactly once, outside the join transaction", async () => {
    ddb.send.mockImplementation(async (cmd: { input?: unknown }) => {
      const input = (cmd?.input ?? {}) as { TransactItems?: unknown[]; Key?: unknown; UpdateExpression?: string };
      if (Array.isArray(input.TransactItems)) {
        fake.players.push({ playerId: "p-1", name: "Ravi", deviceId: "device-0001" });
        return {};
      }
      if (typeof input.UpdateExpression === "string" && input.Key) {
        // allocateSeq is the SOLE seq bump: the transaction must not bump #seq.
        expect(input.UpdateExpression).toBe("ADD #seq :one");
        return { Attributes: { seq: 6 } };
      }
      return {};
    });
    const res = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi" }));
    expect(statusOf(res)).toBe(201);
    const tx = ddb.send.mock.calls
      .map(
        ([cmd]) =>
          (cmd as { input?: { TransactItems?: { Update?: { UpdateExpression?: string } }[] } }).input,
      )
      .find((input) => Array.isArray(input?.TransactItems));
    expect(tx).toBeDefined();
    for (const item of tx?.TransactItems ?? []) {
      expect(item.Update?.UpdateExpression ?? "").not.toContain("#seq");
    }
    // Every bound placeholder must be referenced (DynamoDB 400s otherwise).
    for (const [cmd] of ddb.send.mock.calls) {
      if (!(cmd instanceof TransactWriteCommand)) continue;
      for (const item of cmd.input.TransactItems ?? []) {
        const update = item.Update;
        if (!update) continue;
        const scope = `${update.UpdateExpression ?? ""} ${update.ConditionExpression ?? ""}`;
        const tokens = new Set(scope.match(/[:#][A-Za-z0-9_]+/g) ?? []);
        for (const key of Object.keys((update.ExpressionAttributeValues ?? {}) as Record<string, unknown>)) {
          expect(tokens.has(key), `${update.UpdateExpression} leaves ${key} unused`).toBe(true);
        }
        for (const key of Object.keys((update.ExpressionAttributeNames ?? {}) as Record<string, unknown>)) {
          expect(tokens.has(key), `${update.UpdateExpression} leaves ${key} unused`).toBe(true);
        }
      }
    }
    expect(events.publishAdmin).toHaveBeenCalledWith(
      "ABC234", 6, expect.objectContaining({ type: "PLAYER_JOINED" }),
    );
    expect((bodyOf(res).snapshot as { seq: number }).seq).toBe(6);
  });

  it("admits 50 different nicknames from one shared NAT IP", async () => {
    for (let i = 0; i < 50; i++) {
      const res = await run(joinEvent({ deviceId: `device-${String(i).padStart(4,"0")}-x`, nickname: `P${i}`, ip: "203.0.113.7" }));
      expect(statusOf(res)).toBe(201);
    }
    expect(fake.players).toHaveLength(50);
  });

  it("blocks unsupported browsers from BLOCK Live Quiz rooms", async () => {
    vi.mocked(getGame).mockResolvedValueOnce({
      ...fake.game,
      gameType: "LIVE_QUIZ",
      timeLimitSec: 60,
      unsupportedBrowserPolicy: "BLOCK",
    } as never);
    const res = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi", supportsFullscreen: false }));
    expect(statusOf(res)).toBe(409);
    expect(bodyOf(res).error).toContain("fullscreen support");
    expect(fake.players).toHaveLength(0);
  });

  it("admits unsupported browsers to ALLOW Live Quiz rooms with fullscreen state in the snapshot", async () => {
    vi.mocked(getGame).mockResolvedValue({
      ...fake.game,
      gameType: "LIVE_QUIZ",
      timeLimitSec: 60,
      unsupportedBrowserPolicy: "ALLOW",
    } as never);
    const res = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi", supportsFullscreen: false }));
    expect(statusOf(res)).toBe(201);
    const snapshot = bodyOf(res).snapshot as Record<string, unknown>;
    expect(snapshot.fullscreenWarnings).toBe(0);
    expect(snapshot.excludedFromResults).toBe(false);
    expect(snapshot.unsupportedBrowserPolicy).toBe("ALLOW");

    const blockRes = await (async () => {
      vi.mocked(getGame).mockResolvedValue({
        ...fake.game,
        gameType: "LIVE_QUIZ",
        timeLimitSec: 60,
        unsupportedBrowserPolicy: "BLOCK",
      } as never);
      return run(joinEvent({ deviceId: "device-0002", nickname: "Neha", supportsFullscreen: true }));
    })();
    expect(statusOf(blockRes)).toBe(201);
    expect((bodyOf(blockRes).snapshot as Record<string, unknown>).unsupportedBrowserPolicy).toBe("BLOCK");
  });

  it("keeps Tug of War admission unaffected by the unsupported-browser policy", async () => {
    const res = await run(joinEvent({ deviceId: "device-0001", nickname: "Ravi", supportsFullscreen: false }));
    expect(statusOf(res)).toBe(201);
    expect((bodyOf(res).snapshot as Record<string, unknown>).unsupportedBrowserPolicy).toBe("ALLOW");
  });
});
