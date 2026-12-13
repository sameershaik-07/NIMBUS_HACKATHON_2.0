import { beforeEach, describe, expect, it, vi } from "vitest";

const ddb = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("./dynamo.js", () => ({
  ddb,
  TABLE_NAME: "TestTable",
  pk: (gameId: string) => `GAME#${gameId}`,
  SK_META: "META",
  skPlayer: (playerId: string) => `P#${playerId}`,
  ttl24h: () => 9_999_999_999,
}));

import { authPlayer, getSourceIp, normalizeName } from "./store.js";
import { hashSecret, mintPlayerToken } from "./identity.js";

const GAME = "ABC234";

function bearer(playerId: string, secret: string): string {
  return `Bearer ${mintPlayerToken(GAME, playerId, secret)}`;
}

describe("device-aware player auth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects a mismatched device on a pinned seat", async () => {
    const secret = "pinned-secret-001";
    ddb.send.mockResolvedValue({
      Item: { playerId: "p-1", name: "Ravi", tokenHash: hashSecret(secret), deviceId: "dev-1" },
    });
    const row = await authPlayer(GAME, bearer("p-1", secret), "other-device");
    expect(row).toBeNull();
  });

  it("rejects a missing device on a pinned seat", async () => {
    const secret = "pinned-secret-002";
    ddb.send.mockResolvedValue({
      Item: { playerId: "p-1", name: "Ravi", tokenHash: hashSecret(secret), deviceId: "dev-1" },
    });
    const row = await authPlayer(GAME, bearer("p-1", secret), undefined);
    expect(row).toBeNull();
  });

  it("accepts the matching device on a pinned seat", async () => {
    const secret = "pinned-secret-003";
    ddb.send.mockResolvedValue({
      Item: { playerId: "p-1", name: "Ravi", tokenHash: hashSecret(secret), deviceId: "dev-1" },
    });
    const row = await authPlayer(GAME, bearer("p-1", secret), "dev-1");
    expect(row?.playerId).toBe("p-1");
  });

  it("grandfathers rows without deviceId", async () => {
    const secret = "legacy-secret-001";
    ddb.send.mockResolvedValue({
      Item: { playerId: "p-legacy", name: "Old", tokenHash: hashSecret(secret) },
    });
    const row = await authPlayer(GAME, bearer("p-legacy", secret), undefined);
    expect(row?.playerId).toBe("p-legacy");
  });

  it("normalizes nicknames for comparison", () => {
    expect(normalizeName("  Ravi ")).toBe("ravi");
  });

  it("reads the client IP from API Gateway contexts", () => {
    expect(getSourceIp({ requestContext: { http: { sourceIp: "203.0.113.7" } } })).toBe("203.0.113.7");
    expect(getSourceIp({ requestContext: { identity: { sourceIp: "198.51.100.9" } } })).toBe("198.51.100.9");
    expect(getSourceIp({ requestContext: {} })).toBeUndefined();
  });
});
