# Host sign-in password toggle + full demo removal — short design

Date: 2026-12-13 · Status: approved + in progress · Branch: `feat/host-auth-cleanup`

## Intent / why

Owner asked for two things on the host sign-in screen: (1) a show/hide
password toggle, standard on most logins; (2) remove the demo login and
everything related to it — scope confirmed as FULL removal of the offline
demo system. Local runs will use real Cognito keys supplied later by the
owner. PRD §1 already states "No offline play", so the removal aligns the
code with the spec instead of contradicting it.

## Goals

- Every password field on the Admin host sign-in (`login`, `new-password`,
  `reset-confirm` modes in `frontend/src/pages/Admin.tsx`) gets an
  Eye/EyeOff toggle: `aria-pressed` + `aria-label`, keyboard-focusable,
  target ≥48px, `autoComplete`/`minLength`/`required` preserved.
- Delete the demo system entirely:
  - Delete `frontend/src/lib/mock.ts`, `frontend/src/lib/demo.ts`,
    `frontend/src/components/site/DemoBar.tsx`,
    `frontend/src/components/site/DemoRecovery.tsx`.
  - Strip all `isMockMode`/`mockApi`/`mockSubscribe`/`MOCK-ADMIN` branches in
    `Admin.tsx`, `AdminRoom.tsx`, `Join.tsx`, `Play.tsx`,
    `lib/useAdminSnapshot.ts` (incl. its `isMockMode` re-export),
    `lib/useRealtime.ts`, `lib/api.ts` (`MOCK-ADMIN` guard).
  - Remove `ModeChip` from `PageHeader.tsx`; remove `DemoBar` from `Home`
    (including the `.demo-dock` wrapper), `Join`, `Play`, `Admin`,
    `AdminRoom`; remove `DemoRecovery` from all error surfaces.
  - Reword `auth.ts` "not configured" error (drops the "offline demo"
    reference); drop `VITE_MOCK` from `.env.example`; delete dead
    `.demo-bar`/`.mode-chip` CSS in `app.css` + `arcade.css`.
- Docs sync in the same step: `frontend/AGENTS.md` §5 (mock), SRS fallback
  row ("pre-recorded video + frontend mock mode" → video only), `Status.md`
  entry. PRD needs no change (already "no offline play"); `docs/DEMO.md`
  fallback is git-log/tests/SRS walkthrough — verify, change only if needed.

## Non-goals / anti-goals

- No change to the Cognito flow, scoring, contracts, backend, SAM, or CI.
- No visual redesign of sign-in beyond the toggle; no new dependencies.
- Failure mode is never a dead screen: with no backend/keys the user sees the
  existing configured/probe messaging, never a demo button.

## Constraints

- `npm run typecheck` + build clean, no new `any`; `vitest` green;
  `verify_no_leak.py` + `verify_logic.py` green.
- 360px wide, no horizontal overflow, ≥48px targets; admin-only visuals rule
  unchanged (rope/leaderboard stay out of player components).

## Approaches considered

- **Narrow (sign-in screen only):** rejected by owner — leaves a dead offline
  system behind that PRD says shouldn't exist.
- **Full removal (picked):** everything above goes; live-only frontend.
- Toggle implementation: tiny shared `PasswordInput` in `Admin.tsx`
  (recommended — one place, consistent a11y) vs inline per-field state;
  builder picks the smaller diff.

## Build (decided)

1. `Admin.tsx`: add password visibility + delete `enterDemo`, the
   "or run it offline" divider/button/note, `DemoBar`/`DemoRecovery` imports
   + usages, `mock`/`MOCK-ADMIN` branches (jwt init, session effects,
   `create()`), `setDemoMode` import.
2. `AdminRoom.tsx` / `Join.tsx` / `Play.tsx`: replace mock branches with
   direct `api.*` calls; drop `DemoBar`/`DemoRecovery` imports + usages.
3. `useAdminSnapshot.ts`: direct `api.adminSnapshot`; remove re-export.
4. `useRealtime.ts`: drop `isMockMode` early-`live` init, mock subscribe
   branch, and the mock polling carve-out.
5. `api.ts`: simplify `isAdminCall` (no `MOCK-ADMIN` exception).
6. `auth.ts`: reword unconfigured error to point at build config.
7. Delete the 4 files; `PageHeader.tsx` drops `ModeChip`; `Home.tsx` drops
   `DemoBar` + `.demo-dock`; CSS dead blocks removed; `.env.example` drops
   `VITE_MOCK`.
8. Docs: `frontend/AGENTS.md` §5, SRS fallback row, `Status.md` row.
9. Verify: `grep -r "isMockMode\|mockApi\|MOCK-ADMIN\|DemoBar\|DemoRecovery\|VITE_MOCK\|mock\", \"1\""` empty in `frontend/src` (+ `.env.example`);
   typecheck + build; backend tests; both verify scripts; 390px admin
   sign-in screenshot with toggle; live login smoke once owner supplies
   Cognito keys (visual toggle check + failed-login error path before that).

## Left to the builder

- `PasswordInput` component vs inline toggle state — smaller diff wins.
- Exact eye-button placement CSS (reuse `.field` pattern).
- Exact `auth.ts` rewording; exact SRS fallback-row wording.
