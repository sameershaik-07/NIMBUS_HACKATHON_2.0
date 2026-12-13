import { beforeEach, describe, expect, it, vi } from "vitest";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";

const store = vi.hoisted(() => ({
  authPlayer: vi.fn(),
  getGame: vi.fn(),
  getPlayer: vi.fn(),
}));
const events = vi.hoisted(() => ({ publishAdmin: vi.fn(), publishPlay: vi.fn() }));
const early = vi.hoisted(() => ({ requestEarlyLock: vi.fn() }));
const finisher = vi.hoisted(() => ({ finishGame: vi.fn() }));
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
vi.mock("../lib/events.js", () => events);
vi.mock("../lib/earlyLock.js", () => early);
vi.mock("../lib/finishGame.js", () => finisher);
vi.mock("../lib/dynamo.js", () => ({
  ddb,
  TABLE_NAME: "TestTable",
  pk: (gameId: string) => `GAME#${gameId}`,
  SK_META: "META",
  skPlayer: (playerId: string) => `P#${playerId}`,
  skQuestion: (qId: string) => `Q#${qId}`,
  skAnswer: (playerId: string, qId: string) => `A#${playerId}#${qId}`,
  ttl24h: () => 9_999_999_999,
}));

import { handler } from "./submit.js";

const questionIds = Array.from({ length: 10 }, (_, i) => `q${i}`);

function game(playersFinished = 0) {
  return {
    gameId: "ABC234",
    gameType: "TUG_OF_WAR" as const,
    status: "ACTIVE" as const,
    adminSub: "admin-1",
    questionIds,
    questionCount: questionIds.length,
    pointsPerQuestion: 10,
    currentQuestionIndex: 0,
    startedAt: 1_000,
    answeredThisQuestion: 0,
    teamACount: 1,
    teamBCount: 1,
    teamAScore: 90,
    teamBScore: 0,
    teamATimeMs: 1_000,
    teamBTimeMs: 0,
    playerCount: 2,
    playersFinished,
    seq: 10,
    createdAt: 500,
    ttl: 9_999_999_999,
  };
}

function player(answeredCount = 9) {
  return {
    playerId: "p-1",
    name: "Ada",
    team: "A" as const,
    score: 90,
    totalTimeMs: 1_000,
    order: questionIds,
    answeredCount,
    finished: false,
    lastStepAt: 2_000,
    tokenHash: "hash",
  };
}

function submitEvent() {
  return {
    pathParameters: { id: "ABC234" },
    body: JSON.stringify({ qId: "q9", option: "A" }),
    headers: { authorization: "Bearer player-token" },
    requestContext: { timeEpoch: 3_000 },
  } as unknown as Parameters<typeof handler>[0];
}

function isScoringTransaction(command: unknown): command is TransactWriteCommand {
  return (
    command instanceof TransactWriteCommand &&
    command.input.TransactItems?.some((item) => item.Put != null) === true
  );
}

function isRepairTransaction(command: unknown): command is TransactWriteCommand {
  return (
    command instanceof TransactWriteCommand &&
    command.input.TransactItems?.length === 2 &&
    command.input.TransactItems.every((item) => item.Update != null)
  );
}

/**
 * DynamoDB rejects unused ExpressionAttributeValues/Names with
 * ValidationException (a live 500). Assert every placeholder the code binds is
 * actually referenced by its Update/Condition expression.
 */
