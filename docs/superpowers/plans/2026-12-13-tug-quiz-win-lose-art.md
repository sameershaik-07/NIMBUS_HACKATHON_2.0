# Tug + Quiz Win/Lose Finale Art Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace idle finale mascots with scenario win/lose art on admin projector and player phones using existing Team A/B win pics plus new `teamA_loss.png` / `teamB_loss.png`, frontend-only.

**Architecture:** Centralize owner art paths + nickname-based quiz-winner inference in `Characters.tsx`, swap `AdminRoom.tsx` and `Play.tsx` finale blocks to winner-win/loser-lose mapping (tug uses `winningTeam`, quiz uses nickname check), reuse existing mascot CSS with one blend rule for grey PNGs.

**Tech Stack:** React 18 + Vite 6 + TypeScript 5.5 strict, Tailwind, `react-router-dom`, existing `Character` helpers, `localStorage nimbus.nickname`.

**Spec:** `docs/superpowers/specs/2026-12-13-tug-quiz-win-lose-art-design.md`

## Global Constraints

- Frontend-only: no `shared/types.ts`, no `backend/`, no AppSync event, no SAM deploy changes.
- Player screens never import `components/admin/*` (frontend AGENTS.md).
- Rope and full leaderboard stay admin-only; players get only own score + result (nimbus-rules + arena-footer-note).
- Mobile 360px wide with no horizontal overflow; finale images `width:100% height:auto`, `eager`, `alt=""` + `aria-hidden` (decorative existing pattern).
- `npm run typecheck` clean and `npm run build` clean; no new `any`.
- Tug winner art is existing `/arena/{A,B}/win.webp` via `Character pose="win"`; tug loser art is new `/team{A,B}_loss.png`; quiz winner art is existing `/teamA_6_win_card.webp` (blue B celebrating, names swapped); quiz loser art is new `/teamB_loss.png` (blue B crying).
- Quiz winner inference is `winnerText.split(" Wins!")[0]` vs `localStorage nimbus.nickname`, trim + case-insensitive, fallback to win art if nickname missing.

## Review Focus

- Duplicate nicknames (`Sameer` x2, `winnerText="Sameer Wins!..."`) show win on both phones and never crash — pinned in Task 3 visual check.
- Missing nickname (`localStorage nimbus.nickname` cleared) falls back to win art with no empty `src` and no throw — pinned in Task 3 fallback check.
- Tug tie-break (equal scores, `tugWinner` by `totalTimeMs`) still renders exactly one win + one loss, never both win — pinned in Task 2 tie check.
- Grey textured loss PNG on gold wash clashes or overflows 390px viewport — must be rounded/contained with no h-scroll — pinned in Task 4 CSS check.
- Old `slip.webp` (`Character pose="lose"`) left referenced in any finale block — `grep` must show zero finale uses — pinned in Task 4 grep check.

---

### Task 1: Owner art helpers + quiz winner inference

**Files:**
- Modify: `frontend/src/components/art/Characters.tsx`
- Test: `frontend` typecheck (`npm run typecheck`)

**Interfaces:**
- Consumes: nothing (existing `TeamSide`, `Character` stay untouched).
- Produces: `OWNER_QUIZ_WIN_SRC: string`, `ownerLossSrc(team: TeamSide) -> string`, `parseQuizWinnerName(winnerText: string) -> string`, `isQuizWinner(winnerText: string | undefined, nickname: string | null) -> boolean` for Tasks 2–3.

- [ ] **Step 1: Implement helpers in `frontend/src/components/art/Characters.tsx`**

Add exact exports (bodies are one-liners the signatures determine):
- `OWNER_QUIZ_WIN_SRC = "/teamA_6_win_card.webp"`
- `ownerLossSrc(team) = team === "A" ? "/teamA_loss.png" : "/teamB_loss.png"`
- `parseQuizWinnerName(winnerText) = (winnerText.split(" Wins!")[0] ?? "").trim()`
- `isQuizWinner(winnerText, nickname) = parseQuizWinnerName(winnerText ?? "").toLowerCase() === (nickname ?? "").trim().toLowerCase()` and `false` when either side is empty.

- [ ] **Step 2: Run typecheck to verify it passes**

Run: `cd frontend && npm run typecheck`
Expected: PASS with no errors.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/art/Characters.tsx
git commit -m "feat: add owner win/lose finale art helpers"
```

### Task 2: Admin projector finale swap

**Files:**
- Modify: `frontend/src/pages/AdminRoom.tsx:359-388`
- Test: desktop projector visual + `npm run typecheck`

**Interfaces:**
- Consumes: `OWNER_QUIZ_WIN_SRC`, `ownerLossSrc` from Task 1; existing `tugWinner`, `snap.leaderboard`, `winnerText`.
- Produces: admin finale UI (no API for later tasks).

- [ ] **Step 1: Implement tug swap in `AdminRoom.tsx` arena-winner block**

Keep winner `<Character team={tugWinner} pose="win">`, replace loser `<Character pose="lose">` with `<img src={ownerLossSrc(loser)} alt="" aria-hidden eager className="winner-mascot is-losers owner-loss">` where `loser = tugWinner === "A" ? "B" : "A"`. Tie check: `tugWinner` is always `"A" | "B"` when finished tug (existing time tie-break), so exactly one win + one loss.

- [ ] **Step 2: Implement quiz swap in same block (the `tugWinner ? ... : ...` else branch)**

Replace both `idle` mascots with `<img src={OWNER_QUIZ_WIN_SRC}>` + `<img src={ownerLossSrc("B")}>` side-by-side, same classes as tug (`winner-mascot` + `is-losers owner-loss` on the loss).

- [ ] **Step 3: Run typecheck to verify it passes**

Run: `cd frontend && npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Visual check (tug A-wins, tug B-wins, quiz) + tie check**

