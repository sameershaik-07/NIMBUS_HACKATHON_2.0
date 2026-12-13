# NIMBUS Arena — Status Tracker

> **Rule:** update this file on every code change (new file, fix, or decision).
> If the change affects behavior/architecture, update `docs/PRD.md` / `docs/SRS.md` in the same step.
> Frontend work is paused except for the Cognito admin-auth and admin-room visual updates explicitly requested by the owner on 2026-12-09.

**Region:** ap-south-1 · **Last updated:** 2026-12-12 · **Phase:** Cognito verified-email recovery, token revocation, and the updated admin-room visual theme are live. The admin Tug arena now renders the owner-supplied stadium art with sprite squads and a shared rope (2026-12-12). Other frontend work remains paused; AppSync client-key wiring and countdown `/lock-public` remain unverified. Broader backend updates remain separate from these frontend deployments. Tooling: 25 game-dev agent skills (Apache-2.0) added from `gamedev-skills/awesome-gamedev-agent-skills`.
**Region:** ap-south-1 · **Last updated:** 2026-12-12 · **Phase:** Cognito verified-email recovery, token revocation, and the updated admin-room visual theme are live. Other frontend work remains paused; AppSync client-key wiring and countdown `/lock-public` remain unverified. Broader backend updates remain separate from these frontend deployments. Tooling: 25 game-dev agent skills (Apache-2.0) added from `gamedev-skills/awesome-gamedev-agent-skills`.

## Phase checklist

| Phase | Scope | State |
|---|---|---|
| 0 — Contract + skeleton | `shared/types.ts`, repo layout, docs | ✅ done |
| 1 — Backend engine | 10 Lambdas + libs + `template.yaml` | ✅ done |
| 2 — Backend support | samconfig, tests, CI, env example | ✅ done |
| 3 — AWS deploy | SAM, backend services, smoke tests | ✅ LIVE 2026-12-09 — stack `nimbus-arena-dev` UPDATE_COMPLETE (64 resources); all ten handler paths and scheduler lock exercised in controlled flows |
| 4 — Load test + SLOs | `load_test.py` at 100→500 players, p95s in SRS §10 | 🟡 Smoke samples recorded; 500-player run and publish-to-receive measurements pending. Submit p95 target is not met. |
| 5 — Frontend | Client flows and AppSync subscription | 🟡 Cognito admin auth and admin-room theme deployed (2026-12-09); other frontend work remains paused. AppSync key wiring and countdown `/lock-public` call remain unverified. |

## Fixes applied during backend completion

