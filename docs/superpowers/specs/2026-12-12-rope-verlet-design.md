# Rope verlet (Option A) — short design

Date: 2026-12-12 · Status: awaiting approval · Branch: `fix/tug-facing-rope-scale`

## Intent / why
Replace the flat `rope.webp` image in the admin Tug arena with a rope that looks held and pulled: threaded through each mascot's hands, with natural sag between grips, tension snap on each correct answer, and a settled hang at rest. Owner picked Option A from the 3-way mockup and flagged the mock rope sat above heads — it must sit in hands.

## Goals
- Delete `rope.webp` from the render path in `TugArena`; render an SVG rope (verlet points, ~24 segments) inside `.tow-world` so it moves in pixel lockstep with the squads.
- Rope passes through hand anchors: each visible player contributes one grip point at ~52% of sprite height; segments sag slightly between grips, more at rest, near-straight on HEAVE burst.
- Motion is server-driven: `offset` stays authoritative; client only spring-smooths toward it, adds sway/whip scaled by pull velocity + burst, freezes under `prefers-reduced-motion`.
- Keep stadium art, sprites, poses, scores, winner-hop/drag, and admin-only rule unchanged.

## Non-goals / anti-goals
- No three.js, no new deps, no WebGL, no full-3D arena switch.
- No change to scoring, `offset` math, player routes, or contract shapes.
- Failure mode is never a missing rope: SVG degrades to a straight hand-height line, never blank.
- Not a physics toy: no perpetual swinging; energy decays in <1s after each pull.

## Constraints
- React 18 + Vite + Tailwind; `three` stays unused on this route (code-split rule preserved).
- 360px mobile: no horizontal overflow; rope SVG is `100%x100%` inside the 16:9 stage.
- Typecheck + build clean; no `any`; `verify_no_leak.py` + `verify_logic.py` stay green.
- Temp preview `frontend/public/rope-options-preview.html` is deleted before the PR.

## Approaches considered
- **A — SVG verlet overlay (picked):** keeps art, hand-pinned, cheap, accessible. Fits projector distance.
- **B — three.js beaded ribbon:** rejected — glossy tube reads as a log at hand scale, needs WebGL + fallback.
- **C — full 3D voxel arena:** rejected — drops the supplied stadium illustration the owner just approved.

## Build (decided)
- New `TugRopeSvg` inside `TugArena`: props `countA`, `countB`, `burst`, `phase`; computes grip Xs from the same `left: calc(...)` formulas as `.tow-player`, Y from the 52% hand line; renders braid as base stroke + highlight dash + center flag marker.
- Verlet integration in `requestAnimationFrame`, clamped, with `document.hidden` pause and single-frame render when reduced-motion.
- Remove `<img class="tow-rope">` + `.tow-rope` CSS; remove `rope.webp` import from `Characters.Rope` (Home hero uses inline SVG braid instead); delete the PNG binary from `public/arena/`.
- Verify: Playwright mock flow at 1440×900 (live pull + finish), rope-through-hands close-up screenshot, 390×844 no-overflow, gates green.

## Left to the builder
- Exact sag (px), damping, whip amplitude, and braid stroke widths — tune visually against 822px stage (cord ≈8–9px vs 94px players).
- Whether grip Y needs per-pose nudge (pull vs anchor differ by a few px) — measure from `pull.webp`/`anchor.webp` at build time.
