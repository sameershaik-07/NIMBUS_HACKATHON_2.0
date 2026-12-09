import type { TeamSide, CharacterPose } from "../components/art/Characters";

/**
 * Matchday sticker album. The eight collectibles are the supplied mascot art:
 * each team in idle / pull / win / lose. Progress lives on this device only —
 * there is no server-side collection contract, and losing it never blocks play.
 */

export interface Sticker {
  id: string;
  team: TeamSide;
  pose: CharacterPose;
  name: string;
  title: string;
  rarity: "common" | "rare";
}

export const STICKERS: Sticker[] = [
  { id: "a-idle", team: "A", pose: "idle", name: "Rally", title: "Ready in the red corner", rarity: "common" },
  { id: "a-pull", team: "A", pose: "pull", name: "Rally", title: "Full rope bite", rarity: "common" },
  { id: "a-win", team: "A", pose: "win", name: "Rally", title: "Matchday hero", rarity: "rare" },
  { id: "a-lose", team: "A", pose: "lose", name: "Rally", title: "Shakes it off", rarity: "rare" },
  { id: "b-idle", team: "B", pose: "idle", name: "Scout", title: "Ready in the blue corner", rarity: "common" },
  { id: "b-pull", team: "B", pose: "pull", name: "Scout", title: "Full rope bite", rarity: "common" },
  { id: "b-win", team: "B", pose: "win", name: "Scout", title: "Matchday hero", rarity: "rare" },
  { id: "b-lose", team: "B", pose: "lose", name: "Scout", title: "Shakes it off", rarity: "rare" },
];

const KEY = "nimbus.stickers.v2";
export const STICKERS_EVENT = "nimbus:stickers";

export function stickerById(id: string | null | undefined): Sticker {
  return STICKERS.find((sticker) => sticker.id === id) ?? STICKERS[0];
}

export function loadStickers(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && STICKERS.some((s) => s.id === id));
  } catch {
    return [];
  }
}

function saveStickers(ids: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* private mode — the album just won't survive a reload */
  }
  try {
    window.dispatchEvent(new Event(STICKERS_EVENT));
  } catch {
    /* non-browser environments */
  }
}

function weightedPool(): Sticker[] {
  return STICKERS.flatMap((sticker) => (sticker.rarity === "rare" ? [sticker, sticker] : [sticker, sticker, sticker]));
}

export function awardSticker(): Sticker {
  const pool = weightedPool();
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const owned = new Set(loadStickers());
  owned.add(pick.id);
  saveStickers([...owned]);
  return pick;
}

export function drawGoldenSticker(): Sticker {
  const pool = STICKERS.filter((sticker) => sticker.rarity === "rare");
  return pool[Math.floor(Math.random() * pool.length)] ?? STICKERS[0];
}

/** Award at most one sticker per finished room, even after a refresh. */
export function awardOnceForRoom(gameId: string): Sticker | null {
  const key = `nimbus.awarded.${gameId.toUpperCase()}`;
  try {
    if (localStorage.getItem(key) === "1") return null;
    localStorage.setItem(key, "1");
  } catch {
    /* fall through and award in memory */
  }
  return awardSticker();
}