| # | File | Fix |
|---|---|---|
| 53 | Frontend auth, `backend/template.yaml`, PRD/SRS | Added Cognito first-login password challenge, forgot/reset password UI, tab-scoped sessions, token refresh + one-time API retry, single-session revocation, verified-email recovery settings, and auth runbook. Auth-only CloudFormation change set applied (`UPDATE_COMPLETE`); frontend rebuilt with live stack config, synced to SiteBucket, and CloudFront invalidation completed. |
| 54 | `frontend/src/styles/app.css` | Restyled admin room to match the paper/ink/violet/gold home and admin theme, retaining a dark tug stage as the gameplay focal panel; checked lobby and live quiz at 1440 px and 360 px with no horizontal overflow; rebuilt, synced to SiteBucket, invalidated CloudFront, and confirmed the live room route returns 200 with the new CSS. |
| 55 | `frontend/src/components/admin/TugArena.tsx`, `frontend/src/styles/tug-stage.css`, `frontend/public/arena/` | Rebuilt the admin Tug of War arena on the owner-supplied stadium image as a DOM/CSS stage: 1–5 sprites per side, backmost anchor, READY/PULL/HEAVE/SLIP/WIN poses, one shared rope held at hand height and translated in pixel lockstep with `ropeOffset`, live scores inside the stadium's blank plates. Twelve mascot poses normalised to 480×559 WebP (white background removed) plus a 1800×254 rope crop. Player routes unchanged, so the rope stays admin-only. Verified at 1440/1280/390 px and through the full mock flow. |
| 56 | `frontend/src/pages/AdminRoom.tsx` | Finished tug rooms replace the live pull-progress line with a single `Final result is on the board` line, so the finale no longer reads `Finished 0 of 5 players` under the score cards. |
| 57 | `frontend/src/styles/tug-stage.css` | Removed the Team B sprite mirror: both art sets are already authored facing the centre (red looks right, blue looks left), so the flip turned blue away from the rope. Thinned the rope from `scaleY(0.62)` to `0.42`, leaving an ~8.6 px cord against 94 px players at 822 px, with the cord line still pinned to the hands (351 px vs 353 px). |
| 58 | `frontend/src/components/admin/TugRopeSvg.tsx`, `TugArena.tsx`, `tug-stage.css`, `art/Characters.tsx`, `public/arena/rope.webp` | Replaced the `rope.webp` image with a 24-point verlet SVG rope (Option A): threaded through each player's grip at the 52% hand line (cord 349 px vs hand 348 px at 812 px), sags at rest, snaps taut on HEAVE, single static frame under reduced-motion. Home hero uses an inline SVG braid; the PNG binary and preview harness are deleted. |
| 59 | `frontend/src/components/admin/TugRopeSvg.tsx`, `TugArena.tsx`, `tug-stage.css` | Red ribbon bow (knot + loops + notched tails) replaces the brown centre block, per the owner's reference. Fixed the end-game merge: front gap 6.8%→10.8% (A 44.6/B 55.4), world drag 6→3, and the winner now lunges past the line (+2%) instead of being planted — lead-pair centres 64→105 px apart, box overlap 58→0 px at the whistle; ribbon stays visible between them. |
| 60 | `frontend/src/components/admin/TugRopeSvg.tsx`, `TugArena.tsx` | Ribbon restyled as a slim pink 🎀 (loops, knot, short tails) that hugs the braid; rest position pinned to the exact rope midpoint (fractional index, was 28 units right of centre). On a win the cord now heaves through the grips until the ribbon crosses the winner's line (A: 131 px = rally line; B: 690 px vs scout line 686 px) — rope extended past the stage edges so the ends never show; reduced-motion renders the final crossed state. |
| 61 | `frontend/src/components/art/Characters.tsx`, `frontend/src/styles/app.css` | Team avatar circles showed half-cut heads (tight crops bleed past the frame: red right/bottom, blue left/bottom). Restored the original full-head circular badge art as the avatar files and dropped the CSS reframe hack — plain rendering, no layout or box changes. |
| 62 | `frontend/src/components/admin/TugRopeSvg.tsx`, `TugArena.tsx` | Ribbon heave is now progressive: the cord slips through the grips as the lead grows (fast follow), so the ribbon drifts toward the winning line all game (live 0–30: 411→534 px) and the whistle only needs a slow final glide across (534→655→684 px vs 686 px line, ~3.5 s). Reduced-motion static frame mirrors the same math. |
| 63 | `frontend/src/pages/Home.tsx`, `frontend/src/styles/app.css` | Home hero + tug game card: removed the detached rope strips and knot; new `PullRope` overlay threads the arena-style braid through both mascots' fists (small pink bow at centre), spacer divs keep the layout untouched. |
| 64 | `frontend/src/pages/Home.tsx`, `frontend/src/styles/app.css`, `frontend/public/teamA_6_win_card.webp` | Quiz game card: swapped the idle mascot for the jumping celebration art (tight portrait crop of the owner's `teamA_6_win.png`, height-sized with a card radius to sit on the dark panel). |
| 65 | `frontend/public/teamA_6_win_card.webp` | Cut the baked white background (corner flood-fill keeps the enclosed face/star/letter whites) and dropped the ground shadow so only the jumping mascot shows on the dark quiz card. |
| 66 | `frontend/src/pages/Home.tsx`, `frontend/public/teamA_7_standing.webp`, `frontend/public/teamB_7_standing.webp` | CTA mascots swapped to the owner's standing art (textured-grey backgrounds flood-filled to transparent, shadow kept, both normalised to 520x710). Note: the owner's upload names are swapped — the teamA file holds the blue mascot. |
| 67 | `frontend/src/pages/Home.tsx` | Home `PullRope`: slimmer natural braid sized to the gloves, marker restyled as a mini Rally headband (red band, gold stripe, side tails) after the pink bow read oversized. |
| 68 | `frontend/src/pages/Home.tsx`, `frontend/src/styles/app.css`, `frontend/public/hero-tug-duel.jpg` | Hero pull-scene replaced wholesale with the owner's duel illustration (full-bleed image, original kept in Downloads). |
| 69 | `frontend/src/pages/Home.tsx` | Removed the redundant hero wordmark + team-badge footer (the duel illustration carries its own logo and badges); hero is now just the artwork. |
| 70 | `frontend/src/pages/Home.tsx`, `frontend/src/styles/app.css`, `frontend/public/game-tug-duel.jpg` | Tug game-card visual replaced wholesale with the owner's pull illustration (full-bleed art, original kept in Downloads); removed the now-unused `PullRope` overlay component. |
| 71 | `frontend/src/styles/app.css` | Tug card art: dropped our extra corner radius — the illustration carries its own rounded frame, which was doubling up and clashing at the card corners. |
| 72 | `frontend/src/styles/app.css` | Tug card visual: art now fills the box edge-to-edge (padding removed, 2:1 aspect, absolute cover) instead of floating in padding. Verified desktop + 390 px, no overflow. |
| 73 | `frontend/src/pages/Home.tsx` | Footer copy rewritten as a production site (no hackathon references on the page). |
| 1 | `backend/template.yaml` (StartFn/NextFn) | `LOCK_FN_ARN` now points at `SchedulerLockFn`, not HTTP-shaped `LockFn` |
| 2 | `backend/template.yaml` (EventApi) | Added `AwsRegion` to Cognito config |
| 3 | `backend/src/handlers/schedulerLock.ts` | Removed dead imports/`void` block |
| 4 | `backend/package.json` | Fixed `@aws-sdk/client-scheduler` package name and `@types/aws-lambda` version |
| 5 | `backend/tsconfig.json` | Removed `rootDir` so `shared/types.ts` compiles into `dist/` |
| 6 | `backend/template.yaml` | All 10 handlers now point at `dist/backend/src/handlers/*` |
| 7 | `backend/src/lib/events.ts` | SigV4 imports and credential provider fixed |
| 8 | `backend/src/handlers/submit.ts` | Replaced bad `@ts-expect-error` with typed narrowing |
| 9 | `backend/template.yaml` | `Arch` → `Architectures`; API key moved to CLI creation |
| 10 | `.github/workflows/pr-check.yml` | Install `shared` before `backend`; enforce conventional PR titles with read-only pull-request token permission |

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

## Backend/AWS audit (2026-12-08, local review + read-only live account review)

| # | Severity | File(s) | Change / finding |
|---|---|---|---|
| 29 | 🔴 security | `lock.ts`, `shared/types.ts`, `backend/AGENTS.md`, SRS | Public callers can lock only after deadline/all-answered; room owner can force early lock; DynamoDB repeats the guard |
| 30 | 🔴 logic | `join.ts`, `identity.ts`, `start.ts`, `getState.ts` | Join transaction now requires `LOBBY`; secure Tug shuffle moves to join, removing the Start-time player-write race and up to 500 writes |
| 31 | 🟠 reliability | `createGame.ts`, `store.ts`, `getState.ts`, `start.ts` | Retry unprocessed batch requests; reject incomplete banks instead of returning partial success |
| 32 | 🟠 scale/logic | `shared/types.ts`, `lock.ts`, `adminGet.ts`, `getState.ts`, `finishGame.ts` | Derive quiz timeout time instead of 500 writes; serialize finish before reading final scores; expose effective final quiz time |
| 33 | 🟠 correctness | `store.ts`, handlers, `finishGame.ts` | Strong reads for identity/final score paths; enforce 24-hour expiry before TTL background deletion; keep final play result to one event per sequence |
| 34 | 🟡 observability | `backend/template.yaml` | Added structured API access logs, seven-day retention, throttles, and six CloudWatch alarms; updated legacy Lambda and AppSync log retention |
| 35 | 🟠 test tooling | `scripts/load_test.py`, `docs/SRS.md` | Ramp joins cumulatively before Start, then measures one answer burst; no longer answers each wave and invalidates later joins |
| 36 | 📝 security/docs | `docs/AWS_ACCESS.md`, `docs/BACKEND_AUDIT.md`, PRD/SRS | Remove long-lived-key-in-chat instructions; document static findings, live-review boundary, timer limitations, and open SLO gaps |
| 37 | 🟡 contract gate | `scripts/verify_no_leak.py` | Allow derived `ropeOffset` in `GAME_OVER` while still rejecting admin-only team scores |
| 38 | 🟠 reliability | `backend/src/lib/scheduler.ts`, `template.yaml` | One-time schedules self-delete, retry to an encrypted DLQ; five overdue schedules were removed after confirming none matched an active question |
| 39 | 🟠 latency | `backend/src/lib/earlyLock.ts`, `submit.ts`, `template.yaml` | Final answer queues idempotent scheduler-lock work asynchronously so lock/leaderboard publishes do not hold up the answer acknowledgement |
| 40 | 🟠 correctness | `backend/src/handlers/submit.ts` | Accepted answer replays return `duplicate:true` even after the question has locked |
| 41 | 🔴 deploy | `backend/package.json`, root/backend `AGENTS.md`, README | Build TypeScript before `sam build`; fixed the stale `dist/` deployment path that otherwise packages older handlers |
| 42 | 🔴 security | backend/shared package manifests and lockfiles | Upgraded Zod to 4.6.7 and Vitest to 5.1.2; backend `npm audit` now reports zero vulnerabilities |
| 43 | 🟠 scale | `backend/src/handlers/join.ts`, `scripts/load_test.py` | 100-player ramp exposed hot-META join conflicts; raised bounded retry to eight with exponential jitter and made the load script report failure status counts |
| 44 | 🟠 correctness/scale | `backend/src/handlers/submit.ts`, `scripts/load_test.py` | Ten-player answer burst exposed a canceled transaction being reported as `accepted:false`; submit now retries transient conflicts and the load test exits nonzero if any answers fail |
| 45 | 🟠 scale/SLO | `docs/SRS.md`, `docs/BACKEND_AUDIT.md` | 10-player test accepted all answers but submit p95 was 1,655 ms; 100-player ramp reached 72 joins before the regional Lambda concurrency limit of 10 caused HTTP 503s. Quota request to 1,000 remains open with AWS |
| 46 | 🔴 security | `.env`, `docs/BACKEND_AUDIT.md` | Reviewed CloudTrail activity for the exposed admin key, deactivated it, and removed its entries from root `.env`; no replacement key was created |

## Follow-up audit (2026-12-09, second pass)

| # | Severity | File(s) | Fix |
|---|---|---|---|
| 47 | 🔴 security | `backend/src/handlers/getState.ts` | Tug `/state` bank maps `Q#` rows to `{qId,text,options}`; the previous passthrough exposed `correctOption` and TTL to every player |
| 48 | 🔴 security | `backend/src/lib/events.ts` | Publish-skip logging records only channel + event type; payloads that can contain the post-lock key are never printed |
| 49 | 🔴 deploy | `backend/template.yaml` (JoinFn, SubmitFn) | Added `dynamodb:TransactWriteItems`; the least-privilege rewrite omitted it, so the next deploy would have failed every join and submit with AccessDenied |
| 50 | 🔴 logic | `submit.ts`, `lib/tugProgress.ts`, `start.ts`, `store.ts` | Tug finish race repaired with a consistent player re-read and conditional P# close + META increment; the scoring transaction no longer latches `finished`/`playersFinished` from a stale pre-read (one player can no longer count as two finishers); first-answer time now starts at room start, not join |
| 51 | 🟠 correctness | `backend/src/handlers/submit.ts` | Question lookup uses `ConsistentRead`; a just-created room can no longer reject a valid answer as "question not found" |
| 52 | 🔴 contract/security | `template.yaml`, `lock.ts`, `schedulerLock.ts`, SRS | `/lock` is now Cognito-owner-only and `/lock-public` carries the deadline/all-answered fallback; the answer key is read before the state change, and a 5xx now throws so EventBridge retries |
| 53 | 🟠 contract | `shared/types.ts` | `JoinRequestSchema` trims and uppercases room codes before length/alphabet checks (lowercase join links no longer 400) |
| 54 | 🟡 test tooling | `scripts/verify_no_leak.py`, handler tests | Gate ignores comments/test fixtures; new tests cover the `/state` leak, lock ordering, scheduler retry, and room-code normalization |
| 55 | 🟠 reliability | `backend/src/handlers/lock.ts` | An owner retry that finds the lock already committed republishes `QUESTION_LOCKED` + `LEADERBOARD_UPDATE` at a fresh `seq`; a same-seq replay would be dropped by clients already holding that snapshot. Public retries cannot trigger it, so the broadcast cannot be amplified anonymously |
| 56 | 🟠 reliability | `backend/src/handlers/schedulerLock.ts` | A scheduler retry that finds `QUESTION_RESULTS` now re-enters the lock handler with the owner identity, recovering a reveal lost to a post-commit Lambda crash |

**Live review:** deployed the explicitly authorized backend/IAM/observability changes and ran controlled API/Lambda/Scheduler flows in `ap-south-1`. The stack is `UPDATE_COMPLETE` with 64 resources and six alarms currently `OK`; findings and remaining limits are in [docs/BACKEND_AUDIT.md](docs/BACKEND_AUDIT.md). The exposed root `.env` administrator key is inactive and its entries have been removed; no replacement long-lived key was created.

## GitHub contribution history

- Protected `main`; rebase-and-merge only; linear history; 1 approval required (review requested on every PR; owner admin bypass used when the teammate was unavailable).
- PR template, issue templates, CODEOWNERS, 12 labels, 5 milestones, 12 linked issues/PRs closed (0 open).
- Bootstrap commit + 12 merged PRs, each with atomic conventional commits.

## Verification log

| Date | Check | Result |
|---|---|---|
| 2026-12-13 | Frontend auto-deploy on main push | `.github/workflows/deploy-frontend.yml` now triggers on `push: branches [main] paths [frontend/**, workflow]` + `workflow_dispatch`; added `concurrency: production-frontend` + `contents: read`. Backend deploy stays manual. Verified: YAML parses OK, `verify_no_leak.py` PASS. |
| 2026-12-12 | Verlet SVG rope (Option A, approved mock) | `TugRopeSvg` 24-point verlet chain inside `.tow-world`; grips at player centres (A 746−i·113, B 854+i·113, HAND_Y 688). Live room `8NWCRW` 2v2: cord through hands, 0 `rope.webp` requests, 0 console errors; finish drag + reduced-motion static frame verified; 390×844 no overflow (390=390). Frontend typecheck + build clean; backend 34/34; `verify_no_leak.py` + `verify_logic.py` PASS. |
| 2026-12-12 | Tug arena facing + rope scale | Confirmed from the source sheets that red and blue are both authored facing the centre; removed the `scaleX(-1)` on Team B (computed `transform: none`). Blue pull/ready/slip/win now lean inward and the jersey `B` reads normally. Rope `scaleY` reduced 0.62 → 0.42; at an 822 px stage the cord is ~8.6 px against 94 px players, cord line 351 px vs hand line 353 px. Verified live on `/admin/room/V9X874` with Playwright MCP: 4-player live stage and finish (red win/blue slip) render correctly; full page at 1440×900. Frontend typecheck + build clean; `verify_no_leak.py` PASS. |
| 2026-12-12 | Admin Tug arena on supplied stadium art | Rebuilt `TugArena` as a DOM/CSS stage over `frontend/public/arena/stadium.jpg`; 12 mascot poses normalised to 480×559 WebP (corner and interior white pockets flood-filled out), rope cropped to 1800×254. 1–5 players per side with backmost anchor; Team A = red art, Team B = blue art. Score overlays measured from the art (plates at 429–562 and 984–1117, y 234 on 1600×900); rope cord pinned to the mascots' 52% hand line. Playwright mock flow: create → 4 demo bots → start → 3 correct answers → A 10–0 → finish; READY/PULL/HEAVE/SLIP/WIN sampled at 0/650/900/1400 ms, winner hop renders, 0 broken images or console errors. 1440×900, 1280×720 and 390×844 show no horizontal overflow. Frontend typecheck + build clean; `verify_no_leak.py` + `verify_logic.py` PASS. |
| 2026-12-12 | PR title validation | Fixed `pr-check` rejecting the repository's `infra:` Conventional Commit type by explicitly allowing it alongside all of the action's existing default types. |
| 2026-12-12 | Game-dev agent skills bundle (tooling, no app code) | Added 25 skills from `gamedev-skills/awesome-gamedev-agent-skills` (Apache-2.0) to `.agents/skills/`: `router`, six web-engine skills (`threejs-*`, `phaser-*`, `pixijs-rendering`), fifteen disciplines (game-feel, game-ui-ux, create-game-assets, audio-design, camera-systems, save-systems, performance-optimization, …), plus `game-docs`, `game-jam`, `prototype-fast`. Engine-specific Godot/Unity/Unreal/Roblox/Ebitengine bundles deliberately excluded (project is React + three.js r187). `skills-lock.json` extended to 31 pinned entries; upstream `LICENSE`/`NOTICE` copied alongside. Verified: all 25 skill ids resolve in the skill listing; no `frontend/src`, backend, or dependency changes (pause respected). |
| 2026-12-09 | Live quiz E2E + NextFn IAM fix (deploy #3) | Live quiz room `2DQJHP`: played start-to-finish but `POST /games/{id}/next` on the last question returned 500. CloudWatch showed `NextFnRole` denied `dynamodb:Query` (`finishGame→listPlayers`); audit of all 9 function policies proved only NextFn lacked Query. One-line template fix, redeployed UPDATE_COMPLETE. Fresh live room `SY3MX5` in the desktop browser (CloudFront, polling fallback): join as LiveQuinn, answer Q1+Q2 in-page, owner lock/next via API, final `next` returned `{"finished":true}` (no 500), player finale `LiveQuinn Wins! (1010 pts)` + sticker unlock, 0 console errors. Temp user `e2e-quiz` deleted; `verify_no_leak.py` PASS. |
| 2026-12-09 | Live deploy + live E2E (deploy #2) | `sam build` clean; `sam deploy` UPDATE_COMPLETE. Smoke caught a real bug: RoomInfoFn `ImportModuleError` (stale `backend/dist` shipped without new `roomInfo.js`) — fixed by rebuilding (`tsc`) before `sam build`, redeployed green. Live API E2E on room `7CCMSA` (tug, 2 Qs): create, 2 joins (A+B), start (`seq` 3, shuffled order, bank with no `correctOption`), 2 correct submits (10 pts each), duplicate resubmit (`duplicate:true`, total unchanged), finish, finale `Team B Wins! (20 pts)`; `GET /rooms/{id}` 404-shape correct on unknown rooms. Frontend rebuilt with live env and synced to SiteBucket + CloudFront invalidation Completed; live join page renders mascots (320/600px decoded), live counts (1+1), no h-overflow. Test Cognito user `e2e-host` deleted; only `arena-admin` remains. Gates: backend typecheck clean, vitest 34/34, `verify_logic.py` + `verify_no_leak.py` PASS. Note: AppSync key values are console-only, so the web build ships without `VITE_EVENT_API_KEY` and uses the 2s snapshot fallback live. |
| 2026-12-09 | Frontend art-layout + haptics fix (fork session) | Fixed mascot blowout from a global `.character{width:100%}` colliding with per-screen sizes (re-scoped base rule, grid-placed tug teams with absolute rope overlay, winner art 50/50 flex). Tug E2E in demo room QKKJWM: join Blue as Ravi, start, 3 correct (42/5/Mercury), rope 0 to 12, finish Team B Wins (30 pts) plus sticker unlock; player saw only own score/questions/final. Quiz smoke H2T6EU: start, Q1 live with host-only key, lock, next to Q2 live. Playwright: home/admin/join/play, 0 h-overflow (sw 602 <= vw 617), 0 console errors after gating navigator.vibrate behind first user gesture. Frontend typecheck plus build clean; backend typecheck clean, vitest 34/34; verify_logic plus verify_no_leak PASS |
| 2026-12-09 | Frontend: every-button audit + PDF alignment (Discord-style rebuild follow-up) | Root cause of dead buttons = unreachable backend + undiscoverable `?mock=1`; added persistent one-click Demo mode (`nimbus.demo.v1`, LIVE/DEMO chip, offline banner, per-error recovery buttons). Rope removed from player phones per PDF/nimbus-rules (FR-105 + SRS synced). Fixed 2 real bugs: WinnerOverlay trapped Golden Draw button (now dismissible) and admin rope stuck at 0 on remount (snapshot backfill). Full UI-only sweep green: demo toggle, admin login/create/bank/upload/validate/presets, tug+quiz start/lock/next/finish, join, answers, shelf, golden draw; typecheck + build clean, `verify_no_leak.py` PASS, 0 console errors |
| 2026-12-08 | Local backend/AWS-template audit changes | backend typecheck/build clean; frontend typecheck clean (no frontend files changed); `npm test` 12/12; `verify_logic.py` PASS; `verify_no_leak.py` PASS; `sam validate --lint` + `sam build` pass; load-test script compiles and `--help` exits 0 |
| 2026-12-08 | Live AWS read-only audit | stack `UPDATE_COMPLETE` (44 resources); all 10 Lambdas active; AppSync auth matches publish-only IAM and subscribe rules; API Gateway had 6 5xx and max populated hourly p95 2,122.9 ms; one historical Start DynamoDB validation error (unused expression-name alias) in the same hour; five past one-shot schedules persist; access logs and alarms absent; no AWS mutations or endpoint invocations |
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
| 2026-12-09 | AWS/backend audit and deployment | stack UPDATE_COMPLETE (64 resources); all ten handlers exercised; scheduler auto-delete/retry/DLQ verified; five overdue schedules deleted; old Lambda/AppSync log groups set to seven days; six alarms and API access logs active |
| 2026-12-09 | Backend performance/security hardening | asynchronous all-answered lock; parallel Start/Next effects; duplicate replay after lock; Zod 4.6.7; Vitest 5.1.2; `npm audit` zero findings |
| 2026-12-09 | Verification | build/typecheck; 12/12 unit tests; `npm audit`; logic/no-leak gates; SAM validate/build; controlled Cognito/API/DynamoDB/AppSync/Scheduler flow pass |
| 2026-12-09 | Cognito admin auth | Frontend typecheck/build pass; SAM validate/build pass; isolated CloudFormation change set modified only AdminPool + AdminPoolClient, no replacements; stack `UPDATE_COMPLETE`; live pool shows `verified_email` + auto-verified email, client revocation enabled and refresh flow active; one provisioned admin has a verified email; CloudFront site 200 and deployed bundle contains expected client ID + reset UI. Did not attempt sign-in/reset with owner credentials. |
| 2026-12-09 | Admin room visual theme | Local demo review at 1440 px and 360 px; paper/ink/violet/gold surfaces match admin/home, active quiz and lobby reviewed; document/body scroll width equal viewport at 360 px; frontend typecheck/build clean; SiteBucket sync + CloudFront invalidation Completed; live `/admin/room/9R8ZGX` route 200 and updated CSS verified. |
| 2026-12-09 | Latency sample | warm submit 869 ms client-side; one API integration 403 ms; eight warm state reads p50 468 ms / p95 787 ms; cold submit 1.956 s. Diagnostic only; submit SLO is unmet and 500-player run is pending |
| 2026-12-09 | Frontend Discord-style rebuild (owner lifted pause) | `DESIGN.md` via getdesign; Discord art/Lottie in `frontend/public/discord/`; new `tokens.css`/`arcade.css`, `SiteNav` hover mega-menus, Lottie hero, marquee/game/steps/stats/CTA/footer; re-themed Join/Play/Admin(+Room); deleted dead `doomsday.css`; favicon added; typecheck+build clean; `verify_no_leak.py` PASS; desktop nav-open + 390px join/play/admin-room screenshots, mock quiz answer flow (Correct +532), 0 console errors |
| 2026-12-09 | Concurrency check | 10 players / 8 workers: 10/10 joined and answered, submit p50 1,319 ms / p95 1,655 ms. 100 players / 25 workers: 72 joined; remaining requests received 503 at Lambda concurrency limit 10. Quota request for 1,000 is `CASE_OPENED` |
| 2026-12-09 | Credential response | CloudTrail showed 655 events on 2026-12-08 from Boto3/AWS CLI user-agent families, with no authentication failures; failed calls were discovery/validation and already-absent schedule deletes. Exposed key deactivated and `.env` entries removed |
| 2026-12-09 | Second-pass audit (local) | typecheck + build clean; 29/29 vitest; `verify_logic.py` + `verify_no_leak.py` PASS; `sam validate --lint` + `sam build` pass. Live deploy/load re-run blocked: root `.env` is empty and the cached AWS key is inactive |
| 2026-12-09 | Credential check | Previous supplied access key had been rejected by STS; a valid local AWS CLI identity was subsequently configured and verified with `sts get-caller-identity` for the dev stack account. Credential material remains local. |
| 2026-12-07 | OpenCode lean tooling final: 4 MCPs (aws-knowledge, aws-pricing, context7, playwright) + Superpowers + 4 skills. GitHub MCP dropped by owner decision → `gh` CLI instead (endpoint has no DCR; server env can't resolve `{env:}` headers). `opencode_console` is an internal built-in — not removable via config, cosmetic only. |
| 2026-12-07 | Design-tooling batch: hallmark + hairline (create/adopt) + unslop skills in `.agents/skills/` (shared via git); Astryx CLI global; Node 22.12.0 → 22.23.5 LTS (machine-level, satisfies Astryx ≥22.13). No `frontend/src` or dependency changes (pause respected). |
| 2026-12-07 | `21st` CLI installed globally; `21st login` handed to owner (browser callback can't complete from agent session) — run it in a terminal, then `21st whoami` to confirm; MCP wiring after auth. |
| 2026-12-07 | Owner logged in (`21st whoami` OK); `21st-dev` MCP wired via token from `~/.config/21st/auth.json` → global config, `opencode mcp list` = connected. Secret never printed or committed. |
| 2026-12-13 | Host sign-in password toggle + full demo removal (`feat/host-auth-cleanup`) | `PasswordInput` with Eye/EyeOff toggle (aria-pressed, pass-through autocomplete/minLength/required) on all four host password fields; deleted `mock.ts`, `demo.ts`, `DemoBar`, `DemoRecovery` and every `isMockMode`/`mockApi`/`MOCK-ADMIN` branch (Admin, AdminRoom, Join, Play, hooks, `api.ts`); dropped `ModeChip`, `?mock` handling, `VITE_MOCK`, dead demo CSS; `SRS.md` fallback row + `frontend/AGENTS.md` §5 synced. Frontend typecheck + build clean; live-login smoke pending owner Cognito keys. |

## Open items

**Blocking:** 100-player/500-player performance verification remains pending because the regional Lambda concurrency quota is 10. A valid local AWS CLI identity is now available; keep credentials local and out of chat/repository files.

1. **Alarm delivery:** replace the example `NotificationEmail` with an owner-controlled alert recipient; CloudWatch alarms currently have no notification actions.
2. **Load/SLO and quota:** AWS has not yet approved the concurrency increase from 10 to 1,000. After approval, deploy the second-pass fixes, rerun 100–500 player waves and measure publish-to-receive; current submit p95 target is not met.
3. **Remaining frontend integration:** AppSync subscribe-key wiring and countdown `/lock-public` call remain unverified; the owner authorized Cognito admin auth and the admin-room theme only, so other frontend changes remain paused.
4. **Event sequencing:** concurrent transactional submit/join writes can reuse a read-after-write `seq`; use a durable outbox/ordered publisher before claiming lossless delivery.
5. **Security/recovery decisions:** Cognito MFA is off; DynamoDB PITR and S3 versioning are off. Game rows currently expire after 24 hours.
