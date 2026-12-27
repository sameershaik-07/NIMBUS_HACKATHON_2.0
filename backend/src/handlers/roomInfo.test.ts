import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  getGame: vi.fn(),
}));

vi.mock("../lib/store.js", () => ({
  getGame: store.getGame,
}));

import { handler } from "./roomInfo.js";

function event(id = "ABC234") {
  return { pathParameters: { id } } as unknown as Parameters<typeof handler>[0];
}

async function run(evt: ReturnType<typeof event>) {
  return handler(evt, {} as never, (() => undefined) as never);
}

function bodyOf(response: Awaited<ReturnType<typeof handler>>): Record<string, unknown> {
  return JSON.parse((response as { body: string }).body) as Record<string, unknown>;
}

const GAME = {
  gameId: "ABC234",
  gameType: "TUG_OF_WAR" as const,
  status: "LOBBY" as const,
  adminSub: "secret-admin-sub",
  questionIds: ["q1", "q2"],
  questionCount: 2,
  pointsPerQuestion: 10,
  currentQuestionIndex: -1,
  answeredThisQuestion: 0,
  teamACount: 3,
  teamBCount: 2,
  teamAScore: 0,
  teamBScore: 0,
  teamATimeMs: 0,
  teamBTimeMs: 0,
  playerCount: 5,
  playersFinished: 0,
  seq: 12,
  createdAt: 1,
  ttl: 9_999_999_999,
};

describe("public room info", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.getGame.mockResolvedValue(GAME);
  });

  it("returns only the pre-join card and never leaks admin/question data", async () => {
    const body = bodyOf(await run(event()));
    expect(body).toEqual({
      gameId: "ABC234",
      gameType: "TUG_OF_WAR",
      status: "LOBBY",
      questionCount: 2,
      playerCount: 5,
      teamACount: 3,
      teamBCount: 2,
      teamCap: 5,
      joinable: true,
      unsupportedBrowserPolicy: "ALLOW",
    });
    expect(JSON.stringify(body)).not.toContain("secret-admin-sub");
    expect(JSON.stringify(body)).not.toContain("questionIds");
    expect(JSON.stringify(body)).not.toContain("correctOption");
  });

  it("rejects malformed room codes without touching DynamoDB", async () => {
    const response = await run(event("bad"));
    expect((response as { statusCode: number }).statusCode).toBe(400);
    expect(store.getGame).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown or expired room", async () => {
    store.getGame.mockResolvedValue(null);
    const response = await run(event());
    expect((response as { statusCode: number }).statusCode).toBe(404);
  });
});
