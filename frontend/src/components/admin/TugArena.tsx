import type { CSSProperties } from "react";
import { Character, Rope } from "../art/Characters";

interface Props {
  offset: number;
  scoreA: number;
  scoreB: number;
  winner: "A" | "B" | null;
  lastScorer: string;
  lastScorerTeam?: "A" | "B";
}

/**
 * Admin projector arena. Built from the supplied mascot art and rope; never
 * imported by a player route. `offset` is the server rope value (-100…100,
 * positive pulls toward Team B).
 */
export function TugArena({ offset, scoreA, scoreB, winner, lastScorer, lastScorerTeam }: Props) {
  const clamped = Math.max(-100, Math.min(100, offset));
  const poseFor = (team: "A" | "B") => {
    if (!winner) return clamped === 0 ? "idle" : clamped > 0 === (team === "B") ? "pull" : "idle";
    return winner === team ? "win" : "lose";
  };
  const knotLeft = `${50 + clamped / 2}%`;
  const style = { "--rope-offset": `${clamped}` } as CSSProperties;

  return (
    <div className={`tug-arena ${winner ? "is-decided" : ""}`} style={style}>
      <div className="tug-crowd" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => (
          <span key={i} />
        ))}
      </div>
      <div className="tug-stage">
        <div className="tug-team tug-team-a">
          <div className="tug-scoreline">
            <span className="tug-dot" aria-hidden="true" />
            Team A
          </div>
          <Character team="A" pose={poseFor("A")} className="tug-character" eager />
          <div className="tug-points">{scoreA}</div>
        </div>

        <div className="tug-rope" aria-hidden="true">
          <Rope className="tug-rope-art" />
          <span className="tug-knot" style={{ left: knotLeft }} />
          <span className="tug-mark tug-mark-left" />
          <span className="tug-mark tug-mark-right" />
        </div>

        <div className="tug-team tug-team-b">
          <div className="tug-scoreline">
            <span className="tug-dot" aria-hidden="true" />
            Team B
          </div>
          <Character team="B" pose={poseFor("B")} className="tug-character" eager />
          <div className="tug-points">{scoreB}</div>
        </div>
      </div>

      <div className="tug-footer">
        <span className="tug-last">
          {winner
            ? `Team ${winner} takes the rope`
            : lastScorer
              ? `${lastScorer}${lastScorerTeam ? ` (Team ${lastScorerTeam})` : ""} pulled last`
              : "Every correct answer pulls the rope"}
        </span>
        <span className="tug-tugline">Rope {Math.round(clamped)}</span>
      </div>
    </div>
  );
}
