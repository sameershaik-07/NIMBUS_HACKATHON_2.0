import { useEffect, useRef, type Ref } from "react";

/** Server rope offset: -100 (A fully) .. +100 (B fully). */
interface Props {
  offset: number;
  countA: number;
  countB: number;
  burst: "A" | "B" | null;
  phase: "lobby" | "live" | "final";
  /** Winner heave: extra cord slide (viewBox units) so the ribbon crosses the winning team's line. 0 while live. */
  finalSlide: number;
}

/** Hand line in viewBox units — matches the mascots' 52% grip height. */
export const HAND_Y = 688;

const VIEW_W = 1600;
const N = 24;
const X0 = -500;
const X1 = 2100;
/** Exact rope midpoint in viewBox units — the centre mark. */
export const MID_X = X0 + ((X1 - X0) * 11.5) / (N - 1);
/** Win-line flags measured from the stadium art (pennant medians). */
export const RALLY_LINE_X = 255;
export const SCOUT_LINE_X = 1335;

/**
 * Grip X for a player in viewBox units, matching the `.tow-player` left
 * formulas in `tug-stage.css` (centres: A 44.6%−i·7.05%, B 55.4%+i·7.05%).
 */
export function GRIP_X(count: number, side: "A" | "B", index: number): number {
  const n = Math.max(0, Math.min(5, Math.round(count)));
  if (index < 0 || index >= n) return side === "A" ? 714 : 886;
  const x = side === "A" ? 714 - index * 113 : 886 + index * 113;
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
 * Red ribbon bow tied around the cord (group origin = cord point).
 * Slim wrap hugging the braid, side loops, knot and short notched tails —
 * a small 🎀 that reads at projector distance without covering the rope.
 */
function RibbonMark({ transform, innerRef }: { transform?: string; innerRef?: Ref<SVGGElement> }) {
  return (
    <g ref={innerRef} transform={transform}>
      <path
        d="M -3 1 L -8 0 L -12 15 L -8 14 L -5 17 L -2 13 Z"
        fill="#f06292"
        stroke="#ad1457"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M 3 1 L 8 0 L 12 15 L 8 14 L 5 17 L 2 13 Z"
        fill="#f06292"
        stroke="#ad1457"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M -2 -3 C -8 -11, -18 -12, -20 -5 C -21 1, -12 5, -2 3 Z"
        fill="#f06292"
        stroke="#ad1457"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M 2 -3 C 8 -11, 18 -12, 20 -5 C 21 1, 12 5, 2 3 Z"
        fill="#f06292"
        stroke="#ad1457"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <rect x="-7" y="-5" width="14" height="10" rx="4.5" fill="#c2185b" />
      <rect x="-7" y="-5" width="14" height="4" rx="2" fill="#f06292" opacity="0.8" />
      <circle cx="0" cy="-2" r="4.2" fill="#e91e63" stroke="#ad1457" strokeWidth="1.2" />
      <circle cx="-1.2" cy="-3.2" r="1.3" fill="#f8bbd0" />
    </g>
  );
}
/**
 * Physics rope: a 24-point verlet chain that hangs through each visible
 * player's grip, sags more at rest, snaps taut on a HEAVE burst, and
 * settles after each pull. The server `offset` stays authoritative — the
 * client only spring-smooths toward it and adds whip. Rendered inside
 * `.tow-world`, so it travels in pixel lockstep with the squads via the
 * parent's transform. The red ribbon bow marks the centre.
 */
export function TugRopeSvg({ offset, countA, countB, burst, phase, finalSlide }: Props) {
  const pathRef = useRef<SVGPathElement>(null);
  const midPathRef = useRef<SVGPathElement>(null);
  const braidPathRef = useRef<SVGPathElement>(null);
  const hiRef = useRef<SVGPathElement>(null);
  const gripsRef = useRef<SVGGElement>(null);
  const ribbonRef = useRef<SVGGElement>(null);
  const stateRef = useRef({ offset, countA, countB, burst, phase, finalSlide });
  stateRef.current = { offset, countA, countB, burst, phase, finalSlide };

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const path = pathRef.current;
    const midPath = midPathRef.current;
    const braidPath = braidPathRef.current;
    const hi = hiRef.current;
    const grips = gripsRef.current;
    const ribbon = ribbonRef.current;
    if (!path || !midPath || !braidPath || !hi || !grips || !ribbon) return;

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

    const draw = (pullShift: number, prog: number, slide: number) => {
      const st = stateRef.current;
      const gripXs: number[] = [];
      for (let i = 0; i < count(st.countA); i++) gripXs.push(GRIP_X(st.countA, "A", i));
      for (let i = 0; i < count(st.countB); i++) gripXs.push(GRIP_X(st.countB, "B", i));

      // Cord travel: squad-follow shift plus progressive heave plus the
      // final cross. Grips stay on the hands, so the braid slips through.
      const cordShift = pullShift + prog + slide;
      // Smooth path through the points (midpoint quadratics).
      let d = `M ${(baseX[0] + cordShift).toFixed(1)} ${y[0].toFixed(1)}`;
      for (let i = 1; i < N - 1; i++) {
        const mx = (baseX[i] + baseX[i + 1]) / 2 + cordShift;
        d += ` Q ${(baseX[i] + cordShift).toFixed(1)} ${y[i].toFixed(1)} ${mx.toFixed(1)} ${((y[i] + y[i + 1]) / 2).toFixed(1)}`;
      }
      d += ` L ${(baseX[N - 1] + cordShift).toFixed(1)} ${y[N - 1].toFixed(1)}`;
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

      // Red ribbon rides the exact rope midpoint (fractional index 11.5).
      ribbon.setAttribute("transform", `translate(${(MID_X + pullShift + prog + slide).toFixed(1)} ${HAND_Y})`);

      // Hide unused grip ellipses.
      for (let k = gripXs.length; k < ellipses.length; k++) {
        ellipses[k].setAttribute("cx", "-100");
      }
    };

    let current = offset;
    let prog = 0;
    let slide = 0;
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
      // The whistle kills the kick so the cord never jumps as poses swap.
      if (st.phase === "final" && kick !== 0) kick = 0;
      if (st.burst !== prevBurst) {
        prevBurst = st.burst;
        if (st.burst) kick = -26;
      }
      kick *= Math.max(0, 1 - dt * 3.2);

      const tension = st.burst || st.phase === "final" ? 1 : Math.min(1, Math.abs(pull) * 0.6);
      const sag = st.phase === "lobby" ? 16 : 14 - tension * 10;
      const pullShift = pull * 60;
      // Progressive heave: the cord slips through the grips as the lead
      // grows, so the ribbon drifts toward the winning line all game long
      // instead of snapping there at the whistle.
      const progTarget = pull * 200;
      prog += (progTarget - prog) * Math.min(1, dt * 5);
      // Final cross: small residual only (the rigid world carry does the
      // work), so settle it on the same beat as the squads — never a slow
      // creep that reads as the braid slipping through the grips.
      slide += (clamp(st.finalSlide, -80, 80) - slide) * Math.min(1, dt * 3.0);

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

      draw(pullShift, prog, slide);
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
    const pull = clamp(offset, -100, 100) / 100;
    const shift = pull * 60;
    const progT = pull * 200;
    const d = restRopeD(shift + progT + finalSlide);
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
        <RibbonMark transform={`translate(${800 + shift + progT + finalSlide} ${HAND_Y})`} />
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
      <RibbonMark innerRef={ribbonRef} transform={`translate(800 ${HAND_Y})`} />
    </svg>
  );
}
