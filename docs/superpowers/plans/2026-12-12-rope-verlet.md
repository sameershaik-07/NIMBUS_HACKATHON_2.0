# Rope verlet SVG Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the `rope.webp` image in the admin Tug arena with a hand-pinned SVG verlet rope that sags and whips.

**Architecture:** New `TugRopeSvg` component lives inside `.tow-world` and renders base + braid + highlight strokes through per-player grip points; verlet integration in `requestAnimationFrame` spring-smooths the server `offset` and adds velocity-scaled sway. `TugArena` computes grip Xs from the existing player `left` formulas.

**Tech Stack:** React 18 + TypeScript strict + Vite + SVG (no new deps, no three.js on this route)

**Spec:** `docs/superpowers/specs/2026-12-12-rope-verlet-design.md`

## Global Constraints

- TypeScript `strict`, no `any`; `zod` at network boundaries (unchanged).
- Admin-only: rope lives under `components/admin/`, never imported by player routes.
- Server `offset` (-100…100) is authoritative; client only smooths toward it.
- `prefers-reduced-motion: reduce` freezes animation to a single static frame.
- 360 px mobile viewport: no horizontal overflow; rope SVG is `100%x100%` of the 16:9 stage.
- `npm run typecheck` and `npm run build` clean; `python3 scripts/verify_no_leak.py` PASS; `python3 scripts/verify_logic.py` PASS.
- Delete the throwaway `frontend/public/rope-options-preview.html` before the PR.

## Review Focus

- 1 player per side: single grip each plus long mid-span sag must not dip below torsos — expect cord stays within ±14 px of hand line at rest.
- 5 players per side: 10 grips crowd the rope — expect no grip ellipse overlaps the center flag band.
- `prefers-reduced-motion` on: no `requestAnimationFrame` loop — expect one static rope frame at the smoothed offset.
- Rapid back-to-back `offset` jumps (+4/-4 within 300 ms): smoothing must not overshoot — expect cord midpoint stays within stage bounds.
- Deleted `rope.webp` still referenced from cache or Home hero: no 404 in console — expect zero network 404s for `rope.webp` on admin + home mock flows.

---

### Task 1: TugRopeSvg verlet component

**Files:**
- Create: `frontend/src/components/admin/TugRopeSvg.tsx`
- Test: manual Playwright preview (no unit harness for SVG physics; verification via close-up screenshot)

**Interfaces:**
- Consumes: `offset: number`, `countA: number`, `countB: number`, `burst: "A" | "B" | null`, `phase: "lobby" | "live" | "final"` (props passed from `TugArena`, Task 2 wires them)
- Produces: `TugRopeSvg(props) -> JSX.Element` rendering `<svg class="tow-rope-svg" viewBox="0 0 1600 900" preserveAspectRatio="none">` with grip ellipses + 4 stroke paths + center band; exports `HAND_Y = 688`, `GRIP_X(count, side, index): number` helpers for Task 2 tests

- [ ] **Step 1: Create `TugRopeSvg.tsx` with static rope at hand line**

Implement `TugRopeSvg({offset, countA, countB, burst, phase})` rendering the approved geometry: base stroke `#3a2410` w15, mid `#7a5227` w10, braid `#caa25a` w6 dash `16 9`, highlight `#f0d49a` w2, grip ellipses `rx14 ry9` at `HAND_Y = 688`, center band rect `x788 y648 w24 h72`. Grip Xs: A-side `400/505/610` pattern extended by index (`366 + index*112` clamped to stage), B-side mirrored (`1234 - index*112`). `offset` shifts all Xs by `worldX%` equivalent in viewBox units.

- [ ] **Step 2: Add verlet integration with reduced-motion freeze**

`requestAnimationFrame` loop with 24 points, gravity + constraint iterations, tension from `|offset velocity| + burst`; `matchMedia("(prefers-reduced-motion: reduce)")` renders one frame and skips the loop; `document.hidden` pauses via visibility handler; cleanup cancels RAF and listener.

- [ ] **Step 3: Verify typecheck**

Run: `cd frontend && npm run typecheck`
Expected: PASS with no new `any`.

- [ ] **Step 4: Verify 1v1 grips + reduced-motion freeze**

