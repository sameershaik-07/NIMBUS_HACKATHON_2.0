# NIMBUS Arena — Status Tracker

> **Rule:** update this file on every code change (new file, fix, or decision).
> When a change affects behavior/architecture, update `docs/PRD.md` / `docs/SRS.md` in the same step.
> Frontend work is **paused** per owner instruction — do not start `frontend/src/`.

**Region:** ap-south-1 · **Last updated:** 2026-12-07 · **Phase:** backend engine (Phase 0–1)

## Phase checklist

| Phase | Scope | State |
|---|---|---|
| 0 — Contract + skeleton | `shared/types.ts`, repo layout, docs | ✅ done |
| 1 — Backend engine | 10 Lambdas + libs + `template.yaml` | ✅ code done, ⚠️ needs `sam validate` + deploy |
| 2 — Backend support | samconfig, tests, CI, env example | ⬜ pending |
| 3 — AWS deploy | `sam build/deploy`, admin user, smoke test | ⬜ blocked — waiting on AWS credentials from owner |
| 4 — Load test + SLOs | 100→500 players, p95s in SRS §10 | ⬜ after deploy |
| 5 — Frontend | SPA (paused) | ⏸️ paused by owner |

## File inventory

Handlers: `createGame join getState adminGet start next lock finish submit schedulerLock` (10/10).
Libs: `dynamo responses identity store events scheduler finishGame`.
Contract: `shared/types.ts` + `backend/game_math.py`.
Infra: `backend/template.yaml`.

## Verification log

| Date | Check | Result |
|---|---|---|
| 2026-12-07 | `python3 scripts/verify_logic.py` | PASS |
| 2026-12-07 | `python3 scripts/verify_no_leak.py` | PASS |
| — | `npm run typecheck` / `vitest` | pending — no Node in this environment |

## Blocked / needs owner

1. AWS credentials for deployment (see `docs/AWS_ACCESS.md`).
2. Admin alert email, final `FrontendBaseUrl`, SAM artifact bucket name.
