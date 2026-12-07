# NIMBUS Arena — Status Tracker

> **Rule:** update this file on every code change (new file, fix, or decision).
> If the change affects behavior/architecture, update `docs/PRD.md` / `docs/SRS.md` in the same step.
> Frontend work is **paused** — do not start `frontend/src/` implementation.

**Region:** ap-south-1 · **Last updated:** 2026-12-07 · **Phase:** backend + GitHub history complete; AWS deploy blocked; OpenCode lean tooling installed

## Phase checklist

| Phase | Scope | State |
|---|---|---|
| 0 — Contract + skeleton | `shared/types.ts`, repo layout, docs | ✅ done |
| 1 — Backend engine | 10 Lambdas + libs + `template.yaml` | ✅ done |
| 2 — Backend support | samconfig, tests, CI, env example | ✅ done |
| 3 — AWS deploy | `sam build/deploy`, admin user, smoke test | 🛑 BLOCKED — org SCP denies all provisioning APIs (see §Blocked) |
| 4 — Load test + SLOs | `load_test.py` at 100→500 players, p95s in SRS §10 | ⬜ after deploy |
| 5 — Frontend | SPA (explicitly paused) | ⏸️ paused by owner |

## Fixes applied during backend completion

| # | File | Fix |
|---|---|---|
| 1 | `backend/template.yaml` (StartFn/NextFn) | `LOCK_FN_ARN` now points at `SchedulerLockFn`, not HTTP-shaped `LockFn` |
| 2 | `backend/template.yaml` (EventApi) | Added `AwsRegion` to Cognito config |
| 3 | `backend/src/handlers/schedulerLock.ts` | Removed dead imports/`void` block |
| 4 | `backend/package.json` | Fixed `@aws-sdk/client-scheduler` package name and `@types/aws-lambda` version |
| 5 | `backend/tsconfig.json` | Removed `rootDir` so `shared/types.ts` compiles into `dist/` |
| 6 | `backend/template.yaml` | All 10 handlers now point at `dist/backend/src/handlers/*` |
| 7 | `backend/src/lib/events.ts` | SigV4 imports and credential provider fixed |
| 8 | `backend/src/handlers/submit.ts` | Replaced bad `@ts-expect-error` with typed narrowing |
| 9 | `backend/template.yaml` | `Arch` → `Architectures`; API key moved to CLI creation |
| 10 | `.github/workflows/pr-check.yml` | Install `shared` before `backend`; enforce conventional PR titles |

## GitHub contribution history

- Protected `main`; rebase-and-merge only; linear history; 1 approval required (review requested on every PR; owner admin bypass used when the teammate was unavailable).
- PR template, issue templates, CODEOWNERS, 12 labels, 5 milestones, 9 linked issues.
- Bootstrap commit + 9 feature PRs, each with atomic conventional commits.

## Verification log

| Date | Check | Result |
|---|---|---|
| 2026-12-07 | `npm run typecheck` | CLEAN |
| 2026-12-07 | `npm run build` + `vitest run` | BUILD OK; 8/8 tests pass |
| 2026-12-07 | `python3 scripts/verify_logic.py` | PASS (spec 554/506 + 11 more) |
| 2026-12-07 | `python3 scripts/verify_no_leak.py` | PASS |
| 2026-12-07 | `sam validate --lint` | valid SAM Template |
| 2026-12-07 | `aws sts get-caller-identity` | OK → `nimbus-deployer`, region ap-south-1 |
| 2026-12-07 | Provisioning probes (S3/CFN/DDB/Lambda/AppSync/APIGW/Scheduler/Cognito) | ALL DENIED by org SCP — deploy blocked, $0 spent |
| 2026-12-07 | OpenCode lean tooling final: 4 MCPs (aws-knowledge, aws-pricing, context7, playwright) + Superpowers + 4 skills. GitHub MCP dropped by owner decision → `gh` CLI instead (endpoint has no DCR; server env can't resolve `{env:}` headers). `opencode_console` is an internal built-in — not removable via config, cosmetic only. |
| 2026-12-07 | Design-tooling batch: hallmark + hairline (create/adopt) + unslop skills in `.agents/skills/` (shared via git); Astryx CLI global; Node 22.12.0 → 22.23.5 LTS (machine-level, satisfies Astryx ≥22.13). No `frontend/src` or dependency changes (pause respected). |
| 2026-12-07 | `21st` CLI installed globally; `21st login` handed to owner (browser callback can't complete from agent session) — run it in a terminal, then `21st whoami` to confirm; MCP wiring after auth. |
| 2026-12-07 | Owner logged in (`21st whoami` OK); `21st-dev` MCP wired via token from `~/.config/21st/auth.json` → global config, `opencode mcp list` = connected. Secret never printed or committed. |

## Blocked / needs owner

1. **AWS account blocked by organization SCP.** Credentials worked (`sts get-caller-identity` →
   `nimbus-deployer`, account `<aws-account-id>`), but an explicit-deny Service Control Policy
   (`<org-scp-id>`, management account `<management-account-id>`) rejects every provisioning
   call tested. `AdministratorAccess` cannot override an explicit deny; no CLI or console
   workaround exists. Options: org owner relaxes the SCP, or deploy from a personal free-tier
   account (≤$200 credits cover this project). No resources were created, so cost = $0.
2. **Inputs for deploy:** admin alert email (replaces `admin@example.com`), final
   `FrontendBaseUrl`, SAM artifact bucket name.
3. **Frontend** remains paused until the owner lifts the pause.
