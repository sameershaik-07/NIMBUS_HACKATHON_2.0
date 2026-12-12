import { useEffect, useRef, useState, type CSSProperties } from "react";
import { TugRopeSvg, MID_X, RALLY_LINE_X, SCOUT_LINE_X } from "./TugRopeSvg";

export type TugSide = "A" | "B";
export type TugPose = "ready" | "pull" | "heave" | "anchor" | "slip" | "win";
export type TugPhase = "lobby" | "live" | "final";

interface Props {
  /** Server rope value, -100…100; positive pulls toward Team B. */
  offset: number;
  scoreA: number;
  scoreB: number;
  winner: TugSide | null;
  teamACount: number;
  teamBCount: number;
  phase: TugPhase;
  lastScorer?: string;
  lastScorerTeam?: TugSide;
}

const POSE_MS = 600;
const READY_MS = 1400;
const MAX_PLAYERS = 5;
/**
 * Rope travel in percent of stage width per rope-offset unit. A correct answer
 * moves the offset by 4, so one pull visibly slides the whole squad; the clamp
 * keeps a lopsided score from shoving either team off stage.
 */
const TRAVEL_PER_UNIT = 1.2;
const MAX_TRAVEL = 13;
/** Extra pull toward the winner once the game is decided. */
const WIN_DRAG = 3;
/**
 * The winning squad lunges past the line while the losers are dragged in.
 * Same sign as the world slide, so the lead-pair gap grows instead of
 * collapsing — no merged mascots at the final whistle.
 */
const WIN_SURGE = 2;

const ART: Record<TugSide, string> = { A: "red", B: "blue" };
const POSES: TugPose[] = ["ready", "pull", "heave", "anchor", "slip", "win"];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function sprite(side: TugSide, pose: TugPose) {
  return `/arena/${ART[side]}/${pose}.webp`;
}

/**
 * Admin projector arena: the illustrated stadium is the stage, the two mascot
 * squads stand on the grass, and one rope carries both teams together.
 * Never imported by a player route (live rope is admin-only per nimbus-rules).
 */
export function TugArena({
  offset,
  scoreA,
  scoreB,
  winner,
  teamACount,
  teamBCount,
  phase,
  lastScorer,
  lastScorerTeam,
}: Props) {
  const [burst, setBurst] = useState<TugSide | null>(null);
  const [ready, setReady] = useState(true);
  const prevOffset = useRef(offset);
  const burstTimer = useRef<number | null>(null);

  /* Beat of READY when the host lifts the rope before the first pull. */
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(false), READY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const delta = offset - prevOffset.current;
    prevOffset.current = offset;
    if (winner || delta === 0) return;
    setReady(false);
    setBurst(delta > 0 ? "B" : "A");
    if (burstTimer.current) window.clearTimeout(burstTimer.current);
    burstTimer.current = window.setTimeout(() => setBurst(null), POSE_MS);
  }, [offset, winner]);

  useEffect(() => () => {
    if (burstTimer.current) window.clearTimeout(burstTimer.current);
  }, []);

  useEffect(() => {
    for (const side of ["A", "B"] as const) {
      for (const pose of POSES) {
        const image = new Image();
        image.src = sprite(side, pose);
      }
    }
  }, []);

  const countA = clamp(Math.round(teamACount), 0, MAX_PLAYERS);
  const countB = clamp(Math.round(teamBCount), 0, MAX_PLAYERS);
  const clamped = clamp(offset, -100, 100);
  const drag = winner === "A" ? -WIN_DRAG : winner === "B" ? WIN_DRAG : 0;
  const worldX = clamp(clamped * TRAVEL_PER_UNIT, -MAX_TRAVEL, MAX_TRAVEL) + drag;
  /**
   * The ribbon must cross the winning team's line: slide the cord (not the
   * squads) the remaining distance from the rope midpoint to that line.
   */
  const lineX = winner === "A" ? RALLY_LINE_X : winner === "B" ? SCOUT_LINE_X : MID_X;
  // The cord already drifts with the lead (world + follow + progressive
  // heave), so the whistle only needs the small residual to the line.
  const pull = clamped / 100;
  const finalSlide = winner ? lineX - (MID_X + worldX * 16 + pull * 60 + pull * 200) : 0;
  const winnerCounter = winner === "A" ? -WIN_SURGE : winner === "B" ? WIN_SURGE : 0;

  const poseFor = (side: TugSide, index: number, count: number): TugPose => {
    if (winner) return winner === side ? "win" : "slip";
    if (burst) return burst === side ? "heave" : "slip";
    if (phase === "lobby" || ready) return "ready";
    return count >= 2 && index === count - 1 ? "anchor" : "pull";
  };

  const team = (side: TugSide, count: number) => (
    <div
      className={`tow-team tow-team-${side.toLowerCase()} ${winner === side ? "is-winner" : ""} ${
        winner && winner !== side ? "is-loser" : ""
      }`}
      style={{ "--counter": `${winnerCounter}%` } as CSSProperties}
      aria-hidden="true"
    >
      {Array.from({ length: count }, (_, index) => (
        <img
          key={`${side}-${index}`}
          className="tow-player"
          src={sprite(side, poseFor(side, index, count))}
          alt=""
          draggable={false}
          style={{ "--i": index, zIndex: count - index } as CSSProperties}
        />
      ))}
    </div>
  );

  const status = winner
    ? `Team ${winner} wins the rope`
    : lastScorer
      ? `${lastScorer}${lastScorerTeam ? ` for Team ${lastScorerTeam}` : ""} pulled last`
      : "Waiting for the first pull";

  return (
    <div className="tow-stage" role="group" aria-label="Tug of war arena">
      <img className="tow-bg" src="/arena/stadium.jpg" alt="" draggable={false} aria-hidden="true" />

      <div className="tow-score tow-score-a" aria-hidden="true">
        <span key={scoreA} className="tow-score-num">
          {scoreA}
        </span>
      </div>
      <div className="tow-score tow-score-b" aria-hidden="true">
        <span key={scoreB} className="tow-score-num">
          {scoreB}
        </span>
      </div>

      <div className="tow-world" style={{ transform: `translate3d(${worldX}%, 0, 0)` }}>
        {team("A", countA)}
        {team("B", countB)}
        <TugRopeSvg offset={clamped} countA={countA} countB={countB} burst={burst} phase={phase} finalSlide={finalSlide} />
      </div>

      <p className="sr-only" aria-live="polite">
        {status}. Team A {scoreA}, Team B {scoreB}.
      </p>
    </div>
  );
}