Playwright: lobby with 1 player per side, screenshot close-up (cord within ±14 px of hand line); emulate `prefers-reduced-motion: reduce`, reload, confirm no RAF loop (single static frame, no console errors).
Expected: both PASS; pins Review Focus lines 1 and 3.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/admin/TugRopeSvg.tsx
git commit -m "feat: add verlet SVG tug rope pinned to hand line"
```

### Task 2: Wire rope into TugArena, remove rope image layer

**Files:**
- Modify: `frontend/src/components/admin/TugArena.tsx:145-155`
- Modify: `frontend/src/styles/tug-stage.css:140-160`
- Test: Playwright mock flow screenshot `.playwright-mcp/rope-verlet-live.png`

**Interfaces:**
- Consumes: `TugRopeSvg` from Task 1; existing `worldX`, `countA`, `countB`, `burst`, `phase` locals in `TugArena`
- Produces: `TugArena` renders `<TugRopeSvg offset countA countB burst phase />` inside `.tow-world`; no `<img class="tow-rope">` remains

- [ ] **Step 1: Replace rope img with TugRopeSvg in `TugArena.tsx`**

Remove `<img className="tow-rope" src="/arena/rope.webp" ... />`; render `<TugRopeSvg offset={clamped} countA={countA} countB={countB} burst={burst} phase={phase} />` at the same DOM position inside `.tow-world`.

- [ ] **Step 2: Replace `.tow-rope` CSS with `.tow-rope-svg` layer**

Delete the `.tow-rope` block (`top/width/scaleY` image squash); add `.tow-rope-svg { position:absolute; inset:0; width:100%; height:100%; z-index:6; pointer-events:none; }`.

- [ ] **Step 3: Verify live pull + finish visually**

Run: `cd frontend && npm run dev -- --host 127.0.0.1 --port 5173` then Playwright mock: open demo console → Tug of War → create room → add demo players → start → screenshot live stage; finish now → screenshot final.
Expected: cord crosses torsos/hands (not heads/feet) at 1440×900; winner hop + loser slip unchanged; 0 console errors; 0 `rope.webp` requests.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/admin/TugArena.tsx frontend/src/styles/tug-stage.css
git commit -m "feat: thread verlet SVG rope through tug squad hands"
```

### Task 3: Remove rope.webp from render path and binaries

**Files:**
- Modify: `frontend/src/components/art/Characters.tsx:98-108`
- Modify: `frontend/src/pages/Home.tsx` hero rope usages (replace `<Rope>` art with inline SVG braid or remove where decorative)
- Delete: `frontend/public/arena/rope.webp`
- Delete: `frontend/public/rope-options-preview.html`
- Test: `grep -r "rope.webp" frontend/src frontend/public` returns nothing; Home + admin mock flows show zero 404s

**Interfaces:**
- Consumes: nothing from Task 1/2 besides the decision that no component may reference the PNG
- Produces: zero `rope.webp` references in source; Home hero keeps a decorative braid via inline SVG

- [ ] **Step 1: Replace `Rope` art component image with inline SVG**

In `Characters.tsx`, replace the `<img src="/arena/rope.webp">` in `Rope()` with the same 4-stroke braid as an inline `<svg viewBox="0 0 200 20">`; keep `className` and `aria-hidden` props unchanged.

- [ ] **Step 2: Delete binaries and preview harness**

```bash
git rm frontend/public/arena/rope.webp frontend/public/rope-options-preview.html
```

- [ ] **Step 3: Verify no references and no 404s**

Run: `grep -rn "rope.webp" frontend/src frontend/public docs/superpowers || true`
Expected: empty. Then: `cd frontend && npm run typecheck && npm run build`
Expected: clean; Playwright Home + admin join flows log zero `rope.webp` 404s.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/art/Characters.tsx frontend/src/pages/Home.tsx
git commit -m "chore: drop rope.png binary for SVG braid"
```

### Task 4: Gates, mobile, docs, PR

**Files:**
- Modify: `Status.md` (verification log + fix row)
- Modify: `docs/superpowers/specs/2026-12-12-rope-verlet-design.md` (mark approved/built if needed)
- Test: full gate suite + 390×844 screenshot

**Interfaces:**
- Consumes: completed Tasks 1–3
- Produces: green gates, updated tracker, pushed branch ready for PR

- [ ] **Step 1: Run full gates**

Run: `cd frontend && npm run typecheck && npm run build`
Expected: clean. Run: `cd backend && npm test`
Expected: 9 files / 34 tests pass. Run: `python3 scripts/verify_no_leak.py && python3 scripts/verify_logic.py`
Expected: both PASS.

- [ ] **Step 2: Mobile + finale evidence**

Playwright at 390×844 on the finished room: full-page screenshot; measure `document.documentElement.scrollWidth === clientWidth` and stage width ≈ 356.
Expected: no horizontal overflow; cord still in hands at small width.

- [ ] **Step 3: Update tracker and push**

Append Status.md verification row (date, live room code, cord-vs-hand px, gates). Commit and push branch.

```bash
git add Status.md docs/superpowers/specs/2026-12-12-rope-verlet-design.md
git commit -m "docs: record verlet rope verification"
git push -u origin fix/tug-facing-rope-scale
```
