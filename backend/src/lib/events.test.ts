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
});
