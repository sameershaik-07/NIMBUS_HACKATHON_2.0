import { afterEach, describe, expect, it, vi } from "vitest";

describe("event publish logging", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("never logs a locked answer key when publishing is skipped", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("EVENT_HTTP_DOMAIN", "");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { publishPlay } = await import("./events.js");

    await publishPlay("ROOM22", 3, {
      type: "QUESTION_LOCKED",
      qId: "q1",
      index: 0,
      correctOption: "C",
    });

    const text = log.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
    expect(text).toContain("QUESTION_LOCKED");
    expect(text).not.toContain("correctOption");
    expect(text).not.toContain('"C"');
  });

  it("bounds the publish request with an AbortSignal", async () => {
    vi.stubEnv("EVENT_HTTP_DOMAIN", "example.appsync-api.ap-south-1.amazonaws.com");
    vi.resetModules();
    vi.doMock("@aws-sdk/credential-provider-node", () => ({
      defaultProvider: () => async () => ({ accessKeyId: "test", secretAccessKey: "test" }),
    }));
    const fetchSpy = vi.fn(async () => ({ ok: true, text: async () => "" }));
    vi.stubGlobal("fetch", fetchSpy);
    const { publishPlay } = await import("./events.js");

    await publishPlay("ROOM22", 3, { type: "GAME_STARTED", gameType: "LIVE_QUIZ", questionCount: 1 });

    expect(fetchSpy).toHaveBeenCalledOnce();
    const args = fetchSpy.mock.calls[0] as unknown[];
    const init = args[1] as { signal?: unknown };
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});
