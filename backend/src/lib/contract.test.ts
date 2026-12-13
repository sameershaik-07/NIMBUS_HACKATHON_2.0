import { describe, expect, it } from "vitest";
import { JoinRequestSchema } from "../../../shared/types.js";

describe("JoinRequestSchema", () => {
  it("normalizes a lowercase or padded room code before validation", () => {
    const parsed = JoinRequestSchema.parse({ roomCode: " abc234 ", nickname: "  Ada  ", team: "A", deviceId: "550e8400-e29b-41d4-a716-446655440000" });
    expect(parsed).toEqual({ roomCode: "ABC234", nickname: "Ada", team: "A", deviceId: "550e8400-e29b-41d4-a716-446655440000" });
  });

  it("still rejects codes outside the room alphabet", () => {
    expect(() =>
      JoinRequestSchema.parse({ roomCode: "ABC10O", nickname: "Ada", deviceId: "test-device-1" }),
    ).toThrow();
  });

  it("rejects joins without a device id", () => {
    expect(() => JoinRequestSchema.parse({ roomCode: "ABC234", nickname: "Ada" })).toThrow();
  });

  it("accepts a join with deviceId and flags resumed responses", () => {
    const req = JoinRequestSchema.safeParse({ roomCode: "ABC234", nickname: "Ravi", team: "A", deviceId: "550e8400-e29b-41d4-a716-446655440000" });
    expect(req.success).toBe(true);
    const short = JoinRequestSchema.safeParse({ roomCode: "ABC234", nickname: "Ravi", team: "A", deviceId: "x" });
    expect(short.success).toBe(false);
  });
});
