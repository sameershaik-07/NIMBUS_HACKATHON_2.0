import { characterSrc, TEAMS } from "../art/Characters";
import type { Sticker } from "../../game/collection";

/** One album card. Locked cards keep the silhouette and the mascot colour. */
export function FigureCard({ sticker, owned }: { sticker: Sticker; owned: boolean }) {
  const meta = TEAMS[sticker.team];
  return (
    <article
      className={`sticker-card ${owned ? "is-owned" : "is-locked"} sticker-${sticker.team.toLowerCase()}`}
      aria-label={`${meta.name} ${sticker.pose} sticker${owned ? "" : ", not collected yet"}`}
    >
      <div className="sticker-art">
        <img
          src={characterSrc(sticker.team, sticker.pose)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
        />
        <span className="sticker-foil" aria-hidden="true" />
      </div>
      <div className="sticker-copy">
        <span className="sticker-team">{TEAMS[sticker.team].short} Team</span>
        <strong>{owned ? sticker.name : "???"}</strong>
        <span>{owned ? sticker.title : `${sticker.rarity} sticker`}</span>
      </div>
    </article>
  );
}
