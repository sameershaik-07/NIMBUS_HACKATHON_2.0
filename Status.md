# NIMBUS Arena — Status Tracker

> **Rule:** update this file on every code change (new file, fix, or decision).
> If the change affects behavior/architecture, update `docs/PRD.md` / `docs/SRS.md` in the same step.
> Frontend work is **paused** — do not start `frontend/src/` implementation.

**Region:** ap-south-1 · **Last updated:** 2026-12-08 · **Phase:** backend LIVE + frontend built & deployed to CDN (unpushed — zip for Chaitanya); API-key value copy pending

## Phase checklist

| Phase | Scope | State |
|---|---|---|
| 0 — Contract + skeleton | `shared/types.ts`, repo layout, docs | ✅ done |
| 1 — Backend engine | 10 Lambdas + libs + `template.yaml` | ✅ done |
| 2 — Backend support | samconfig, tests, CI, env example | ✅ done |
| 3 — AWS deploy | `sam build/deploy`, admin user, smoke test | ✅ LIVE 2026-12-08 — stack `nimbus-arena-dev` CREATE_COMPLETE, pass-2 CORS on SiteCDN, `arena-admin` user + play subscribe key created, both smokes PASS |
| 4 — Load test + SLOs | `load_test.py` at 100→500 players, p95s in SRS §10 | 🟡 script ready (ramp 100,300,500 + retry + p50/p95); 10-concurrent joins 10/10 live; full 500-run pending (needs admin Start orchestration) |
| 5 — Frontend | Doomsday Toy Arena SPA (video hero, fighter picker, phone arena, admin tabs, bank upload, collection, SFX/haptics) | ✅ built + verified headless (mock flows, 0 JS errors); in review (PR #46) — deploy to CDN after merge |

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

## Audit hardening (2026-12-08, full file re-read)

| # | Severity | File | Fix |
|---|---|---|---|
| 11 | 🔴 deploy | `backend/samconfig.toml` | Removed stale `ApiKeyExpiryDays` override (param no longer exists) |
| 12 | 🔴 deploy | `backend/template.yaml` | Added `iam:PassRole` on `SchedulerInvokeRole` to `StartFn`/`NextFn` (schedule creation was denied at runtime) |
| 13 | 🔴 deploy | `backend/template.yaml` | Added `NotificationEmail` parameter for the budget alarm (was hardcoded `admin@example.com`) |
| 14 | 🟠 logic | `backend/src/handlers/submit.ts` | Added `ttl` to both `A#` answer puts (rooms now fully expire in 24 h) |
| 15 | 🟠 logic | `shared/types.ts`, `game_math.py`, tests | Normalized rope: `(B−A)×4/pointsPerQuestion` so 1 correct = 4 units at any scoring rate |
| 16 | 🟠 logic | `shared/types.ts`, `finishGame.ts` | Stripped `teamAScore/teamBScore` from play-channel `GAME_OVER` (FR-105); admin channel keeps them |
| 17 | 🟠 logic | `shared/types.ts`, `adminGet.ts` | Admin snapshot now includes `correctOption` for the current question (host needs the key) |
| 18 | 🟠 logic | `submit.ts` | `lastScorerName` now carries the real scorer name (was `""`) |
| 19 | 🟠 logic | `submit.ts` | Race path re-reads `A#` to tell duplicate-submit from locked-under-us; both paths return `duplicate:true` with recorded score |
| 20 | 🟠 logic | `submit.ts` | Tug rejects submits from already-`finished` players (closes double-finish overcount) |
| 21 | 🟠 logic | `createGame.ts` | Rolls back `META` if bank writes fail (no orphan rooms) |
| 22 | 🟠 logic | `finish.ts` | Race-lost finish reports `{finished:true, raceLost:true}` instead of ambiguous `{finished:false}` |
| 23 | 🟠 logic | `join.ts` | SOLO-path cancel no longer misreports "Team full" |
| 24 | 🟡 scale | `store.ts` | New `listPlayers()` follows pagination (leaderboards no longer truncate past 1 MB) — used by `adminGet`, `lock`, `finishGame`, `start` |
| 25 | 🟡 scale | `lock.ts` | Timeout penalties run concurrently; Q-row fetch is a `GetCommand` |
| 26 | 🟡 scale | `start.ts` | Per-player order assignment runs concurrently with failure detection |
| 27 | 🟡 scale | `getState.ts` | Tug bank fetch chunks `BatchGet` at 100 keys (200-question banks work) |
| 28 | 📝 docs | PRD/SRS/AWS_ACCESS | Rope formula, API-key-via-CLI, `NotificationEmail`, integration-test honesty, §14 duplication, answer key on admin |

## GitHub contribution history

- Protected `main`; rebase-and-merge only; linear history; 1 approval required (review requested on every PR; owner admin bypass used when the teammate was unavailable).
- PR template, issue templates, CODEOWNERS, 12 labels, 5 milestones, 12 linked issues/PRs closed (0 open).
- Bootstrap commit + 12 merged PRs, each with atomic conventional commits.

## Verification log

| Date | Check | Result |
|---|---|---|
| 2026-12-08 | `test/load-ramp-smoke`: load ramp + join retry + smoke script | `py_compile` clean, `--help` exits 0 on both |
| 2026-12-08 | `feat/doomsday-arena`: video hero, fighters, 3D voxel crews, phone arena, tabs, bank upload, collection, SFX | typecheck + build clean, 3D chunk split intact, 390px + mock arena verified, 0 JS errors |
| 2026-12-08 | `fix/rope-play-channel`: play ROPE_UPDATE mirror + gate + FR-105 docs | typecheck clean, 10/10 vitest, both Python gates PASS |
| 2026-12-07 | `npm run typecheck` | CLEAN |
| 2026-12-07 | `npm run build` + `vitest run` | BUILD OK; 8/8 tests pass (pre-rope-normalization baseline) |
| 2026-12-07 | `python3 scripts/verify_logic.py` | PASS (spec 554/506 + 11 more) |
| 2026-12-07 | `python3 scripts/verify_no_leak.py` | PASS |
| 2026-12-07 | `sam validate --lint` | valid SAM Template |
| 2026-12-08 | New AWS identity verified: `sts get-caller-identity` OK → `AdministratorAccess` user (IDs redacted), region ap-south-1; S3/CFN/DDB/Lambda/AppSync/APIGW/Scheduler/Cognito/Budgets read probes all pass — no SCP deny; previous org creds discarded from shell |
| 2026-12-08 | Live deploy bugs fixed (first live traffic) | `if_not_exists` illegal in ConditionExpression → `attribute_not_exists OR <` (join); conditional ExpressionAttributeValues/Names (SOLO joins, start.ts projection); join write-conflict retry ×3; early-lock via in-process lock call (killed HttpApi circular dep); removed unused `@nimbus/shared` file-dep (SAM package fix); dropped `BankBucket` (YAGNI) + `DefaultAuthorizer: NONE` |
| 2026-12-08 | Backend LIVE + frontend deployed | stack CREATE_COMPLETE; quiz+tug smokes PASS; 10/10 concurrent joins; frontend typecheck+build clean, 390px + arena screenshots, 0 JS errors; site 200 on / and /join/:code |
| 2026-12-08 | Doomsday Toy Arena redesign (frontend PR #46) | video hero + WordsPullUp; fighter picker (10 original voxel toys); 3D arena crews + stress rope + dust; phone-side mini arena; quiz podium/countdown ring/score bug; admin tabs (arena/lobby/board), CSV/JSON bank upload + template; collection Shelf + blind-box pull + Golden Draw overlay; synth SFX + haptics; FR-105 updated (rope on phones too) |
| 2026-12-08 | Backend rope-mirror for phones (PR #42; deploy pending creds) | `PlayEvent.ROPE_UPDATE` (scores only, no answers); `submit.ts` + `finishGame.ts` mirror rope to play channel; `verify_no_leak.py` gate updated; typecheck + 10/10 vitest + both Python gates PASS; needs `sam build && sam deploy` + live smoke |
| 2026-12-07 | Provisioning probes (S3/CFN/DDB/Lambda/AppSync/APIGW/Scheduler/Cognito) | ALL DENIED by org SCP — deploy blocked, $0 spent |
| 2026-12-08 | Full file audit + hardening (28 fixes: PassRole, A# TTL, rope normalization, FR-105, pagination, doc sync) | typecheck clean, 10/10 vitest, both Python gates PASS, `sam validate --lint` valid |
| 2026-12-07 | OpenCode lean tooling final: 4 MCPs (aws-knowledge, aws-pricing, context7, playwright) + Superpowers + 4 skills. GitHub MCP dropped by owner decision → `gh` CLI instead (endpoint has no DCR; server env can't resolve `{env:}` headers). `opencode_console` is an internal built-in — not removable via config, cosmetic only. |
| 2026-12-07 | Design-tooling batch: hallmark + hairline (create/adopt) + unslop skills in `.agents/skills/` (shared via git); Astryx CLI global; Node 22.12.0 → 22.23.5 LTS (machine-level, satisfies Astryx ≥22.13). No `frontend/src` or dependency changes (pause respected). |
| 2026-12-07 | `21st` CLI installed globally; `21st login` handed to owner (browser callback can't complete from agent session) — run it in a terminal, then `21st whoami` to confirm; MCP wiring after auth. |
| 2026-12-07 | Owner logged in (`21st whoami` OK); `21st-dev` MCP wired via token from `~/.config/21st/auth.json` → global config, `opencode mcp list` = connected. Secret never printed or committed. |

## Blocked / needs owner

1. **Redeploy backend for the phone rope-mirror (needs AWS creds).** `shared/types.ts`,
   `submit.ts`, `finishGame.ts`, `verify_no_leak.py` changed and fully gated locally; run
   `sam build && sam deploy` (stack `nimbus-arena-dev`) + live quiz+tug smoke when keys are
   available. Until then, live phones show the arena only after refresh, not live rope.
2. **API-key value for player subscribe (5 min, console only).** `create-api-key` on Event APIs
   returns id/expiry but NOT the secret value (confirmed in boto3 docs) — copy it from
   AppSync console → `nimbus-arena-dev-events` → API keys → `nimbus-play-subscribe` → show value,
   then set `VITE_EVENT_API_KEY` and rebuild/re-sync frontend. Until then, live player realtime
   degrades to snapshot polling (reconnect path); admin (Cognito) realtime works now.
3. **Previous AWS account blocked by organization SCP (superseded).** Old credentials
   (`nimbus-deployer`, account `<aws-account-id>`) passed `sts get-caller-identity` but an
   explicit-deny SCP (`<org-scp-id>`, management account `<management-account-id>`) rejected every
   provisioning call. Those creds are discarded. A new `AdministratorAccess` identity was verified
   2026-12-08 with all read probes passing — use it for deploy. IDs stay redacted by policy.
4. **Frontend Doomsday redesign — in review (PR #46).** `frontend/` (Vite + React 18 +
   hand-rolled CSS tokens, no Tailwind) implements the video hero, fighter picker, phone-side
   mini arena, quiz podium/countdown/score bug, admin tabs, CSV/JSON bank upload, collection
   Shelf + blind-box pull + Golden Draw, synth SFX + haptics. Verified: `typecheck` + `build`
   clean, player-import grep gate clean, 390 px screenshots clean, CDP-driven mock admin + join
   flow (create → start → live canvas) with 0 JS errors.
5. **Voice pack pending (owner recordings).** Synth SFX bed ships now; organizer voice lines
   drop in later via the planned `voices.json` manifest with no code changes.
