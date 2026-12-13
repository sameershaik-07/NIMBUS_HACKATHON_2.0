# Win/Lose Finale Art — Short Design (2026-12-13)

## Intent & why
Replace the disliked idle tug mascots on quiz/tug finale screens (admin + player) with scenario-based art: winner sees win pic, loser sees lose pic. User supplied `teamA_loss.png` / `teamB_loss.png` (crying) and wants existing Team A/B win pics reused, frontend-only (no backend deploy).

## Goals
- Tug (admin `AdminRoom.tsx` + player `Play.tsx`): winning team shows its existing win pic (`/arena/{W}/win.webp`), losing team shows its new loss PNG (`/team{L}_loss.png`).
- Quiz player: personal outcome — #1 sees existing win (`/teamA_6_win_card.webp`, actually blue B celebrating, names swapped), everyone else sees `/teamB_loss.png` (blue B crying, same character).
- Quiz admin: winner win_card + last-place lose (`teamB_loss.png`) side-by-side + leaderboard, instead of both idle.

## Non-goals / anti-goals
- No backend change: no `shared/types.ts`, no `finishGame.ts` / `getState.ts`, no AppSync event changes, no SAM deploy.
- No new uploads; no grey-background rework. Reuse classes; add one `.owner-loss` blend rule only if grey box clashes.
- Failure = showing lose art to the actual winner on their phone, or leaking `correctOption` (won't touch play payloads).

## Constraints
- Frontend-only per user pick. Player screens never import `components/admin/*`. Rope stays admin-only (nimbus-rules).
- Quiz `finale` has only `winnerText` (`"Name Wins! (pts)"`); no `winningTeam`/`isWinner`. Infer via `localStorage nimbus.nickname` (set in `Join.tsx`) vs `winnerText.split(" Wins!")[0]`, case-insensitive trim. Fallback to win art if nickname missing.
- Tug already has `winningTeam`/`tugWinner`/`ownTeamWon` — no inference needed.
- Mobile 360px, images `width:100% height:auto`, `eager` on finale, `alt=""` + `aria-hidden` (decorative, existing pattern).

## Approaches considered
- A Backend-backed (recommended earlier): add `winnerPlayerId`/`isWinner` to `finale` + play `GAME_OVER`. Correct with duplicate names, needs deploy. Rejected by user (wants frontend-only now).
- B Frontend-only heuristic (picked): same art mapping, infer quiz winner from nickname. Instant, fragile on duplicate names — accepted for demo.
- C Full owner-art set: wait for `teamA_win.png`/`teamB_win.png` matching grey texture. Blocked. Rejected for now.

## What the builder does (frontend only)
- `frontend/src/pages/AdminRoom.tsx` (~L359-388): tug keeps `Character pose="win"` for winner, swap loser `pose="lose"` (old `slip.webp`) → `<img src="/team{L}_loss.png">`. Quiz finished: replace both `idle` with win_card + `teamB_loss.png`.
- `frontend/src/pages/Play.tsx` (~L324-346): same tug swap. Quiz: `isQuizWinner` from nickname check → single `<img>` win_card vs `teamB_loss.png` (not both).
- `frontend/src/components/art/Characters.tsx`: add `OWNER_WIN = "/teamA_6_win_card.webp"`, `OWNER_LOSS = {A:"/teamA_loss.png",B:"/teamB_loss.png"}` helpers (or inline `<img>` to keep diff small).
- `frontend/src/styles/app.css`: reuse `.winner-mascot`/`.finale-mascot`; add `.owner-loss` rounding/shadow only if needed. No admin imports in player files.
- Verify: `npm run typecheck && npm run build`, 390px viewport, tug A-wins / B-wins + quiz winner/loser phones + admin projector.

## What's left to builder
- Plan + implementation + screenshots (1 admin + 2 player contexts). No `Status.md`/`PRD`/`SRS` change (visual only, same access patterns).
