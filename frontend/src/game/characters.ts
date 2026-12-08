/** Doomsday Toy Arena cast — 10 original blocky voxel toys, 5 per side.
 *  No third-party IP: every name, color, and accessory is original. */

export type Side = "heroes" | "doom";

export interface Fighter {
  id: string;
  name: string;
  title: string;
  side: Side;
  /** Primary body color. */
  color: string;
  /** Secondary / accent color. */
  accent: string;
  /** Silhouette accessory, rendered from boxes in 3D and emoji-free in 2D. */
  accessory: "crest" | "visor" | "horns" | "cape" | "mask" | "crown" | "antenna" | "hood" | "pauldrons" | "core";
  /** Collector rarity for the Shelf + Golden Draw. */
  rarity: "common" | "rare" | "epic";
}

export const FIGHTERS: Fighter[] = [
  { id: "ember", name: "Ember", title: "Dawnblade", side: "heroes", color: "#c8442c", accent: "#ffd97a", accessory: "crest", rarity: "common" },
  { id: "ferrous", name: "Ferrous", title: "Ironwall", side: "heroes", color: "#3f6d8e", accent: "#e8e4da", accessory: "visor", rarity: "common" },
  { id: "bolt", name: "Bolt", title: "Stormcall", side: "heroes", color: "#2e7d8b", accent: "#ffe9a8", accessory: "antenna", rarity: "rare" },
  { id: "marble", name: "Marble", title: "Oathkeeper", side: "heroes", color: "#7a8b99", accent: "#c8442c", accessory: "pauldrons", rarity: "rare" },
  { id: "gild", name: "Aurum", title: "Daystar", side: "heroes", color: "#d9a441", accent: "#fff6dd", accessory: "crown", rarity: "epic" },
  { id: "rust", name: "Rust", title: "Ashen Maw", side: "doom", color: "#4a4f45", accent: "#ff5a3c", accessory: "horns", rarity: "common" },
  { id: "hex", name: "Hex", title: "Grinwitch", side: "doom", color: "#5b3a75", accent: "#b48be0", accessory: "hood", rarity: "common" },
  { id: "shroud", name: "Shroud", title: "Nightveil", side: "doom", color: "#23262e", accent: "#8fd0ff", accessory: "mask", rarity: "rare" },
  { id: "magma", name: "Magma", title: "Coreborn", side: "doom", color: "#8e2f1d", accent: "#ffb13c", accessory: "core", rarity: "rare" },
  { id: "dread", name: "Dread", title: "Doomherald", side: "doom", color: "#1f6f8b", accent: "#0e2a33", accessory: "cape", rarity: "epic" },
];

export const HERO_FIGHTERS = FIGHTERS.filter((f) => f.side === "heroes");
export const DOOM_FIGHTERS = FIGHTERS.filter((f) => f.side === "doom");

export function fighterById(id: string | null | undefined): Fighter {
  return FIGHTERS.find((f) => f.id === id) ?? FIGHTERS[0];
}
