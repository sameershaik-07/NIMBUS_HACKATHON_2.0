import { describe, expect, it } from "vitest";
import { JoinRequestSchema } from "../../../shared/types.js";

describe("JoinRequestSchema", () => {
  it("normalizes a lowercase or padded room code before validation", () => {
    const parsed = JoinRequestSchema.parse({ roomCode: " abc234 ", nickname: "  Ada  ", team: "A" });
    expect(parsed).toEqual({ roomCode: "ABC234", nickname: "Ada", team: "A" });
  });

  it("still rejects codes outside the room alphabet", () => {
    expect(() => JoinRequestSchema.parse({ roomCode: "ABC10O", nickname: "Ada" })).toThrow();
  });
});
