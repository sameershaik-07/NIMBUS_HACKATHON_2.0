import type { GameType } from "../../../shared/types";

export interface RecentRoom {
  code: string;
  gameType: GameType;
  questionCount: number;
  createdAt: number;
  /** Server-issued shareable link (FRONTEND_BASE_URL). Preferred over
   *  window.location.origin, which is a localhost URL when the host runs dev. */
  joinUrl?: string;
}

const KEY = "nimbus.rooms.v1";
const LIMIT = 12;

export function listRecentRooms(): RecentRoom[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((room): room is RecentRoom => {
        if (typeof room !== "object" || room === null) return false;
        const candidate = room as Partial<RecentRoom>;
        return (
          typeof candidate.code === "string" &&
          /^[A-Z2-9]{6}$/.test(candidate.code) &&
          (candidate.gameType === "TUG_OF_WAR" || candidate.gameType === "LIVE_QUIZ") &&
          typeof candidate.questionCount === "number" &&
          typeof candidate.createdAt === "number"
        );
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, LIMIT);
  } catch {
    return [];
  }
}

export function rememberRoom(room: Omit<RecentRoom, "createdAt">): void {
  try {
    const next = [{ ...room, createdAt: Date.now() }, ...listRecentRooms().filter((item) => item.code !== room.code)];
    localStorage.setItem(KEY, JSON.stringify(next.slice(0, LIMIT)));
  } catch {
    /* history is a convenience */
  }
}

export function forgetRoom(code: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(listRecentRooms().filter((room) => room.code !== code.toUpperCase())));
  } catch {
    /* ignore */
  }
}
