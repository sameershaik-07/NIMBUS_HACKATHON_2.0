import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ getGame: vi.fn() }));
const lock = vi.hoisted(() => ({ handler: vi.fn() }));

vi.mock("../lib/store.js", () => ({ getGame: store.getGame }));
vi.mock("./lock.js", () => ({ handler: lock.handler }));

import { handler } from "./schedulerLock.js";

describe("schedulerLock retries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.getGame.mockResolvedValue({
      gameId: "ABC234",
      status: "ACTIVE",
      currentQuestionIndex: 0,
    });
  });

  it("throws on a lock handler 5xx so EventBridge Scheduler retries", async () => {
    lock.handler.mockResolvedValue({ statusCode: 500, body: JSON.stringify({ error: "Internal error" }) });

    await expect(
      handler({ gameId: "ABC234", index: 0 }, {} as never, (() => undefined) as never),
    ).rejects.toThrow(/500/);
  });

  it("throws when the deadline has not quite arrived so Scheduler retries", async () => {
    lock.handler.mockResolvedValue({ statusCode: 409, body: JSON.stringify({ error: "Question is still active" }) });

    await expect(
      handler({ gameId: "ABC234", index: 0 }, {} as never, (() => undefined) as never),
    ).rejects.toThrow(/still active/);
  });

  it("does not throw when the lock is already stale", async () => {
    lock.handler.mockResolvedValue({ statusCode: 200, body: JSON.stringify({ locked: false, already: true }) });

    await expect(
      handler({ gameId: "ABC234", index: 0 }, {} as never, (() => undefined) as never),
    ).resolves.toEqual({ locked: false });
  });

  it("replays a committed reveal when a retry finds the lock already applied", async () => {
    store.getGame.mockResolvedValue({
      gameId: "ABC234",
      status: "QUESTION_RESULTS",
      currentQuestionIndex: 0,
      adminSub: "admin-1",
    });
    lock.handler.mockResolvedValue({
      statusCode: 200,
      body: JSON.stringify({ locked: false, already: true, seq: 7 }),
    });

    await expect(
      handler({ gameId: "ABC234", index: 0 }, {} as never, (() => undefined) as never),
    ).resolves.toEqual({ locked: false });

    const event = lock.handler.mock.calls[0]?.[0] as {
      requestContext?: { authorizer?: { jwt?: { claims?: { sub?: string } } } };
    };
    expect(event.requestContext?.authorizer?.jwt?.claims?.sub).toBe("admin-1");
  });
});
