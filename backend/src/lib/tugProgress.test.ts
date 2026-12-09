import { describe, expect, it } from "vitest";
import { tugElapsedMs, tugPlayerFinished } from "./tugProgress.js";

describe("tugElapsedMs", () => {
  it("measures the first answer from the start of the game, not from join", () => {
    expect(
      tugElapsedMs({
        now: 10_000,
        startedAt: 5_000,
        createdAt: 1_000,
        lastStepAt: 1_000,
        answeredCount: 0,
      }),
    ).toBe(5_000);
  });

  it("measures later answers from the previous answer", () => {
    expect(
      tugElapsedMs({
        now: 10_000,
        startedAt: 5_000,
        createdAt: 1_000,
        lastStepAt: 9_000,
        answeredCount: 3,
      }),
    ).toBe(1_000);
  });

  it("falls back to createdAt for rooms started before startedAt was stored", () => {
    expect(
      tugElapsedMs({
        now: 10_000,
        startedAt: undefined,
        createdAt: 1_000,
        lastStepAt: 1_000,
        answeredCount: 0,
      }),
    ).toBe(9_000);
  });

  it("never returns a negative duration when clocks move backwards", () => {
    expect(
      tugElapsedMs({
        now: 8_000,
        startedAt: 9_000,
        createdAt: 1_000,
        lastStepAt: 9_000,
        answeredCount: 0,
      }),
    ).toBe(0);
  });
});

describe("tugPlayerFinished", () => {
  it("is finished only once every question has an accepted answer", () => {
    expect(tugPlayerFinished(9, 10)).toBe(false);
    expect(tugPlayerFinished(10, 10)).toBe(true);
    expect(tugPlayerFinished(11, 10)).toBe(true);
    expect(tugPlayerFinished(0, 0)).toBe(false);
  });
});
