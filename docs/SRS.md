# NIMBUS Arena — Software Requirements Specification (SRS)

**Version:** 1.0 · **Region:** ap-south-1 (default) · **IaC:** `backend/template.yaml` (AWS SAM)
Companion docs: `docs/PRD.md` (what), `AGENTS.md` (+ `backend/`, `frontend/`) (how to work).

---

## 1. Architecture

### 1.1 Diagram

```
 PLAYERS (mobile)                         ADMIN (laptop → projector)
  • POST /join, /submit                    • Cognito login (JWT)
  • GET  /state (resume)                   • POST /games /start /next /lock /finish
  • WSS sub /play/{id}  (API key)          • WSS sub /admin/{id} (Cognito)
        │                    │                        │                    │
        ▼                    ▼                        ▼                    ▼
 ┌──────────────────────────────┐        ┌──────────────────────────────────────┐
 │  API Gateway HTTP API (v2)   │        │  Cognito User Pool (admin-only)      │
 │  JWT authorizer on /games/*  │        │  -> HTTP API JWT authorizer          │
 └───────────────┬──────────────┘        └──────────────────┬───────────────────┘
                 └────────────────────┬─────────────────────┘
                                      ▼
                     ┌──────────────────────────────────┐
                     │  Lambda (Node 22, arm64)        │
                     │  create/join/state/adminGet      │
                     │  start/next/lock/finish/submit   │
                     └───┬──────────────┬───────────────┘
                         │              │ SigV4 POST /event (IAM)
                         ▼              ▼
        ┌──────────────────────┐   ┌─────────────────────────────────┐
        │ DynamoDB (1 table)   │   │ AppSync Events, NO handlers     │
        │ GAME#id / META,Q#,P# │   │ ns play  /play/{id}  (sub: key+  │
        │        ,A# · TTL 24h  │   │   cognito; pub: IAM only)       │
        └──────────────────────┘   │ ns admin /admin/{id} (sub:       │
                         ▲         │   cognito only; pub: IAM only)  │
        ┌────────────────┴───────────────┐
        │ EventBridge Scheduler (1-shot) │ → schedulerLock → lock logic
        └────────────────────────────────┘
   Static SPA: S3 → CloudFront · Alarms: AWS Budgets ($1). No bank-archive bucket:
   per-question Q# items already solved the old 400 KB META limit, so the S3
   archive is YAGNI for v1 (revisit only if organizers ask for a persistent library).
```

### 1.2 Key design decision (ADR-1): Event API is broadcast-only

The original draft used `APPSYNC_JS` channel handlers for scoring. That was dropped because an `onPublish`
handler **can only return events to its own channel** — there is no cross-channel fan-out without a data-source
hop (Lambda/HTTP/EventBridge). Since scoring already needs Lambda (atomic transactions, crypto token checks,
scheduler), handlers added risk with zero benefit. **Players and admins never publish; Lambda is the sole
publisher over HTTPS with IAM.** Namespace auth modes (set in CloudFormation, no JS) provide the isolation.

### 1.3 ADR log

| ADR | Decision | Why |
|---|---|---|
| ADR-1 | AppSync Events broadcast-only, no handlers | §1.2; keeps every benefit, deletes the riskiest part |
| ADR-2 | All client→server traffic over API Gateway HTTP + Lambda | Definitive acks, easy retries, `requestContext.timeEpoch` arrival timestamps (cold-start-immune scoring) |
| ADR-3 | Frontend on S3 + CloudFront (not Amplify Hosting) | Amplify Basic **pauses delivery** at allowance; S3+CF has no pause, Indian edges, +1 bonus service |
| ADR-4 | Region ap-south-1 default | Full service coverage; ap-south-2 only if the 15-min service check passes |
| ADR-5 | Single-table DynamoDB, room code = `gameId` | No GSI, no code lookup; questions as separate items (400 KB limit); answers as `A#` items (idempotency + audit) |

---

## 2. Stack (pinned at implementation)

