import type { Fighter } from "../../game/characters";

const RARITY_LABEL: Record<Fighter["rarity"], string> = {
  common: "Common",
  rare: "Rare",
  epic: "Epic",
};

/** Collectible figure card — blind-box style, original art only. */
export function FigureCard({ fighter, owned }: { fighter: Fighter; owned: boolean }) {
  return (
    <div
      className={`figure-card rarity-${fighter.rarity} ${owned ? "" : "figure-locked"}`}
      style={{ ["--fc" as string]: fighter.color, ["--fa" as string]: fighter.accent }}
      aria-label={`${fighter.name}, ${RARITY_LABEL[fighter.rarity]}${owned ? "" : ", not yet collected"}`}
    >
      <span className="figure-toy" aria-hidden="true">
        <span className="figure-head" />
        <span className="figure-body" />
      </span>
      <span className="figure-name">{owned ? fighter.name : "???"}</span>
      <span className="figure-title">{owned ? fighter.title : RARITY_LABEL[fighter.rarity]}</span>
    </div>
  );
}
