# Integration Audit Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the 2026-12-13 full-stack audit findings (all Critical + Important) into a verified green, integrated tree.

**Architecture:** Fixes stay inside the existing shape: Lambda is the sole AppSync publisher, REST stays on HTTP API + Lambda, `shared/types.ts` remains the single contract, one DynamoDB table with conditional writes, and the SPA stays subscribe-only with snapshot repair. No new services, GSIs, or client publishing.

**Tech Stack:** TypeScript strict (Node 22 / SAM), React 18 + Vite, zod 4, vitest, AppSync Events, DynamoDB, GitHub Actions.

**Spec:** `AGENTS.md`, `backend/AGENTS.md`, `frontend/AGENTS.md`, `docs/PRD.md`, `docs/SRS.md`, `.opencode/skills/nimbus-rules/SKILL.md`, and the audit report delivered in-session (this plan argues from them).

## Global Constraints

- Never send `correctOption` to a play channel before lock; use `toPublicQuestion()`; never hand-build a player payload.
- Clients never publish; publish auth IAM-only on both namespaces; play subscribe = key/Cognito, admin subscribe = Cognito-only.
- Every broadcast carries monotonic `seq` from an atomic `ADD seq :1`; clients apply `GET /state` first, then drop `seq <= snapshot.seq`.
- All timestamps server-side; speed scoring uses `requestContext.timeEpoch`.
- Exactly-once scoring via `Put A#… condition attribute_not_exists` inside the scoring transaction.
- Room code = gameId (`^[A-Z2-9]{6}$`); no lookup tables, no GSIs.
- `Q#` questions / `A#` answers separate from META (400 KB limit).
- TypeScript strict, no `any`, zod at every network boundary; `responses.ts` helpers; 7-day log retention; 360 px mobile, ≥48 px targets, no h-scroll.
- Rope/full leaderboard/winner animation are admin-only; quiz scoring = 500 + proportional time bonus; tiebreaker = lower total answer time.
- Conventional commits on `fix/<slug>`; `Status.md` updated on every code change; PRD/SRS synced on behavior/architecture changes.

## Review Focus

1. A `data` frame whose `event` is an array of stringified envelopes → `onEvent` fires once per envelope, in order, with dedupe; **test**: `frontend/src/lib/events.test.ts` (Task 2).
2. A `subscribe_error`/403 or a socket that dies before `connection_ack` → status becomes `offline` and polling continues; **test**: Task 2 contract test.
3. A `/join` from the same device after a deploy with correct IAM → `resumed: true` and no count bump; **test**: `backend/src/handlers/join.test.ts` (Task 1) + live smoke note.
4. A `shared/types.ts` change → `pr-check` typechecks frontend AND backend, and `deploy-frontend` runs; **test**: CI config assertion in Task 4.
5. A malformed event/snapshot payload → ignored with a generic error, never a render crash; **test**: `frontend/src/lib/events.test.ts` + `api.test.ts` (Task 6).

---

### Task 1: IAM + seat-pin reliability (C1, C5)

**Files:** `backend/template.yaml:223-233,273-277`, `backend/src/handlers/join.ts`, `backend/src/handlers/getState.ts`, `backend/src/lib/store.ts`, `backend/src/lib/dynamo.ts`, `backend/src/handlers/join.test.ts`, `backend/src/handlers/getState.test.ts`, `docs/SRS.md §3`.

- [ ] Add `dynamodb:Query` to JoinFn and `dynamodb:UpdateItem` to GetStateFn; add a CI-checkable IAM test asserting every SDK command class used by a handler has its IAM action.
- [ ] Make `join.ts` device lookup failure loud (500) instead of degrading to a fresh join; fix `lastIp` undefined on resume; add atomic nickname reservation (`N#`) inside the join transaction with a new SRS §3 access pattern.
- [ ] Run `npm test` + `sam validate --lint`; commit `fix: restore seat-pin IAM and atomic nickname reservation`.

### Task 2: Realtime client correctness (C2)

**Files:** `frontend/src/lib/events.ts`, `frontend/src/lib/useRealtime.ts`, `frontend/src/lib/config.ts`, `frontend/src/lib/events.test.ts`, `frontend/package.json`, `frontend/vitest.config.ts`.

- [ ] Add a failing vitest that feeds `{"type":"data","id":…,"event":["{\"seq\":1,…}"]}` and asserts `onEvent` + `subscribe` only after `connection_ack` + `subscribe_error` → `offline`.
- [ ] Implement array decoding, `connection_ack`-gated subscribe, `subscribe_error`/`broadcast_error`/403 auth handling, seq-gap `onGap`, and endpoint-only `isRealtimeConfigured()`.
- [ ] Run frontend tests/typecheck/build; commit `fix: decode AppSync data frames and gate subscribe on connection_ack`.

### Task 3: Snapshot-first + room identity + harnesses (C3)

**Files:** `frontend/src/lib/useRealtime.ts`, `frontend/src/App.tsx`, `scripts/smoke_test.py`, `scripts/load_test.py`, `scripts/verify_logic.py`.

