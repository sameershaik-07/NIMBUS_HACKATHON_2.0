# Host Auth Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add show/hide password toggles to host sign-in and fully remove the offline demo system from the frontend.

**Architecture:** Live-only frontend. One shared `PasswordInput` in `Admin.tsx` for all four password fields; mechanical deletion of 4 demo files plus every `isMockMode`/`mockApi`/`MOCK-ADMIN` branch, leaving direct `api.*` calls; docs synced in the final task.

**Tech Stack:** React 18 + Vite + TypeScript strict, lucide-react icons (`Eye`/`EyeOff` already used pattern: `ShieldCheck`, `ArrowRight`), no new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-13-host-auth-demo-removal-design.md`

## Global Constraints

- `npm run typecheck` + `npm run build` clean in `frontend/`; no new `any`.
- Backend `vitest` green; `python3 scripts/verify_no_leak.py` + `python3 scripts/verify_logic.py` green.
- 360px wide, no horizontal overflow, interactive targets ≥48px.
- Rope/leaderboard stay admin-only: no player import of `components/admin/*`.
- Work on branch `feat/host-auth-cleanup` cut from `main` in the `cosmic-engine` worktree; conventional commits; update `Status.md` with the change.

## Review Focus

- Stale `?mock=1` URL after upgrade must still show live login and hit the live API (no `URLSearchParams("mock")` handling remains) — pinned in Task 4.
- Stale `localStorage nimbus.demo.v1` + saved `MOCK-ADMIN` session must not grant console access (jwt init ignores `MOCK-ADMIN`) — pinned in Task 2.
- Unconfigured build (no Cognito client id) shows a config error pointing at build config, never a demo button — pinned in Task 2.
- Password toggle preserves value/autofill (`autoComplete`, `minLength`, `required` untouched; toggle never clears the field) — pinned in Task 1.
- Missing/expired admin JWT redirects to `/admin` sign-in with no mock bypass (session effects unconditional) — pinned in Task 3.

---

### Task 1: Password visibility toggle on host sign-in

**Files:**
- Modify: `frontend/src/pages/Admin.tsx`

**Interfaces:**
- Consumes: existing `authMode` union (`login | new-password | reset-request | reset-confirm`) and the four password states (`pass`, `newPass`, `confirmPass`, `resetCode` is not a password).
- Produces: `PasswordInput` (props: `id`, `value`, `onChange`, `autoComplete`, `label`, `placeholder?`, `minLength?`, `required?`, `disabled?`) exported locally in `Admin.tsx`, used by all password fields; per-field `show` state inside the component so toggles are independent.

- [ ] **Step 1: Add `PasswordInput` with `Eye`/`EyeOff` toggle wired to every password field (login `pass`, `newPass`, `confirmPass` in both modes)**

  Exact behavior: `type={show ? "text" : "password"}`, toggle button `type="button"`, `aria-pressed={show}`, `aria-label={show ? "Hide password" : "Show password"}`, all existing input props passed through unchanged.
- [ ] **Step 2: Run frontend typecheck**

  Run: `cd frontend && npm run typecheck`
  Expected: clean, no errors.
- [ ] **Step 3: Verify toggle preserves value and a11y props**

  Run: `grep -n "autoComplete\|minLength\|required" frontend/src/pages/Admin.tsx | head -20`
  Expected: each `PasswordInput` usage still carries its original `autoComplete` (`current-password` / `new-password`), `minLength={8}` where it existed, and `required`.
- [ ] **Step 4: Commit**

  ```bash
  git add frontend/src/pages/Admin.tsx
  git commit -m "feat: add show/hide password toggle to host sign in"
  ```

### Task 2: Strip demo from Admin sign-in, auth, and api layers

**Files:**
- Modify: `frontend/src/pages/Admin.tsx`, `frontend/src/lib/auth.ts`, `frontend/src/lib/api.ts`

**Interfaces:**
- Consumes: `PasswordInput` from Task 1; Cognito session helpers (`loadAdminJwt`, `getValidAdminJwt`, `saveAdminSession`) unchanged.
- Produces: live-only `Admin.tsx` sign-in (no `mock`, no `MOCK-ADMIN`, no `enterDemo`); `auth.ts` unconfigured error naming build config; `api.ts` `isAdminCall` without the `MOCK-ADMIN` exception.

- [ ] **Step 1: Remove demo entry and mock branches from `Admin.tsx`**

  Delete: `enterDemo`, the "or run it offline" divider + demo button + demo note, `DemoBar`/`DemoRecovery` imports and all three usages, `isMockMode`/`mockApi`/`setDemoMode` imports, `mock` branches in jwt init (`MOCK-ADMIN` guard), both session `useEffect`s (make them unconditional), and the `mockApi.createRoom` branch in `create()`. Remove now-unused `Sparkles` import iff unused.
- [ ] **Step 2: Reword `auth.ts` unconfigured error and simplify `api.ts` admin check**

  `cognitoRequest`: throw `Error("Admin sign-in is not configured in this build. Check the deployment's Cognito configuration.")`. `api.ts` `isAdminCall`: drop the `opts.auth !== "MOCK-ADMIN"` clause.
- [ ] **Step 3: Run typecheck and prove Admin is demo-free**

  Run: `cd frontend && npm run typecheck`
  Expected: clean.
  Run: `grep -rn "isMockMode\|mockApi\|MOCK-ADMIN\|DemoBar\|DemoRecovery\|setDemoMode" frontend/src/pages/Admin.tsx frontend/src/lib/auth.ts frontend/src/lib/api.ts`
  Expected: no output.
- [ ] **Step 4: Verify stale demo session cannot sign in**

  Read the `useState` jwt initializer: a stored `"MOCK-ADMIN"` token must resolve to `null` (live sign-in shown), with no `isMockMode()` condition remaining.
- [ ] **Step 5: Commit**

  ```bash
  git add frontend/src/pages/Admin.tsx frontend/src/lib/auth.ts frontend/src/lib/api.ts
  git commit -m "feat: remove demo login from host sign in and auth layers"
  ```

### Task 3: Strip demo branches from rooms, player flows, hooks, and header

**Files:**
- Modify: `frontend/src/pages/AdminRoom.tsx`, `frontend/src/pages/Join.tsx`, `frontend/src/pages/Play.tsx`, `frontend/src/lib/useAdminSnapshot.ts`, `frontend/src/lib/useRealtime.ts`, `frontend/src/components/site/PageHeader.tsx`, `frontend/src/pages/Home.tsx`

**Interfaces:**
- Consumes: live-only `api.*` and `loadAdminJwt`/`getValidAdminJwt`; `useAdminSnapshot(code)` returning only live snapshots (no `isMockMode` re-export).
- Produces: all screens calling `api.*` directly; `useRealtime` without mock branches; `PageHeader` without `ModeChip`; `Home` without `DemoBar`/`.demo-dock`.

- [ ] **Step 1: Make `useAdminSnapshot` and `useRealtime` live-only**

  `useAdminSnapshot.ts`: `refresh` calls `api.adminSnapshot` directly; delete the `mockApi`/`isMockMode` import and the `export { isMockMode }` line. `useRealtime.ts`: initial status from `isRealtimeConfigured()` only; delete the `mockSubscribe` branch; polling effect condition becomes `if (status === "live") return;`; update the safety-net comment to drop the BroadcastChannel sentence.
- [ ] **Step 2: Make `AdminRoom`, `Join`, `Play` live-only and drop banners**

  `AdminRoom.tsx`: jwt init from `loadAdminJwt() ?? ""`; both session effects unconditional; `useRealtime` always gets `{ jwt }`; `act()` calls `api.*` directly; delete `mockApi`/`isMockMode`/`DemoBar`/`DemoRecovery` imports and usages (banner + recovery + `addBots` block). `Join.tsx`: `api.roomInfo` / `api.join` directly; drop banner + recovery. `Play.tsx`: `api.state` / `api.submit` directly; drop banner + both recoveries. Fix `Play.tsx` lock-public fallback if it referenced `isMockMode` guards around lines 152/172.
- [ ] **Step 3: Drop `ModeChip` from `PageHeader` and `DemoBar` from `Home`**

  `PageHeader.tsx`: remove `ModeChip` import and element (keep `status` prop: `"live" | "polling" | null` — remove the `"demo"` display branch). `Home.tsx`: remove `DemoBar` import, the `.demo-dock` wrapper div, and its usage.
- [ ] **Step 4: Run typecheck and prove zero references**

  Run: `cd frontend && npm run typecheck`
  Expected: clean.
  Run: `grep -rn "isMockMode\|mockApi\|mockSubscribe\|MOCK-ADMIN\|DemoBar\|DemoRecovery\|ModeChip\|DemoButton\|startDemo\|stopDemo\|setDemoMode" frontend/src`
  Expected: no output (only `lib/mock.ts`, `lib/demo.ts`, `DemoBar.tsx`, `DemoRecovery.tsx` themselves may still match — they die in Task 4).
- [ ] **Step 5: Verify expired-session redirect has no mock bypass**

  Read both `AdminRoom` session effects: no `if (mock) return;` remains; missing token navigates to `/admin`.
- [ ] **Step 6: Commit**

  ```bash
  git add frontend/src/pages/AdminRoom.tsx frontend/src/pages/Join.tsx frontend/src/pages/Play.tsx frontend/src/lib/useAdminSnapshot.ts frontend/src/lib/useRealtime.ts frontend/src/components/site/PageHeader.tsx frontend/src/pages/Home.tsx
  git commit -m "feat: remove offline demo branches from rooms and player flows"
  ```

### Task 4: Delete demo files, dead CSS, and mock env

**Files:**
- Delete: `frontend/src/lib/mock.ts`, `frontend/src/lib/demo.ts`, `frontend/src/components/site/DemoBar.tsx`, `frontend/src/components/site/DemoRecovery.tsx`
- Modify: `frontend/.env.example`, `frontend/src/styles/app.css`, `frontend/src/styles/arcade.css`

**Interfaces:**
- Consumes: Tasks 1–3 (no importer of the four files may remain).
- Produces: tree with zero demo references; `.env.example` without `VITE_MOCK`.

- [ ] **Step 1: Delete the four files**

  Run: `git rm frontend/src/lib/mock.ts frontend/src/lib/demo.ts frontend/src/components/site/DemoBar.tsx frontend/src/components/site/DemoRecovery.tsx`
- [ ] **Step 2: Drop `VITE_MOCK` and dead CSS**

  `.env.example`: delete the `VITE_MOCK=false` line. `app.css`: delete `.demo-bar`, `.demo-bar-icon`, `.demo-bar-text`, `.demo-bar-text strong`, `.demo-bar-btn`, `.mode-chip` blocks (incl. the `@media` and `.admin-arena-page` overrides). `arcade.css`: delete the same set of blocks. Leave a note in the commit if any selector is shared with live UI (keep it).
- [ ] **Step 3: Prove the tree is demo-free and builds**

  Run: `grep -rn "isMockMode\|mockApi\|mockSubscribe\|MOCK-ADMIN\|DemoBar\|DemoRecovery\|ModeChip\|DemoButton\|startDemo\|stopDemo\|isDemoMode\|setDemoMode\|VITE_MOCK\|nimbus.demo.v1\|?mock" frontend/src frontend/.env.example`
  Expected: no output.
  Run: `cd frontend && npm run typecheck && npm run build`
  Expected: both clean.
- [ ] **Step 4: Verify stale `?mock=1` URLs fall through to live behavior**

  Confirm no `URLSearchParams(...).has("mock")` remains in `frontend/src` (covered by the Step 3 grep); loading `/admin?mock=1` renders the live sign-in.
- [ ] **Step 5: Commit**

  ```bash
  git add -A
  git commit -m "feat: delete offline demo system and dead styles"
  ```

### Task 5: Docs sync and full verification

**Files:**
- Modify: `frontend/AGENTS.md`, `docs/SRS.md`, `Status.md`
- Verify: `docs/DEMO.md` (change only if it references mock mode)

**Interfaces:**
- Consumes: Tasks 1–4 complete.
- Produces: docs consistent with a live-only frontend; all gates green.

- [ ] **Step 1: Sync docs**

  `frontend/AGENTS.md` §5: replace the `lib/mock.ts` bullet with local-dev-against-deployed-stack guidance (env from SAM outputs, `npm run dev` + `VITE_DEV_PROXY_TARGET`, real Cognito keys). `docs/SRS.md` fallback row: "Pre-recorded video + frontend mock mode" → "Pre-recorded video". `Status.md`: append a row for this change (branch, what was removed/added, verification). `docs/DEMO.md`: verify fallback section needs no change (it uses git log/tests/SRS walkthrough).
- [ ] **Step 2: Run the full gate suite**

  Run: `cd backend && npm run typecheck`, `cd backend && npm test`, `python3 scripts/verify_no_leak.py`, `python3 scripts/verify_logic.py`, `cd frontend && npm run typecheck && npm run build`
  Expected: all green.
- [ ] **Step 3: Visual check at 390px**

  Serve `frontend/dist`, screenshot `/admin` at 390×844: sign-in card shows password toggle, no demo button/divider, no horizontal overflow.
- [ ] **Step 4: Commit**

  ```bash
  git add frontend/AGENTS.md docs/SRS.md Status.md
  git commit -m "docs: sync live-only frontend after demo removal"
  ```
