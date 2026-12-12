import { useEffect, useRef } from "react";

/** Server rope offset: -100 (A fully) .. +100 (B fully). */
interface Props {
  offset: number;
  countA: number;
  countB: number;
  burst: "A" | "B" | null;
  phase: "lobby" | "live" | "final";
}

/** Hand line in viewBox units — matches the mascots' 52% grip height. */
export const HAND_Y = 688;

const VIEW_W = 1600;
const N = 24;
const X0 = 150;
const X1 = 1450;

/**
 * Grip X for a player in viewBox units, matching the `.tow-player` left
 * formulas in `tug-stage.css` (centres: A 46.6%−i·7.05%, B 53.4%+i·7.05%).
 */
export function GRIP_X(count: number, side: "A" | "B", index: number): number {
  const n = Math.max(0, Math.min(5, Math.round(count)));
  if (index < 0 || index >= n) return side === "A" ? 746 : 854;
  const x = side === "A" ? 746 - index * 113 : 854 + index * 113;
  return Math.max(60, Math.min(1540, Math.round(x)));
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const baseXAt = (i: number) => X0 + ((X1 - X0) * i) / (N - 1);

/** Horizontal shift of the whole cord in viewBox units for a server offset. */
export function ropeShift(offset: number): number {
  return (clamp(offset, -100, 100) / 100) * 60;
}

/**
 * Static rest shape: gentle mid-span sag, smoothed with midpoint
 * quadratics (same curve the live loop converges to at rest).
 */
export function restRopeD(shift: number): string {
  const y = (i: number) => HAND_Y + Math.sin((Math.PI * i) / (N - 1)) * 12;
  let d = `M ${(baseXAt(0) + shift).toFixed(1)} ${y(0).toFixed(1)}`;
  for (let i = 1; i < N - 1; i++) {
    const mx = (baseXAt(i) + baseXAt(i + 1)) / 2 + shift;
    d += ` Q ${(baseXAt(i) + shift).toFixed(1)} ${y(i).toFixed(1)} ${mx.toFixed(1)} ${((y(i) + y(i + 1)) / 2).toFixed(1)}`;
  }
  d += ` L ${(baseXAt(N - 1) + shift).toFixed(1)} ${y(N - 1).toFixed(1)}`;
  return d;
}

/**
 * Physics rope replacing the old rope image. A 24-point verlet chain
 * hangs through each visible player's grip, sags more at rest, snaps taut
 * on a HEAVE burst, and settles after each pull. The server `offset` stays
 * authoritative — the client only spring-smooths toward it and adds whip.
 * Rendered inside `.tow-world`, so it travels in pixel lockstep with the
 * squads via the parent's transform.
 */
export function TugRopeSvg({ offset, countA, countB, burst, phase }: Props) {
  const pathRef = useRef<SVGPathElement>(null);
  const midPathRef = useRef<SVGPathElement>(null);
  const braidPathRef = useRef<SVGPathElement>(null);
  const hiRef = useRef<SVGPathElement>(null);
  const gripsRef = useRef<SVGGElement>(null);
  const bandRef = useRef<SVGRectElement>(null);
  const stateRef = useRef({ offset, countA, countB, burst, phase });
  stateRef.current = { offset, countA, countB, burst, phase };

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const path = pathRef.current;
    const midPath = midPathRef.current;
    const braidPath = braidPathRef.current;
    const hi = hiRef.current;
    const grips = gripsRef.current;
    const band = bandRef.current;
    if (!path || !midPath || !braidPath || !hi || !grips || !band) return;

    const count = (v: number) => Math.max(0, Math.min(5, Math.round(v)));

    // Point state: x pinned to a base line, y verlet-integrated.
    const baseX: number[] = [];
    const y: number[] = [];
    const py: number[] = [];
    for (let i = 0; i < N; i++) {
      const x = X0 + ((X1 - X0) * i) / (N - 1);
      baseX.push(x);
      y.push(HAND_Y);
      py.push(HAND_Y);
    }

    const gripIndexOf = (x: number) => {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < N; i++) {
        const d = Math.abs(baseX[i] - x);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      return best;
    };

    const draw = (pullShift: number) => {
      const st = stateRef.current;
      const gripXs: number[] = [];
      for (let i = 0; i < count(st.countA); i++) gripXs.push(GRIP_X(st.countA, "A", i));
      for (let i = 0; i < count(st.countB); i++) gripXs.push(GRIP_X(st.countB, "B", i));

      // Smooth path through the points (midpoint quadratics).
      let d = `M ${(baseX[0] + pullShift).toFixed(1)} ${y[0].toFixed(1)}`;
      for (let i = 1; i < N - 1; i++) {
        const mx = (baseX[i] + baseX[i + 1]) / 2 + pullShift;
        d += ` Q ${(baseX[i] + pullShift).toFixed(1)} ${y[i].toFixed(1)} ${mx.toFixed(1)} ${((y[i] + y[i + 1]) / 2).toFixed(1)}`;
      }
      d += ` L ${(baseX[N - 1] + pullShift).toFixed(1)} ${y[N - 1].toFixed(1)}`;
      path.setAttribute("d", d);
      midPath.setAttribute("d", d);
      braidPath.setAttribute("d", d);
      hi.setAttribute("d", d);

      // Grip wraps ride their anchors.
      const ellipses = grips.querySelectorAll("ellipse");
      gripXs.forEach((gx, k) => {
        const el = ellipses[k];
        if (el) {
          el.setAttribute("cx", (gx + pullShift).toFixed(1));
          el.setAttribute("cy", HAND_Y.toFixed(1));
        }
      });

      // Center band rides the midpoint.
      const mid = Math.floor(N / 2);
      band.setAttribute("x", (baseX[mid] + pullShift - 12).toFixed(1));

      // Hide unused grip ellipses.
      for (let k = gripXs.length; k < ellipses.length; k++) {
        ellipses[k].setAttribute("cx", "-100");
      }
    };

    let current = offset;
    let raf = 0;
    let last = performance.now();
    let running = true;
    let prevBurst: Props["burst"] = burst;
    let kick = 0;

    const frame = (t: number) => {
      if (!running) return;
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const st = stateRef.current;
      const target = clamp(st.offset, -100, 100);
      current += (target - current) * Math.min(1, dt * 5);
      const pull = current / 100;

      // A fresh burst kicks the free span upward; it decays within a beat.
      if (st.burst !== prevBurst) {
        prevBurst = st.burst;
        if (st.burst) kick = -26;
      }
      kick *= Math.max(0, 1 - dt * 3.2);

      const tension = st.burst ? 1 : Math.min(1, Math.abs(pull) * 0.6);
      const sag = st.phase === "lobby" ? 16 : 14 - tension * 10;
      const pullShift = pull * 60;

      const gripXs: number[] = [];
      for (let i = 0; i < count(st.countA); i++) gripXs.push(GRIP_X(st.countA, "A", i));
      for (let i = 0; i < count(st.countB); i++) gripXs.push(GRIP_X(st.countB, "B", i));
      const pinned = new Set(gripXs.map(gripIndexOf));

      // Verlet integrate the free points (gravity + kick).
      const g = 2600 * dt * dt;
      for (let i = 0; i < N; i++) {
        if (pinned.has(i)) continue;
        const vy = (y[i] - py[i]) * 0.985;
        py[i] = y[i];
        y[i] += vy + g;
      }
      if (kick !== 0) {
        for (let i = 0; i < N; i++) {
          if (!pinned.has(i)) y[i] += kick * dt * 8;
        }
      }

      // Constraint passes: neighbour spacing + anchor pinning + rest shape.
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < N - 1; i++) {
          const seg = (X1 - X0) / (N - 1);
          const dy = y[i + 1] - y[i];
          const want = seg;
          const got = Math.hypot(seg, dy) || 1;
          const diff = ((got - want) / got) * 0.4;
          const aPinned = pinned.has(i);
          const bPinned = pinned.has(i + 1);
          if (!aPinned && !bPinned) {
            y[i] += dy * 0.5 * diff;
            y[i + 1] -= dy * 0.5 * diff;
          } else if (aPinned && !bPinned) {
            y[i + 1] -= dy * diff;
          } else if (!aPinned && bPinned) {
            y[i] += dy * diff;
          }
        }
        // Pin grips to the hand line; free points relax toward rest sag.
        for (let i = 0; i < N; i++) {
          if (pinned.has(i)) {
            y[i] = HAND_Y;
            py[i] = HAND_Y;
          } else {
            const u = i / (N - 1);
            const restY = HAND_Y + Math.sin(Math.PI * u) * sag;
            y[i] += (restY - y[i]) * 0.06;
          }
        }
      }

      draw(pullShift);
      raf = requestAnimationFrame(frame);
    };

    const onVis = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else {
        running = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    raf = requestAnimationFrame(frame);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
    };
    // Live values flow via stateRef; geometry inputs are read per-frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalGrips = Math.max(0, Math.min(5, Math.round(countA))) + Math.max(0, Math.min(5, Math.round(countB)));

  // Reduced motion: one static frame re-rendered from current props, so a
  // late snapshot backfill still lands the cord on the smoothed offset.
  // No loop, no refs needed — the effect above returns early.
  if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const shift = ropeShift(offset);
    const d = restRopeD(shift);
    const gripXs: number[] = [];
    for (let i = 0; i < Math.min(5, Math.max(0, Math.round(countA))); i++) gripXs.push(GRIP_X(countA, "A", i) + shift);
    for (let i = 0; i < Math.min(5, Math.max(0, Math.round(countB))); i++) gripXs.push(GRIP_X(countB, "B", i) + shift);
    return (
      <svg className="tow-rope-svg" viewBox={`0 0 ${VIEW_W} 900`} preserveAspectRatio="none" aria-hidden="true">
        <path d={d} stroke="#3a2410" strokeWidth="15" fill="none" strokeLinecap="round" opacity="0.9" />
        <path d={d} stroke="#7a5227" strokeWidth="10" fill="none" strokeLinecap="round" />
        <path d={d} stroke="#caa25a" strokeWidth="6" fill="none" strokeLinecap="round" strokeDasharray="16 9" />
        <path d={d} stroke="#f0d49a" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.8" />
        <g fill="#5b3d1e">
          {Array.from({ length: 10 }, (_, k) => (
            <ellipse key={k} cx={k < gripXs.length ? gripXs[k] : -100} cy={HAND_Y} rx="14" ry="9" />
          ))}
        </g>
        <rect x={800 + shift - 12} y={HAND_Y - 40} width="24" height="72" fill="#d9a441" rx="4" />
      </svg>
    );
  }

  return (
    <svg className="tow-rope-svg" viewBox={`0 0 ${VIEW_W} 900`} preserveAspectRatio="none" aria-hidden="true">
      <path
        ref={pathRef}
        d={`M ${X0} ${HAND_Y} Q 800 ${HAND_Y + 14} ${X1} ${HAND_Y}`}
        stroke="#3a2410"
        strokeWidth="15"
        fill="none"
        strokeLinecap="round"
        opacity="0.9"
      />
      <path
        ref={midPathRef}
        d={`M ${X0} ${HAND_Y} Q 800 ${HAND_Y + 14} ${X1} ${HAND_Y}`}
        stroke="#7a5227"
        strokeWidth="10"
        fill="none"
        strokeLinecap="round"
      />
      <path
        ref={braidPathRef}
        d={`M ${X0} ${HAND_Y} Q 800 ${HAND_Y + 14} ${X1} ${HAND_Y}`}
        stroke="#caa25a"
        strokeWidth="6"
        fill="none"
        strokeLinecap="round"
        strokeDasharray="16 9"
      />
      <path
        ref={hiRef}
        d={`M ${X0} ${HAND_Y - 3} Q 800 ${HAND_Y + 11} ${X1} ${HAND_Y - 3}`}
        stroke="#f0d49a"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        opacity="0.8"
      />
      <g ref={gripsRef} fill="#5b3d1e">
        {Array.from({ length: 10 }, (_, k) => (
          <ellipse key={k} cx={k < totalGrips ? 400 : -100} cy={HAND_Y} rx="14" ry="9" />
        ))}
      </g>
      <rect ref={bandRef} x="788" y={HAND_Y - 40} width="24" height="72" fill="#d9a441" rx="4" />
    </svg>
  );
}