| Layer | Choice |
|---|---|
| Contract | `shared/types.ts` + `zod@3` (imported by both ends; schemas reused for runtime validation) |
| Backend | TypeScript 5.5, Node 22 LTS, arm64; AWS SDK v3 modular clients; `vitest` for unit tests |
| Realtime | AWS AppSync Events (API + 2 namespaces; player subscribe key created post-deploy via CLI — CloudFormation cannot return the key value) |
| Compute | 10 Lambda functions (`createGame join getState adminGet start next lock finish submit schedulerLock`) |
| API | API Gateway HTTP API v2 + Cognito JWT authorizer; player routes public + token-checked in code |
| DB | DynamoDB on-demand, 1 table, TTL `ttl` = now+24 h |
| Timers | EventBridge Scheduler one-shot per question (`schedulerLock` target) + idempotent `lock` |
| Auth | Cognito User Pool (admin-only creation, no SES dependency) |
| Hosting/storage | S3 (site only — no bank-archive bucket; banks live as `Q#` items) + CloudFront (OAC, SPA fallback); GitHub Actions deploy (backend live, frontend workflow planned) |
| IaC | AWS SAM (`backend/template.yaml`, defaults in `backend/samconfig.toml`); logs 7-day retention; $1 Budget alarm |

---

## 3. Data model — one table `NimbusArena`

PK = `GAME#<roomCode>`, SK ∈ `META | Q#<qId> | P#<playerId> | A#<playerId>#<qId>`.

| SK | Contents |
|---|---|
| `META` | `gameId gameType status adminSub questionIds[] questionCount timeLimitSec pointsPerQuestion currentQuestionIndex questionStartedAt questionDeadlineAt answeredThisQuestion teamACount/BCount teamAScore/BScore teamATimeMs/BTimeMs playerCount playersFinished seq createdAt ttl` |
| `Q#` | `qId text options{A..D} correctOption(server-only) ttl` |
| `P#` | `playerId name team score totalTimeMs order[] answeredCount finished lastStepAt tokenHash ttl` |
| `A#` | `qId selectedOption correct points elapsedMs ts` — doubles as idempotency key + audit trail |

### Access patterns (no scans; no GSIs)

| Operation | Pattern |
|---|---|
| Create room | `Put META condition attribute_not_exists(PK)` (retry ≤5 on code collision) + `BatchWrite Q#` |
| Join + team cap | `TransactWrite: Put P# (not_exists) + Update META (ADD playerCount/seq, teamXCount+1 IF <5)` |
| Submit (both games) | `TransactWrite: Put A# (not_exists) + Update P# (ADD score/time/answeredCount) + Update META (ADD counters/seq, conditional on status+index)` |
| Start quiz / next | `Update META condition status=Lobby/Results` + `BatchGet Q#` + publish + `scheduleLock` |
| Lock | `Update META condition status=ACTIVE AND index=:i` (idempotent; scheduler + early-lock + admin converge) |
| Finish | `Update META condition status<>FINISHED` (first caller wins) + `Query P#*` + publish |
| Admin snapshot | `Get META + Query P#* (+ BatchGet current Q#)` |
| Player resume | `Get META + Get P# (+ BatchGet bank for tug / active Q# for quiz)` |

### Scale ceiling

~1000 WCU/s per partition key. 500 players ≈ 200 WCU/s worst burst — safe. If ever exceeded, shard the PK
(`GAME#id#<0-9>`) — documented here so nobody is surprised.

---

## 4. HTTP API (base: `HttpApiUrl` output)

| Method | Path | Auth | Handler | Purpose |
|---|---|---|---|---|
| POST | `/games` | Cognito | `createGame` | Validate bank, allocate room code, store META+Q#, return code/URL/count |
| POST | `/join` | public | `join` | Validate nickname/team, atomic team-cap join, mint player token, publish `PLAYER_JOINED` |
| GET | `/state?gameId=` | player token | `getState` | Snapshot for play + resume (incl. bank for tug, active Q + remaining ms for quiz) |
| GET | `/games/{id}` | Cognito (owner) | `adminGet` | Admin snapshot: counts, rope offset, leaderboard, current Q, `seq` |
| POST | `/games/{id}/start` | Cognito (owner) | `start` | Tug: per-player shuffle + `GAME_STARTED`. Quiz: push Q1 + arm scheduler |
| POST | `/games/{id}/next` | Cognito (owner) | `next` | Push next question + arm scheduler (requires `QUESTION_RESULTS`; finishes past last Q) |
| POST | `/games/{id}/lock` | public* | `lock` | Idempotent lock+reveal+leaderboard. *Scheduler/early-lock call it; admin button too. State change is conditional, so exposure is safe |
| POST | `/games/{id}/finish` | Cognito (owner) | `finish` | Force finish + winner resolution |
| POST | `/games/{id}/submit` | player token | `submit` | Score one answer transactionally; returns `{accepted correct points yourTotal seq}` |

