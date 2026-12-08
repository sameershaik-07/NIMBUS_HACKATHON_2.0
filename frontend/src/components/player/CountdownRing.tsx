interface Props {
  remainingMs: number;
  totalMs: number;
}

const R = 26;
const CIRC = 2 * Math.PI * R;

/** Server-deadline countdown ring. Display only — deadline is authoritative. */
export function CountdownRing({ remainingMs, totalMs }: Props) {
  const frac = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  const urgent = frac <= 0.2;
  return (
    <div className="count-ring" role="timer" aria-label={`${Math.ceil(remainingMs / 1000)} seconds left`}>
      <svg viewBox="0 0 64 64" width="72" height="72" aria-hidden="true">
        <circle cx="32" cy="32" r={R} fill="none" strokeWidth="7" className="count-track" />
        <circle
          cx="32"
          cy="32"
          r={R}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          className={urgent ? "count-bar-urgent" : "count-bar"}
          strokeDasharray={`${(frac * CIRC).toFixed(1)} ${CIRC.toFixed(1)}`}
          transform="rotate(-90 32 32)"
        />
      </svg>
      <span className="count-num">{Math.ceil(remainingMs / 1000)}</span>
    </div>
  );
}
