import { describe, expect, it } from "vitest";
import {
  getSessionCode,
  getTraceClock,
  makeTraceLabel,
  readNickname,
  routeProtection,
} from "./protection";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("routeProtection", () => {
  it("marks admin routes as unshielded HOST surfaces", () => {
    expect(routeProtection("/admin")).toEqual({ role: "HOST", roomCode: null, shield: false });
    expect(routeProtection("/admin/room/abc234")).toEqual({ role: "HOST", roomCode: "ABC234", shield: false });
  });

  it("marks play and join routes as shielded PLAYER surfaces with the room code", () => {
    expect(routeProtection("/join/abc234")).toEqual({ role: "PLAYER", roomCode: "ABC234", shield: true });
    expect(routeProtection("/play/XYZ789")).toEqual({ role: "PLAYER", roomCode: "XYZ789", shield: true });
  });

  it("treats home and unknown routes as shielded GUEST surfaces", () => {
    expect(routeProtection("/")).toEqual({ role: "GUEST", roomCode: null, shield: true });
    expect(routeProtection("/play/too-long-code")).toEqual({ role: "GUEST", roomCode: null, shield: true });
  });
});

describe("trace label", () => {
  it("formats the clock as zero-padded 24-hour time", () => {
    expect(getTraceClock(new Date(2026, 11, 23, 9, 5))).toBe("09:05");
    expect(getTraceClock(new Date(2026, 11, 23, 18, 42))).toBe("18:42");
  });

  it("builds a host label without leaking a player nickname", () => {
    expect(
      makeTraceLabel({ role: "HOST", roomCode: "ABC234", nickname: "Ravi", sessionCode: "7F3A9C", time: "18:42" }),
    ).toBe("HOST · ABC234 · 7F3A9C · 18:42");
  });

  it("builds a player label with a compact nickname", () => {
    expect(
      makeTraceLabel({
        role: "PLAYER",
        roomCode: "ABC234",
        nickname: "  Ravi   Kumar  ",
        sessionCode: "7F3A9C",
        time: "18:42",
      }),
    ).toBe("PLAYER · ABC234 · Ravi Kumar · 7F3A9C · 18:42");
  });

  it("shortens very long nicknames and omits blank ones", () => {
    const long = makeTraceLabel({
      role: "PLAYER",
      roomCode: "ABC234",
      nickname: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
      sessionCode: "7F3A9C",
      time: "18:42",
    });
    expect(long).toBe("PLAYER · ABC234 · ABCDEFGHIJKLMNOPQR · 7F3A9C · 18:42");

    expect(
      makeTraceLabel({ role: "GUEST", roomCode: null, nickname: "   ", sessionCode: "7F3A9C", time: "18:42" }),
    ).toBe("GUEST · 7F3A9C · 18:42");
  });
});

describe("session trace code", () => {
  it("generates a six-character uppercase hex code and reuses it", () => {
    const storage = fakeStorage();
    const first = getSessionCode(storage, null);
    expect(first).toMatch(/^[0-9A-F]{6}$/);
    expect(getSessionCode(storage, null)).toBe(first);
  });

  it("reuses an existing stored code", () => {
    const storage = fakeStorage({ "nimbus.protection.session.v1": "AB12CD" });
    expect(getSessionCode(storage, null)).toBe("AB12CD");
  });

  it("still returns a code when storage is unavailable or throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(getSessionCode(broken, null)).toMatch(/^[0-9A-F]{6}$/);
    expect(getSessionCode(null, null)).toMatch(/^[0-9A-F]{6}$/);
  });
});

describe("readNickname", () => {
  it("prefers the per-room nickname and falls back to the remembered nickname", () => {
    const storage = fakeStorage({
      "nimbus.ABC234.nickname": "Ravi",
      "nimbus.nickname": "Remembered",
    });
    expect(readNickname("ABC234", storage)).toBe("Ravi");
    expect(readNickname("XYZ789", storage)).toBe("Remembered");
  });

  it("returns null when no usable nickname exists or storage fails", () => {
    expect(readNickname("ABC234", fakeStorage())).toBeNull();
    expect(readNickname(null, fakeStorage({ "nimbus.nickname": "Ravi" }))).toBeNull();
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
    };
    expect(readNickname("ABC234", broken)).toBeNull();
  });
});