function assertPlaceholdersUsed(command: unknown): void {
  const tx = command as TransactWriteCommand;
  for (const item of tx.input.TransactItems ?? []) {
    const update = item.Update;
    if (!update) continue;
    const scope = `${update.UpdateExpression ?? ""} ${update.ConditionExpression ?? ""}`;
    const tokens = new Set((scope.match(/[:#][A-Za-z0-9_]+/g) ?? []) as string[]);
    for (const key of Object.keys((update.ExpressionAttributeValues ?? {}) as Record<string, unknown>)) {
      expect(tokens.has(key), `${update.UpdateExpression} leaves ${key} unused`).toBe(true);
    }
    for (const key of Object.keys((update.ExpressionAttributeNames ?? {}) as Record<string, unknown>)) {
      expect(tokens.has(key), `${update.UpdateExpression} leaves ${key} unused`).toBe(true);
    }
  }
}

function allTransactions(): TransactWriteCommand[] {
  return ddb.send.mock.calls
    .map(([cmd]) => cmd)
    .filter((cmd): cmd is TransactWriteCommand => cmd instanceof TransactWriteCommand);
}

describe("tug finishing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.authPlayer.mockResolvedValue(player(9));
    store.getGame.mockResolvedValue(game(0));
    store.getPlayer.mockResolvedValue(player(10));
    events.publishAdmin.mockResolvedValue(undefined);
    events.publishPlay.mockResolvedValue(undefined);
    early.requestEarlyLock.mockResolvedValue(undefined);
    finisher.finishGame.mockResolvedValue(undefined);
    ddb.send.mockImplementation(async (command: unknown) => {
      const name = (command as { constructor?: { name?: string } })?.constructor?.name;
      if (name === "UpdateCommand") return {};
      if (command instanceof GetCommand) {
        const sk = (command.input.Key as { SK: string }).SK;
        if (sk.startsWith("A#")) return {};
        return { Item: { correctOption: "A" } };
      }
      if (isScoringTransaction(command) || isRepairTransaction(command)) return {};
      throw new Error("unexpected command");
    });
  });

  it("does not latch finishing from the stale pre-read count in the scoring transaction", async () => {
    const response = await handler(submitEvent(), {} as never, (() => undefined) as never);
    expect((response as { statusCode: number }).statusCode).toBe(200);

    const scoring = ddb.send.mock.calls
      .map(([command]) => command)
      .find(isScoringTransaction);
    expect(scoring).toBeDefined();
    if (!scoring) throw new Error("missing scoring transaction");

    const playerUpdate = scoring.input.TransactItems?.find((item) => item.Update?.Key?.SK === "P#p-1");
    const metaUpdate = scoring.input.TransactItems?.find((item) => item.Update?.Key?.SK === "META");
    expect(playerUpdate?.Update?.UpdateExpression ?? "").not.toContain("finished");
    expect(metaUpdate?.Update?.UpdateExpression ?? "").not.toContain("playersFinished");

    const repair = ddb.send.mock.calls
      .map(([command]) => command)
      .find(isRepairTransaction);
    expect(repair).toBeDefined();
    if (!repair) throw new Error("missing repair transaction");
    expect(repair.input.TransactItems?.[0]?.Update?.UpdateExpression).toContain("finished = :true");
    expect(finisher.finishGame).not.toHaveBeenCalled();
  });

  it("publishes with the atomically allocated seq, not a read-after-write value", async () => {
    ddb.send.mockImplementation(async (command: unknown) => {
      const name = (command as { constructor?: { name?: string } })?.constructor?.name;
      if (name === "UpdateCommand") return { Attributes: { seq: 11 } };
      if (command instanceof GetCommand) {
        const sk = (command.input.Key as { SK: string }).SK;
        if (sk.startsWith("A#")) return {};
        return { Item: { correctOption: "A" } };
      }
      if (isScoringTransaction(command) || isRepairTransaction(command)) return {};
      throw new Error("unexpected command");
    });

    const response = await handler(submitEvent(), {} as never, (() => undefined) as never);
    expect((response as { statusCode: number }).statusCode).toBe(200);
    // Sole allocation: neither the scoring transaction nor the finish repair
    // may bump #seq — allocateSeq owns the broadcast sequence.
    const txs = allTransactions();
    expect(txs.length).toBeGreaterThan(0);
    for (const tx of txs) {
      for (const item of tx.input.TransactItems ?? []) {
        expect(item.Update?.UpdateExpression ?? "").not.toContain("#seq");
      }
      // Every bound placeholder must be referenced (DynamoDB 400s otherwise).
      assertPlaceholdersUsed(tx);
    }
    expect(events.publishAdmin).toHaveBeenCalledWith(
      "ABC234", 11, expect.objectContaining({ type: "ROPE_UPDATE" }),
    );
    expect(events.publishPlay).toHaveBeenCalledWith(
      "ABC234", 11, expect.objectContaining({ type: "ROPE_UPDATE" }),
    );
    // The response carries the published seq, not a stale read-after-write value.
    expect((JSON.parse((response as { body: string }).body) as { seq: number }).seq).toBe(11);
  });

  it("accepts a wrong tug answer without a validation failure", async () => {
    ddb.send.mockImplementation(async (command: unknown) => {
      const name = (command as { constructor?: { name?: string } })?.constructor?.name;
      if (name === "UpdateCommand") return { Attributes: { seq: 11 } };
      if (command instanceof GetCommand) {
        const sk = (command.input.Key as { SK: string }).SK;
        if (sk.startsWith("A#")) return {};
        return { Item: { correctOption: "A" } };
      }
      if (isScoringTransaction(command) || isRepairTransaction(command)) return {};
      throw new Error("unexpected command");
    });
    const evt = {
      ...submitEvent(),
      body: JSON.stringify({ qId: "q9", option: "B" }),
    } as unknown as Parameters<typeof handler>[0];
    const response = await handler(evt, {} as never, (() => undefined) as never);
    expect((response as { statusCode: number }).statusCode).toBe(200);
    const body = JSON.parse((response as { body: string }).body) as {
      accepted: boolean;
      correct: boolean;
      points: number;
    };
    expect(body.accepted).toBe(true);
    expect(body.correct).toBe(false);
    expect(body.points).toBe(0);
    for (const tx of allTransactions()) assertPlaceholdersUsed(tx);
  });

  it("forwards the device id to auth on submit", async () => {
    store.authPlayer.mockImplementation(async (_g: string, _a?: string, d?: string) =>
      d === "device-0001-x" ? player(9) : null,
    );
    const evt = {
      ...submitEvent(),
      headers: { authorization: "Bearer player-token", "x-device-id": "device-0001-x" },
    } as unknown as Parameters<typeof handler>[0];
    const response = await handler(evt, {} as never, (() => undefined) as never);
    expect((response as { statusCode: number }).statusCode).toBe(200);
    expect(store.authPlayer).toHaveBeenCalledWith("ABC234", "Bearer player-token", "device-0001-x");
  });

  it("rejects a copied token on a second device without leaking the score", async () => {
    store.authPlayer.mockResolvedValue(null);
    const evt = {
      ...submitEvent(),
      headers: { authorization: "Bearer player-token", "x-device-id": "device-9999-x" },
    } as unknown as Parameters<typeof handler>[0];
    const response = await handler(evt, {} as never, (() => undefined) as never);
    expect((response as { statusCode: number }).statusCode).toBe(401);
    expect(JSON.stringify(JSON.parse((response as { body: string }).body))).not.toContain("yourTotal");
  });

  it("omits the ip binding when the client IP is unavailable", async () => {
    store.authPlayer.mockResolvedValue(player(9));
    const evt = {
      ...submitEvent(),
      headers: { authorization: "Bearer player-token", "x-device-id": "device-0001-x" },
    } as unknown as Parameters<typeof handler>[0];
    await handler(evt, {} as never, (() => undefined) as never);
    // The last-seen refresh is fire-and-forget; let it settle before asserting.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const updates = ddb.send.mock.calls
      .map(([cmd]) => cmd)
      .filter(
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

describe("quiz submit placeholders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.authPlayer.mockResolvedValue({ playerId: "p-9", name: "Zed", score: 100, team: "SOLO" });
    store.getGame.mockResolvedValue({
      gameId: "ABC234",
      gameType: "LIVE_QUIZ",
      status: "ACTIVE",
      adminSub: "admin-1",
      questionIds: ["q9", "q10"],
      questionCount: 2,
      currentQuestionIndex: 0,
      questionStartedAt: 1_000,
      timeLimitSec: 60,
      answeredThisQuestion: 0,
      playerCount: 1,
      seq: 20,
      createdAt: 500,
      ttl: 9_999_999_999,
    });
    events.publishAdmin.mockResolvedValue(undefined);
    events.publishPlay.mockResolvedValue(undefined);
    early.requestEarlyLock.mockResolvedValue(undefined);
    finisher.finishGame.mockResolvedValue(undefined);
    ddb.send.mockImplementation(async (command: unknown) => {
      const name = (command as { constructor?: { name?: string } })?.constructor?.name;
      if (name === "UpdateCommand") return { Attributes: { seq: 21 } };
      if (command instanceof GetCommand) {
        const sk = (command.input.Key as { SK: string }).SK;
        if (sk.startsWith("A#")) return {};
        return { Item: { correctOption: "A" } };
      }
      if (command instanceof TransactWriteCommand) return {};
      throw new Error("unexpected command");
    });
  });

  it("scores with bound placeholders only and responds with the published seq", async () => {
    const response = await handler(submitEvent(), {} as never, (() => undefined) as never);
    expect((response as { statusCode: number }).statusCode).toBe(200);
    const txs = allTransactions();
    expect(txs.length).toBeGreaterThan(0);
    for (const tx of txs) {
      for (const item of tx.input.TransactItems ?? []) {
        expect(item.Update?.UpdateExpression ?? "").not.toContain("#seq");
      }
      assertPlaceholdersUsed(tx);
    }
    expect(events.publishAdmin).toHaveBeenCalledWith(
      "ABC234", 21, expect.objectContaining({ type: "ANSWER_PROGRESS" }),
    );
    expect((JSON.parse((response as { body: string }).body) as { seq: number }).seq).toBe(21);
  });
});