Check: tug A-wins shows red win + `teamB_loss.png`; tug B-wins shows blue win + `teamA_loss.png`; tied scores still show one win + one loss; quiz finished shows win_card + `teamB_loss.png` with leaderboard intact; 1280px projector + 390px no h-overflow.
Expected: PASS, no crash on duplicate-name rooms.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/AdminRoom.tsx
git commit -m "feat: show win/lose finale art on admin projector"
```

### Task 3: Player phone finale swap (personal outcome)

**Files:**
- Modify: `frontend/src/pages/Play.tsx:324-346`
- Test: two-phone visual (winner + loser) + `npm run typecheck`

**Interfaces:**
- Consumes: `OWNER_QUIZ_WIN_SRC`, `ownerLossSrc`, `isQuizWinner` from Task 1; existing `winningTeam`, `finale.winnerText`, `snap.team`.
- Produces: player finale UI (no API for later tasks).

- [ ] **Step 1: Implement tug swap in `Play.tsx` finale-mascots block**

Keep winner `<Character team={winningTeam} pose="win">`, replace loser `pose="lose"` with `<img src={ownerLossSrc(winningTeam === "A" ? "B" : "A")}>` same classes (`finale-mascot is-loser owner-loss`, `alt=""`, `aria-hidden`, `eager`).

- [ ] **Step 2: Implement quiz personal outcome in same block (the else branch)**

Compute `nickname = localStorage.getItem("nimbus.nickname")`, `winner = isQuizWinner(finale?.winnerText, nickname)`. Render single image: `winner ? OWNER_QUIZ_WIN_SRC : ownerLossSrc("B")` with `finale-mascot` + `owner-loss` when losing, `alt=""`, `aria-hidden`, `eager`. Duplicate nicknames: both phones show win by design (accepted demo tradeoff, no crash). Missing nickname: `isQuizWinner` returns `false`? No — spec says fallback to win art, so implement as `nickname ? isQuizWinner(...) : true` in this step.

- [ ] **Step 3: Run typecheck to verify it passes**

Run: `cd frontend && npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Two-phone visual + fallback check**

Check on 390px viewport: winner phone (`nickname` matches `winnerText` name) shows win_card + `Wins!` copy intact; loser phone shows `teamB_loss.png`; cleared-nickname phone falls back to win art with no empty `src` and no throw; `ownTeamWon` copy lines unchanged.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/Play.tsx
git commit -m "feat: show personal win/lose finale art on player phones"
```

### Task 4: CSS blend + final verification

**Files:**
- Modify: `frontend/src/styles/app.css` (`.owner-loss`, `.finale-mascot`, `.winner-mascot`)
- Test: `npm run typecheck`, `npm run build`, `grep` gates, 390px + projector screenshots

**Interfaces:**
- Consumes: `.owner-loss` class used by Tasks 2–3.
- Produces: final verified branch (nothing downstream).

- [ ] **Step 1: Add `.owner-loss` blend rule only if grey box clashes**

In `frontend/src/styles/app.css` near `.winner-mascot.is-losers`, add rounded containment for baked grey backgrounds (e.g. `border-radius: var(--r-lg); background: transparent; object-fit: contain;`) reusing existing heights. No new layout, no admin import in player CSS path.

- [ ] **Step 2: Run typecheck and build to verify they pass**

Run: `cd frontend && npm run typecheck && npm run build`
Expected: both PASS.

- [ ] **Step 3: Run no-regression gates to verify they pass**

Run: `grep -rn 'pose="lose"' frontend/src/pages/AdminRoom.tsx frontend/src/pages/Play.tsx` (Expected: no finale matches) and `grep -rn 'components/admin' frontend/src/pages/Play.tsx` (Expected: zero matches) and `grep -rn 'teamA_loss\|teamB_loss' frontend/src` (Expected: helpers + two pages only).
Expected: PASS.

- [ ] **Step 4: Screenshot check 390px player (winner + loser) and projector admin (tug + quiz)**

Check: no horizontal overflow, images `width:100% height:auto`, no pixelation beyond source, copy (`winnerText`, points, sticker, board) unchanged.
Expected: PASS; attach screenshots to PR.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/styles/app.css
git commit -m "fix: blend owner loss PNGs into finale art"
```