Player token: `base64url(gameId.playerId.secret)` in `Authorization: Bearer …`; only `sha256(secret)` is stored;
verified with `timingSafeEqual`. Kept in `localStorage` (survives refresh/tab close).

---

## 5. Event contract

Transport: AppSync Events WebSocket. Clients subscribe only; every message is `{seq, ts, event}`.

- Play channel `/play/{id}` (subscribe: API key or Cognito; publish: IAM only): `GAME_STARTED QUESTION_PUSHED
  QUESTION_LOCKED ROPE_UPDATE GAME_OVER`. `QUESTION_*` carry text+options but **never `correctOption`** — except
  `QUESTION_LOCKED`, which reveals it after scoring closes. `ROPE_UPDATE` carries team scores + offset only
  (no answers), so phones render the same live rope as the projector (Doomsday Arena decision).
- Admin channel `/admin/{id}` (subscribe: Cognito only; publish: IAM only): `PLAYER_JOINED ROPE_UPDATE
  ANSWER_PROGRESS LEADERBOARD_UPDATE GAME_OVER`. The full leaderboard and answer key stay admin-only;
  `GAME_OVER` on play carries winner text only, no scores.

TypeScript unions live in `shared/types.ts` (`PlayEvent`, `AdminEvent`, `EventEnvelope`). Both ends import them;
`scripts/verify_no_leak.py` asserts no answer-bearing field appears in any pre-lock play payload.

Channel rules respected: ≤5 segments, ≤50 chars/segment, `[A-Za-z0-9-]` only (no underscores).

---

## 6. State machines

**Room:** `LOBBY → ACTIVE ⇄ QUESTION_RESULTS (quiz only) → FINISHED`.
- Tug: `LOBBY → ACTIVE → FINISHED` (finish = all `finished` OR admin force OR safety timeout).
- Quiz per question: `ACTIVE → QUESTION_RESULTS → (next) ACTIVE … → FINISHED`.
- All transitions are conditional DynamoDB updates; retries and double-clicks are safe.

**Player (tug):** answer Q in own order → `answeredCount++` → `finished` when `answeredCount == questionCount`.
**Player (quiz):** exactly one `A#` per `(player, qId)`; late submit after lock returns `accepted:false`.

---

## 7. Algorithms

**Quiz speed scoring** (`shared/types.ts#quizPointsForAnswer`, mirrored in `backend/game_math.py`):
`elapsedMs = max(0, requestContext.timeEpoch − questionStartedAt)`;
`points = correct && elapsedMs ≤ T·1000+500 ? 500 + max(0, round(T − elapsedMs/1000)) : 0`.
Using API Gateway's arrival timestamp (not handler wall-clock) makes Lambda cold starts score-neutral.

**Tug shuffle:** per-player Fisher–Yates over `questionIds` with `crypto`-seeded RNG in prod, seeded RNG in tests.

**Rope:** `ropeOffset = clamp((teamBScore − teamAScore) × 4 / pointsPerQuestion, −100, 100)`.
Normalized so one correct answer always pulls 4 units regardless of points-per-question; the
frontend animates from the current offset; on `GAME_OVER` the winning side animates across the
line + confetti on both projector and phones (Doomsday Arena: same rope everywhere; the play
channel receives winner text only, no scores).

**Ranking:** `score DESC, totalTimeMs ASC`. Quiz non-answerers accrue `+T×1000` ms at lock so they rank below
anyone who answered. Tug ties break by lower team total time.

---

## 8. Idempotency, ordering, reconnect

- Exactly-once scoring: `Put A#… condition attribute_not_exists` inside the scoring transaction. Double-taps and
  retried POSTs return the recorded result with `duplicate:true`.
