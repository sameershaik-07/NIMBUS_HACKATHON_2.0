import { describe, expect, it } from "vitest";
import {
  quizPointsForAnswer,
  ropeOffset,
  shuffled,
  rankPlayers,
  ROOM_CODE_ALPHABET,
} from "../../../shared/types.js";
import { newRoomCode, mintPlayerToken, parsePlayerToken } from "./identity.js";

describe("quizPointsForAnswer (problem-statement examples)", () => {
  it("60s timer: 6s -> 554, 54s -> 506", () => {
    expect(quizPointsForAnswer({ correct: true, elapsedMs: 6000, timeLimitSec: 60 })).toBe(554);
    expect(quizPointsForAnswer({ correct: true, elapsedMs: 54000, timeLimitSec: 60 })).toBe(506);
  });
  it("wrong or timeout scores 0", () => {
    expect(quizPointsForAnswer({ correct: false, elapsedMs: 1000, timeLimitSec: 60 })).toBe(0);
    expect(quizPointsForAnswer({ correct: true, elapsedMs: 61000, timeLimitSec: 60 })).toBe(0);
  });
  it("120s timer scales the bonus ceiling", () => {
    expect(quizPointsForAnswer({ correct: true, elapsedMs: 200, timeLimitSec: 120 })).toBe(620);
  });
});

describe("ropeOffset (normalized: 1 correct answer = 4 units)", () => {
  it("moves 4 units per correct answer at default 10 pts/question", () => {
    expect(ropeOffset(10, 0)).toBe(-4);
    expect(ropeOffset(0, 10)).toBe(4);
    expect(ropeOffset(0, 0)).toBe(0);
  });
  it("scales with custom points per question", () => {
    expect(ropeOffset(5, 0, 5)).toBe(-4);
    expect(ropeOffset(0, 20, 5)).toBe(16);
  });
  it("clamps at +-100", () => {
    expect(ropeOffset(0, 1000)).toBe(100);
    expect(ropeOffset(1000, 0)).toBe(-100);
  });
});

describe("shuffled", () => {
  it("preserves all elements", () => {
    const bank = Array.from({ length: 10 }, (_, i) => `q${i + 1}`);
    expect([...shuffled(bank)].sort()).toEqual([...bank].sort());
  });
});

describe("rankPlayers", () => {
  it("sorts by score desc, time asc", () => {
    const board = rankPlayers([
      { playerId: "a", name: "A", score: 100, totalTimeMs: 5000 },
      { playerId: "b", name: "B", score: 100, totalTimeMs: 3000 },
      { playerId: "c", name: "C", score: 200, totalTimeMs: 9000 },
    ]);
    expect(board.map((p) => p.playerId)).toEqual(["c", "b", "a"]);
  });
});

describe("room codes + player tokens", () => {
  it("room code uses the unambiguous alphabet", () => {
    for (let i = 0; i < 50; i++) {
      const code = newRoomCode();
      expect(code).toHaveLength(6);
      for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch);
    }
  });
  it("player token round-trips", () => {
    const token = mintPlayerToken("ABC123", "p-abcdef", "s3cr3t");
    expect(parsePlayerToken(token)).toEqual({ gameId: "ABC123", playerId: "p-abcdef", secret: "s3cr3t" });
    expect(parsePlayerToken("!!!not-base64!!!")).toBeNull();
  });
});
