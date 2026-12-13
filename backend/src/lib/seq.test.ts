import { describe, expect, it, vi } from "vitest";

const ddb = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("./dynamo.js", () => ({
  ddb,
  TABLE_NAME: "TestTable",
  pk: (gameId: string) => `GAME#${gameId}`,
  SK_META: "META",
}));

import { allocateSeq } from "./seq.js";

describe("allocateSeq", () => {
  it("returns the ALL_NEW seq from an atomic ADD", async () => {
    ddb.send.mockResolvedValue({ Attributes: { seq: 42 } });
    expect(await allocateSeq("ABC234")).toBe(42);
    const input = ddb.send.mock.calls[0][0] as { input: Record<string, unknown> };
    expect(input.input.UpdateExpression).toBe("ADD #seq :one");
    expect(input.input.ReturnValues).toBe("ALL_NEW");
  });

  it("returns null when the update yields no attributes", async () => {
    ddb.send.mockResolvedValue({});
    expect(await allocateSeq("ABC234")).toBeNull();
  });

  it("throws when the room is gone so callers fall back to the read seq", async () => {
    ddb.send.mockRejectedValue(
      Object.assign(new Error("The conditional request failed"), {
        name: "ConditionalCheckFailedException",
      }),
    );
    await expect(allocateSeq("ABC234")).rejects.toThrow(/conditional/i);
  });
});
