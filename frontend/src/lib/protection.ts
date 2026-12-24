export type ProtectionRole = "HOST" | "PLAYER" | "GUEST";

export interface RouteProtection {
  role: ProtectionRole;
  roomCode: string | null;
  shield: boolean;
}

type SessionStorageLike = Pick<Storage, "getItem" | "setItem">;
type LocalStorageLike = Pick<Storage, "getItem">;
interface RandomSource {
  getRandomValues?: (array: Uint8Array) => Uint8Array | null;
}

const SESSION_KEY = "nimbus.protection.session.v1";

function browserSessionStorage(): SessionStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function browserLocalStorage(): LocalStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function defaultRandomSource(): RandomSource | null {
  return typeof globalThis.crypto !== "undefined" ? globalThis.crypto : null;
}

export function routeProtection(pathname: string): RouteProtection {
  const playerRoom = pathname.match(/^\/(?:join|play)\/([A-Za-z2-9]{6})(?:\/|$)/);
  if (playerRoom?.[1]) {
    return { role: "PLAYER", roomCode: playerRoom[1].toUpperCase(), shield: true };
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    const hostRoom = pathname.match(/^\/admin\/room\/([A-Za-z2-9]{6})(?:\/|$)/);
    return { role: "HOST", roomCode: hostRoom?.[1]?.toUpperCase() ?? null, shield: false };
  }

  return { role: "GUEST", roomCode: null, shield: true };
}

export function getTraceClock(date: Date): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export interface TraceLabelInput {
  role: ProtectionRole;
  roomCode: string | null;
  nickname?: string | null;
  sessionCode: string;
  time: string;
}

export function makeTraceLabel({ role, roomCode, nickname, sessionCode, time }: TraceLabelInput): string {
  const parts: string[] = [role];
  if (roomCode) parts.push(roomCode);
  if (role === "PLAYER" && nickname) {
    const compact = nickname.replace(/\s+/g, " ").trim().slice(0, 18);
    if (compact) parts.push(compact);
  }
  parts.push(sessionCode, time);
  return parts.join(" · ");
}

export function getSessionCode(
  storage: SessionStorageLike | null = browserSessionStorage(),
  randomSource: RandomSource | null = defaultRandomSource(),
): string {
  try {
    const existing = storage?.getItem(SESSION_KEY);
    if (existing && /^[0-9A-F]{6}$/.test(existing)) return existing;
  } catch {
    /* storage unavailable — fall through to an in-memory code */
  }

  const bytes = new Uint8Array(3);
  let filled = false;
  try {
    if (randomSource?.getRandomValues) {
      randomSource.getRandomValues(bytes);
      filled = true;
    }
  } catch {
    filled = false;
  }
  if (!filled) {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  const code = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  try {
    storage?.setItem(SESSION_KEY, code);
  } catch {
    /* private mode — the tab still gets a trace code for this render */
  }
  return code;
}

export function readNickname(
  roomCode: string | null,
  storage: LocalStorageLike | null = browserLocalStorage(),
): string | null {
  if (!roomCode || !storage) return null;
  try {
    const stored =
      storage.getItem(`nimbus.${roomCode.toUpperCase()}.nickname`) ?? storage.getItem("nimbus.nickname");
    const trimmed = stored?.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
}