- Ordering: AppSync Events documents **no ordering guarantee**, so every broadcast carries monotonic `seq`
  (`ADD seq :1 … RETURN_UPDATED_NEW`). Clients apply `GET /state` first, then ignore events with `seq ≤ snapshot.seq`.
- Reconnect: token in `localStorage` → `GET /state` → re-subscribe → snapshot-then-delta. Target: playable in < 2 s.
- Early-lock race: `answeredThisQuestion` increment is conditional on `(status, index)`; the all-answered transition
  calls the same idempotent `lock` the scheduler calls — only one wins.
- Scheduler misfire guard: `schedulerLock` checks `(index, status)` before delegating; stale schedules no-op.

---

## 9. Security & anti-cheat

1. `correctOption` stripped server-side before any play broadcast; `toPublicQuestion()` is the only sanitizer —
   never hand-build a player payload. Covered by the no-leak test + demo-day DevTools check.
2. Admin namespace subscribes Cognito-only; **all** publishing is IAM-only → clients cannot forge broadcasts.
3. Player identity is a high-entropy secret token, not a client-supplied ID; hashes compared in constant time.
4. `zod` validation at every boundary (bank, join, submit); nicknames trimmed ≤20 chars; bank ≤200 questions,
   text ≤1 KB/field. No S3 bank archive in v1 — banks live as `Q#` items (dropped as YAGNI; the per-question design already solved the 400 KB limit).
5. API key is subscribe-only (no publish rights) and rotates ≤365 days (created post-deploy via
   `aws appsync create-api-key`; rotation is a calendar reminder, not a stack parameter).
6. CloudWatch logs: 7-day retention, no PII, no answer keys in player-path logs.

---

## 10. NFRs / SLOs (measured in Phase 4, recorded here)

| Signal | Target |
|---|---|
| `POST /submit` → HTTP ack | p95 < 250 ms on Indian 4G |
| publish → client receive | p95 < 300 ms |
| admin rope update end-to-end | p95 < 400 ms |
| 500 players × 10 questions | 0 lost events, 0 duplicate scores |
| refresh → playable | < 2 s |

Method: `scripts/load_test.py` (currently join-only scaffold; answering loop + subscribe probe land before Phase 4) + a WebSocket subscribe probe; results pasted into §10 before demo.

---

## 11. Test plan

| Level | What | Where |
|---|---|---|
| Unit | scoring (spec examples 554/506), rope clamp, shuffle distribution, ranking ties, room-code alphabet, token round-trip | `backend/src/lib/game.test.ts` (`vitest run`) + `backend/game_math.py` via `scripts/verify_logic.py` |
| Contract | no-leak: serialize every `PlayEvent` variant, assert no `correctOption`/`answer`/`key` field | `scripts/verify_no_leak.py` (CI gate) |
| Integration | join cap (6th → 409), double-submit → `duplicate:true`, lock idempotency, tie-breaks | manual rehearsal checklist (automated suite planned) |
| Load | 100 → 500 simulated players; measure SLOs | `scripts/load_test.py` |
| Manual | 360 px player flow, projector admin flow, airplane-mode resume, DevTools leak check | rehearsal checklist in PRD §7 |

---

## 12. Cost model (verified against current AWS pricing pages)

Assumes 200 students, 10 matches/month (~50 k WebSocket events, ~12 k conn-min — event scale):

| Service | Basis | /month |
|---|---|---|
| AppSync Events | $1.00/M ops (5 KB chunks) + $0.08/M conn-min | ~$0.03/event |
| API Gateway HTTP | $1.00/M requests | ~$0.02 |
| Lambda arm64 | 1M req + 400k GB-s always free | $0.00 |
| DynamoDB on-demand | ~$0.625/M writes, ~$0.125/M reads (India ≈ +10–15%) | ~$0.02 |
| EventBridge Scheduler | 14M invocations/mo free | $0.00 |
| Cognito | 10,000 MAU free (Lite/Essentials) | $0.00 |
| S3 + CloudFront | ~$0.085–0.11/GB egress | ~$0.03 |
| CloudWatch Logs | 5 GB/mo free, 7-day retention | $0.00 |

