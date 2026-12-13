import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./config", () => ({
  HTTP_BASE: "https://api.example.test",
  EVENT_HTTP: "example",
  EVENT_REALTIME: "example",
  EVENT_API_KEY: "",
  COGNITO_REGION: "ap-south-1",
  COGNITO_CLIENT_ID: "",
  isHttpConfigured: () => true,
  isRealtimeConfigured: () => true,
  isCognitoConfigured: () => true,
}));

import { ApiError, api } from "./api";

function jsonResponse(status: number, payload: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
  };
}

describe("api call boundary", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the parsed body for a 2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(200, { gameId: "ABC234" })));
    await expect(api.roomInfo("abc234")).resolves.toEqual({ gameId: "ABC234" });
    const [url] = (fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
    expect(url).toBe("https://api.example.test/rooms/ABC234");
  });

  it("maps an HTTP error body to its message and status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(409, { error: "That name is taken" })));
    const err = await api.join("ABC234", "Ravi").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(409);
    expect((err as ApiError).message).toContain("taken");
  });

  it("rejects a non-object body instead of handing it to a renderer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, text: async () => "42" })),
    );
    const err = await api.roomInfo("ABC234").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toContain("unreadable");
  });

  it("maps a network failure to the connection message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    const err = await api.roomInfo("ABC234").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toContain("Can't reach the arena");
  });
});