- [ ] Await snapshot before subscribing, keep a slow poll while live, key routes by `roomCode`.
- [ ] Add per-bot `deviceId` + `x-device-id` to both Python harnesses; add a contract assertion script so schema drift fails fast.
- [ ] Run PyTorch-free gates + `python3 -m py_compile`; commit `fix: snapshot-first realtime, keyed routes and device-aware harnesses`.

### Task 4: CI/CD gates (C4)

**Files:** `.github/workflows/pr-check.yml`, `.github/workflows/deploy-backend.yml`, `.github/workflows/deploy-frontend.yml`.

- [ ] Add frontend `npm ci` + `npm run typecheck`, `test` PR-title type, `shared/**` to frontend deploy paths, remove dispatch default, add shared `production` concurrency + main-only guard.
- [ ] Commit `ci: enforce frontend typecheck and serialize production deploys`.

### Task 5: Backend robustness

**Files:** `backend/src/handlers/lock.ts`, `backend/src/lib/events.ts`, `backend/src/lib/scheduler.ts`, `backend/src/handlers/schedulerLock.ts`, `backend/src/handlers/submit.ts`, `backend/src/handlers/join.ts`, `backend/src/lib/finishGame.ts`, `backend/src/handlers/getState.ts`, `shared/types.ts`, plus tests.

- [ ] Public `/lock-public` no longer returns full leaderboard; publish fetch timeout; scheduler rounds deadline up and ignores duplicate-name conflicts; `schedulerLock` retries "still active"; unique publish seq (atomic allocator) on join/submit; `quizQuestionsPresented()` helper; shared response types; finish idempotency.
- [ ] Run backend gates; commit `fix: harden lock, scheduler, publish seq and shared responses`.

### Task 6: Frontend integration + dependency hygiene

**Files:** `frontend/src/pages/Join.tsx`, `frontend/src/pages/Play.tsx`, `frontend/src/pages/Admin.tsx`, `frontend/src/components/admin/QuizBoard.tsx`, `frontend/src/lib/api.ts`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/vite.config.ts`, `frontend/.env.example`, shared zod schemas.

- [ ] Correct 409 copy, poll lobby counts, disable full team, retry `/lock-public` until results, remove team scoreline from phones, reject partial CSV banks, show full leaderboard, validate inbound payloads with zod, align frontend zod to 4.6.7 and upgrade react-router-dom to a patched major if the build stays green, disable sourcemaps.
- [ ] Remove confirmed-unreferenced dead files/deps; run typecheck/build/audit; commit `fix: align player/admin flows with the shared contract`.

### Task 7: IaC completion

**Files:** `backend/template.yaml`, `backend/samconfig.toml`, `scripts/provision_aws.py`, `backend/.env.example`.

- [ ] `RoomInfoLogGroup` + AppSync log group with 7-day retention, `PriceClass_200`, SNS topic + `AlarmActions` on six alarms, `AWS::AppSync::ApiKey` + output if CFN supports Events APIs, scoped `appsync:EventPublish`, `Compress: true`; fix `provision_aws.py` email_verified/region/invalidation.
- [ ] `sam validate --lint` + `sam build` (local only, no deploy); commit `infra: complete log retention, alarms and CDN config`.

### Task 8: Gate and docs truthfulness

**Files:** `scripts/verify_no_leak.py`, `scripts/verify_logic.py`, `backend/game_math.py`, `AGENTS.md`, `docs/PRD.md`, `docs/SRS.md`, `README.md`, `Status.md`, `CHANGELOG.md`, `frontend/AGENTS.md`.

- [ ] Repair vacuous no-leak check; add half-second cases and fix Python rounding; sync all stale counts/runbook/endpoint claims; add `Status.md` verification-log entry for this remediation.
- [ ] Run **all** gates (typecheck ×2, vitest, frontend tests, builds, audits, `verify_logic.py`, `verify_no_leak.py`, `verify_rope_finish.py`, `sam validate --lint`, `sam build`); commit `docs: sync specs and verification gates with the audited tree`.

### Task 9: PR

- [x] Pushed `fix/integration-audit-green`, opened PR #104 with description + evidence, independent reviewer seat run (verdict: With fixes — 1 Important + 5 minors, all addressed: single `allocateSeq` + unified response `seq`, `RoomInfoLogGroup` + adoption step, `api.test.ts`, decoupled lock-public retry, `seq.test.ts` correction). Leave merge to the owner after live deploy verification (branch protection requires `verify`).

## Pre-merge checklist for the owner (deploy verification)

1. Delete the Lambda-created room-info log group: `aws logs delete-log-group --log-group-name "/nimbus/nimbus-arena-dev/lambda/room-info" --region ap-south-1` — then merge immediately so the auto-deploy creates it CFN-managed (SRS §13 step 7; safe rollback on "already exists").
2. After deploy: live smoke (quiz + tug) incl. same-device rejoin asserting `resumed:true`; confirm realtime frames flow on a real socket; confirm the alarm SNS topic has a confirmed subscription.
3. Optional: set `vars.NOTIFICATION_EMAIL` so alarms + budget notify a real inbox.
