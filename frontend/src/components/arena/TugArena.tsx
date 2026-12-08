import { Component, Suspense, lazy, type ReactNode } from "react";

const LazyArena = lazy(() =>
  import("./TugArena3D").then((m) => ({ default: m.TugArena3D })).catch(() => ({ default: Fallback })),
);

interface Props {
  offset: number;
  scoreA: number;
  scoreB: number;
  winner: "A" | "B" | null;
  lastScorer: string;
}

/** 2D fallback: same numbers, no WebGL. */
export function RopeFallback({ offset, scoreA, scoreB }: { offset: number; scoreA: number; scoreB: number }) {
  const pct = 50 + offset / 2;
  return (
    <div>
      <div style={{ position: "relative", height: 26, background: "var(--paper-dim)", borderRadius: 13, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${pct}%`, background: "var(--team-b)" }} />
        <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: 3, background: "#fff" }} />
      </div>
      <div className="kv">
        <span>
          <span className="team-a-tag">Heroes {scoreA}</span> vs <span className="team-b-tag">Doom {scoreB}</span>
        </span>
        <span>offset {Math.round(offset)}</span>
      </div>
    </div>
  );
}

function Fallback(props: Props) {
  return <RopeFallback offset={props.offset} scoreA={props.scoreA} scoreB={props.scoreB} />;
}

class ArenaErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * Code-split boundary: three.js only loads on the admin arena route.
 * Player routes never import this file (gated by grep, not by bundler hope).
 */
export function TugArena(props: Props) {
  const fallback = <RopeFallback offset={props.offset} scoreA={props.scoreA} scoreB={props.scoreB} />;
  return (
    <ArenaErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <LazyArena {...props} />
      </Suspense>
    </ArenaErrorBoundary>
  );
}