**≈ $0.05–0.15 per event-month, $0.00 idle.** Corrections to earlier drafts: the AppSync Events free tier
(250K ops + 600K conn-min) **expires after 12 months** and post-Jul-2025 accounts get **≤$200 credits** instead;
DynamoDB's 25 RCU/WCU free tier is **provisioned-mode only** (on-demand is billed); Cognito free tier is
**10,000 MAU, not 50,000**; Amplify is plan-based with delivery **pause** at allowance (hence S3+CloudFront).

---

## 13. Deployment runbook

**Prerequisite (verified 2026-12-08):** the deploying identity must NOT sit under an explicit-deny
SCP. `aws sts get-caller-identity` succeeding is not enough — probe one read per service
(S3 `ListBuckets`, CFN `ListStacks`, DynamoDB `ListTables`, …). The previous org account
(`<aws-account-id>`, SCP `<org-scp-id>`) was fully denied — see `Status.md`. A new
`AdministratorAccess` identity was verified 2026-12-08 with all read probes passing and no SCP
deny; use it for deploy. Account IDs stay redacted in this repo by policy.

1. `cd backend && npm i && npm run build && sam build && sam deploy` (defaults in `samconfig.toml`;
   first run uses `--guided` to set the SAM artifact bucket). CI equivalent: `.github/workflows/pr-check.yml`
   (typecheck + vitest + python gates + `sam validate --lint`); manual deploy: `deploy-backend.yml`.
2. Create the admin user: `aws cognito-idp admin-create-user …` + set permanent password (no SES needed).
   Create the player subscribe key: `aws appsync create-api-key --api-id <EventApiId> --expires <epoch>`.
3. `cd frontend && npm i && npm run build` with `VITE_*` from stack outputs; sync `dist/` to `SiteBucket`;
   `aws cloudfront create-invalidation --distribution-id … --paths '/*'`. (No frontend deploy workflow yet — manual until Phase C.)
4. Rotate predictably: the player subscribe key expires ≤365 days — set a calendar reminder.
   Budget alert email is the `NotificationEmail` stack parameter.
5. Pre-demo: open a dry-run room 60 s before judging (warms Lambda), arm the $1 Budget alarm, start the
   fallback screen-recording.
6. Rollback: `sam rollback` / previous CloudFront deployment; rooms are ephemeral (TTL 24 h) so no data migration.

## 14. Risks & fallbacks

| Risk | Mitigation |
|---|---|
| Event API quirks (auth propagation, publish limits) | Hour-6 fallback: swap the `publish*()` adapter to API Gateway WebSocket; game logic untouched |
| No ordering guarantee | `seq` + snapshot-then-delta (§8) |
| Leaderboard > 240 KB event | Top-50 in event, full list over `GET /games/{id}` |
| 1000 WCU/s per partition | §3 ceiling; shard PK if exceeded |
| Scheduler disabled in region | Admin lock button + early-lock still complete every game; add SQS-delay fallback |
| Demo network failure | Pre-recorded video + frontend mock mode |

## 15. Verification results (2026-12-08)

| Gate | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run build` + `vitest run` | build OK; 10/10 tests pass (incl. normalized rope) |
| `python3 scripts/verify_logic.py` | PASS (spec 554/506, rope, shuffle, ranking) |
| `python3 scripts/verify_no_leak.py` | PASS (incl. play-channel team-score check) |
| `sam validate --lint` | valid SAM Template |
| `aws sts get-caller-identity` (new) | OK → `AdministratorAccess` user, region ap-south-1 (IDs redacted) |
| Service read probes (new) | S3/CFN/DDB/Lambda/AppSync/APIGW/Scheduler/Cognito/Budgets all pass — no SCP deny |
| Live deploy 2026-12-08 | stack `nimbus-arena-dev` CREATE_COMPLETE (pass 2: CORS on SiteCDN); admin user + play key created; quiz + tug smokes PASS; 10/10 concurrent joins; site 200 on `/`, `/join/:code` |
| Frontend 2026-12-08 | `typecheck` + `build` clean (3D in lazy chunk, player bundle 260 KB); 390 px + arena screenshots; CDP mock admin flow 0 JS errors; deployed to SiteBucket + invalidated |

