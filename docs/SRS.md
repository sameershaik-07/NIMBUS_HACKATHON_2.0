# NIMBUS Arena — Software Requirements Specification (SRS)

**Version:** 1.0 · **Region:** ap-south-1 (default) · **IaC:** `backend/template.yaml` (AWS SAM)
Companion docs: `docs/PRD.md` (what), `AGENTS.md` (+ `backend/`, `frontend/`) (how to work).

---

## 1. Architecture

### 1.1 Diagram

```
 PLAYERS (mobile)                         ADMIN (laptop → projector)
  • POST /join, /submit, /lock-public,      • Cognito login (JWT)
    /fullscreen-warning                    • POST /games /start /next /lock /finish
  • GET  /state (resume)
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
                     │  fullscreenWarning               │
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
| Contract | `shared/types.ts` + `zod@4` (imported by both ends; schemas reused for runtime validation; shared `Start/Next/Lock/FinishResponse` types) |
| Backend | TypeScript 5.5, Node 22 LTS, arm64; AWS SDK v3 modular clients; `vitest` for unit tests |
| Realtime | AWS AppSync Events (API + 2 namespaces; player subscribe key provisioned out-of-band via `scripts/provision_aws.py` or console, ≤365-day rotation) |
| Compute | 12 Lambda functions (`createGame join roomInfo getState adminGet start next lock finish submit schedulerLock fullscreenWarning`) |
| API | API Gateway HTTP API v2 + Cognito JWT authorizer; player routes public + token-checked in code |
| DB | DynamoDB on-demand, 1 table, TTL `ttl` = now+24 h; handlers enforce expiry in reads and conditional writes because physical TTL deletion is asynchronous |
| Timers | EventBridge Scheduler one-shot per question (`schedulerLock` target) + idempotent `lock`; schedules use `ActionAfterCompletion=DELETE`, five retries over one hour, and an encrypted DLQ. All-answered quiz rounds also queue an asynchronous lock immediately; Scheduler remains the deadline fallback with 60-second invocation precision. The five stale schedules found in the live audit were removed on 2026-12-09. |
| Auth | Cognito User Pool (admin-only creation; verified-email recovery; public app client without a secret; refresh-token revocation enabled) |
| Hosting/storage | S3 (site only — no bank-archive bucket; banks live as `Q#` items) + CloudFront (OAC, SPA fallback, `PriceClass_200` incl. India, `Compress`, 60 s error-cache TTL); GitHub Actions auto-deploy backend + frontend on `main` |
| IaC/operations | AWS SAM (`backend/template.yaml`, defaults in `backend/samconfig.toml`); structured API access logs and Lambda/AppSync log groups retain 7 days; API default throttle is 1000 requests/s with burst 2000; six CloudWatch alarms (API 5xx, join/submit latency, scheduler failures, DLQ depth) notify an SNS topic. Set `NotificationEmail` to a real inbox (`vars.NOTIFICATION_EMAIL` or `--parameter-overrides`); the placeholder default delivers nowhere. The $1 Budget is an alert, not a spend cap. |

---

## 3. Data model — one table `NimbusArena`

PK = `GAME#<roomCode>`, SK ∈ `META | Q#<qId> | P#<playerId> | A#<playerId>#<qId> | N#<normalizedName>`.

| SK | Contents |
|---|---|
| `META` | `gameId gameType status adminSub questionIds[] questionCount timeLimitSec pointsPerQuestion unsupportedBrowserPolicy currentQuestionIndex questionStartedAt questionDeadlineAt answeredThisQuestion teamACount/BCount teamAScore/BScore teamATimeMs/BTimeMs playerCount playersFinished seq createdAt ttl` (`unsupportedBrowserPolicy` is `ALLOW`/`BLOCK` for Live Quiz; Tug stores `ALLOW`) |
| `Q#` | `qId text options{A..D} correctOption(server-only) ttl` |
| `P#` | `playerId name team score totalTimeMs order[] answeredCount finished lastStepAt tokenHash deviceId joinIp lastIp lastSeenAt fullscreenWarnings fullscreenEventId ttl` (`deviceId` pins one seat per phone; IPs are best-effort signal, never a block; `fullscreenWarnings` is the server-capped count 0–3 and `fullscreenEventId` is the last applied idempotency key) |
| `A#` | `qId selectedOption correct points elapsedMs ts` — doubles as idempotency key + audit trail |
| `N#` | `playerId ttl` — atomic nickname reservation inside the join transaction; expires with the room |

### Access patterns (no scans; no GSIs)

| Operation | Pattern |
|---|---|
| Create room | `Put META condition attribute_not_exists(PK)` (retry ≤5 on code collision) + `BatchWrite Q#` (retry `UnprocessedItems` with bounded exponential backoff) |
| Join + team cap | `TransactWrite: Put P# (not_exists) + Update META (status=LOBBY, ADD playerCount/seq, teamXCount+1 IF <5) + Put N# (not_exists)`; `N#` makes the nickname lock atomic (a lost reservation race returns `409 name taken`); transient hot-META conflicts retry up to eight times with capped exponential jitter; Tug order is securely shuffled and saved in `P#` at join |
| Join single-session resume + nickname lock | Reuses the `Query PK + begins_with(SK=P#)` pattern (`playerId, #n, deviceId` projection) — no scan, no new GSI. Exact `deviceId` match in code → idempotent resume: conditional `Update P# (tokenHash/lastIp/lastSeenAt/ttl refresh)`, same `playerId`, `resumed:true`, no META write, no broadcast (a lost race on the condition falls through to a fresh join); resume reads the player row to return current fullscreen warnings/exclusion. Else case-insensitive `normalizeName` match → `409 name taken`; a device lookup failure returns `500` (never degrades to a fresh seat, which would mint a duplicate and bypass the name lock). Fresh joins store `deviceId/joinIp/lastIp/lastSeenAt/fullscreenWarnings=0`; `/state` + `/submit` enforce the pin via `x-device-id` with a best-effort `lastIp/lastSeenAt` refresh (IP binding omitted when the client IP is unavailable) that never fails the response. A Live Quiz room with `unsupportedBrowserPolicy=BLOCK` rejects a join whose body reports `supportsFullscreen:false` with `409` before any write |
| Fullscreen warning | `TransactWrite`: Update `P#` (`SET fullscreenWarnings = if_not_exists(fullscreenWarnings, :zero) + :one, fullscreenEventId = :eventId`, conditional on `fullscreenWarnings` missing or `< 3` and `fullscreenEventId` missing or `<> :eventId`) + `ConditionCheck` on `META` (`status <> FINISHED AND ttl > now`). `TransactionConflict` retries up to 4 times with bounded jitter (5xx on exhaustion so the client retries the same id); conditional/other cancellation re-reads the player and returns stored truth (200). Handler also no-ops early on `FINISHED`, already at 3, or duplicate `eventId`. No `UpdateItem` grant needed |
| Submit (both games) | `TransactWrite: Put A# (not_exists) + Update P# (ADD score/time/answeredCount) + Update META (ADD counters/seq, conditional on status+index)`; transient transaction conflicts retry with bounded jitter, and quiz's all-answered transition asynchronously invokes the idempotent scheduler-lock handler after commit |
| Start quiz / next | `Update META condition status=Lobby/Results` + `BatchGet Q#` + publish + `scheduleLock` |
| Lock | `Update META condition status=ACTIVE AND index=:i AND (owner OR deadline passed OR all answered)` (idempotent; scheduler + early-lock + admin converge); derive timeout-adjusted leaderboard values without writing 1 timeout update per player |
| Finish | Conditional `Update META → FINISHED` first, then strongly consistent `Query P#*`; the status write serializes against submissions so the winner includes every committed answer |
| Admin snapshot | `Get META + Query P#* (+ BatchGet current Q#)` |
| Player resume | `Get META + Get P# (+ BatchGet bank for tug / active Q# for quiz)` |

### Scale ceiling

~1000 WCU/s per partition key. 500 players ≈ 200 WCU/s worst burst — safe. If ever exceeded, shard the PK
(`GAME#id#<0-9>`) — documented here so nobody is surprised.

---

## 4. HTTP API (base: `HttpApiUrl` output)

| Method | Path | Auth | Handler | Purpose |
|---|---|---|---|---|
| POST | `/games` | Cognito | `createGame` | Validate bank (incl. optional `unsupportedBrowserPolicy` for Live Quiz, default `ALLOW`), allocate room code, store META+Q#, return code/URL/count |
| POST | `/join` | public (+`deviceId`) | `join` | Validate nickname/team/deviceId (plus optional `supportsFullscreen`), block unsupported browsers for `BLOCK` Live Quiz rooms (`409`), atomic team-cap join + `N#` nickname reservation, mint player token, publish `PLAYER_JOINED` at an atomically allocated `seq`; same-device rejoin resumes the seat (`resumed:true`, secret rotated, no new row/counts), duplicate nickname → `409`; device-lookup failure → `500` (never degrades to a duplicate seat) |
| GET | `/rooms/{id}` | public (capability by code) | `roomInfo` | Pre-join room card: game type, status, counts, team counts/cap, `joinable`, `unsupportedBrowserPolicy` — no questions, names, or admin identity |
| GET | `/state?gameId=` | player token + `x-device-id` | `getState` | Snapshot for play + resume (incl. bank for tug, active Q + remaining ms for quiz, fullscreen warnings/exclusion, room unsupported-browser policy, and filtered finale winner) |
| GET | `/games/{id}` | Cognito (owner) | `adminGet` | Admin snapshot: counts, rope offset, filtered leaderboard, `excludedPlayers`, `unsupportedBrowserPolicy`, current Q, `seq` |
| POST | `/games/{id}/start` | Cognito (owner) | `start` | Tug: activate already-shuffled player orders + `GAME_STARTED`. Quiz: push Q1 + arm scheduler |
| POST | `/games/{id}/next` | Cognito (owner) | `next` | Push next question + arm scheduler (requires `QUESTION_RESULTS`; finishes past last Q); returns `{index, seq}` or `{finished:true}` |
| POST | `/games/{id}/lock` | Cognito (owner) | `lock` | Owner early lock: idempotent lock+reveal+leaderboard; DynamoDB rechecks status/index atomically; owner response includes the leaderboard |
| POST | `/games/{id}/lock-public` | public after deadline/all answered | `lock` | Deadline/all-answered fallback for clients; the atomic condition rejects an early call; public response is `{locked, seq}` only — the full leaderboard stays admin-only |
| POST | `/games/{id}/finish` | Cognito (owner) | `finish` | Force finish + winner resolution; idempotent (`{finished:true, already:true}` on double-click) |
| POST | `/games/{id}/submit` | player token + `x-device-id` | `submit` | Score one answer transactionally; return `{accepted correct points yourTotal seq}` promptly; all-answered lock and result publish run asynchronously |
| POST | `/games/{id}/fullscreen-warning` | player token + `x-device-id` | `fullscreenWarning` | Record one Live Quiz fullscreen exit (`{eventId}` 8–64 chars). Returns `{warnings, remainingWarnings, excludedFromResults}`; idempotent per `eventId`, capped at 3, ignored when the room is `FINISHED`, `400` for Tug rooms/malformed bodies |

Player token: `base64url(gameId.playerId.secret)` in `Authorization: Bearer …`; only `sha256(secret)` is stored;
verified with `timingSafeEqual`. Kept in `localStorage` (survives refresh/tab close).
Device binding: the client mints a stable `deviceId` (`nimbus.device.v1` in `localStorage`), sends it in the
`/join` body, and repeats it in the `x-device-id` header (`DEVICE_ID_HEADER` in `shared/types.ts`) on every
player-authed call (`/state`, `/submit`). Seats minted with a device id answer only to that device; pre-binding
rows keep working. CORS `AllowHeaders` includes `x-device-id`.

---

## 5. Event contract

Transport: AppSync Events WebSocket. Clients subscribe only; every message is `{seq, ts, event}`.

- Play channel `/play/{id}` (subscribe: API key or Cognito; publish: IAM only): `GAME_STARTED QUESTION_PUSHED
  QUESTION_LOCKED ROPE_UPDATE GAME_OVER`. `QUESTION_*` carry text+options but **never `correctOption`** — except
  `QUESTION_LOCKED`, which reveals it after scoring closes. `ROPE_UPDATE` carries team scores + offset only
  (no answers); per the problem statement the live rope is admin-only, so player phones do not render it
  (they show team tag, personal score and answered progress instead).
- Tug play `GAME_OVER` carries the final rope offset as well as winner text; it stays one event for that `seq`, so clients do not drop the winner after processing a same-sequence rope event.
- Admin channel `/admin/{id}` (subscribe: Cognito only; publish: IAM only): `PLAYER_JOINED ROPE_UPDATE
  ANSWER_PROGRESS LEADERBOARD_UPDATE GAME_OVER`. The full leaderboard and answer key stay admin-only;
  `GAME_OVER` on play carries winner text and a derived rope offset, no team scores.
- Live Quiz result filtering: players with `fullscreenWarnings >= 3` are removed from every leaderboard/finale
  calculation before ranking. Admin `LEADERBOARD_UPDATE`/`GAME_OVER.leaderboard`, admin snapshots
  (`excludedPlayers`), player snapshot `finale.winnerText`, and `finishGame` winner resolution all use the
  filtered ranking; an all-excluded room resolves to `Game over`.

TypeScript unions live in `shared/types.ts` (`PlayEvent`, `AdminEvent`, `EventEnvelope`). Both ends import them;
`scripts/verify_no_leak.py` asserts no answer-bearing field appears in any pre-lock play payload.

Channel rules respected: ≤5 segments, ≤50 chars/segment, `[A-Za-z0-9-]` only (no underscores).

---

## 6. State machines

**Room:** `LOBBY → ACTIVE ⇄ QUESTION_RESULTS (quiz only) → FINISHED`.
- Tug: `LOBBY → ACTIVE → FINISHED` (finish = all players `finished` via the exactly-once repair, OR admin force).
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

**Tug shuffle:** per-player Fisher–Yates over `questionIds` with `crypto.randomInt` when the player joins. Preassigning the order removes up to 500 writes from the Start request and closes the join/start race.

**Rope:** `ropeOffset = clamp((teamBScore − teamAScore) × 4 / pointsPerQuestion, −100, 100)`.
Normalized so one correct answer always pulls 4 units regardless of points-per-question; the
frontend animates from the current offset; on `GAME_OVER` the winning side animates across the
line + confetti on the projector/admin screen only (problem-statement rule: rope and winning
animation are admin-only; the play channel receives winner text only, no scores).

**Ranking:** `score DESC, totalTimeMs ASC`. Quiz effective time is computed as
`storedAnswerTime + max(0, presentedQuestions − answeredCount) × T×1000`; timeout penalties are derived at lock/snapshot time and do not cause 500 additional writes. Tug ties break by lower team total time. For Live Quiz, `rankQuizPlayers` filters out rows with `fullscreenWarnings >= 3` before ranking, so excluded players never appear in live or final results and cannot become the winner.

---

## 8. Idempotency, ordering, reconnect

- Exactly-once scoring: `Put A#… condition attribute_not_exists` inside the scoring transaction. Double-taps and
  retried POSTs return the recorded result with `duplicate:true`, including when the question has since locked.
- Ordering: AppSync Events documents **no ordering guarantee**, so every broadcast carries monotonic `seq`.
  Start/next/lock/finish use `ADD seq :1 … RETURN_UPDATED_NEW` directly; join/submit allocate one `seq` per
  state change with an atomic `ADD #seq :one … ALL_NEW` (`lib/seq.ts`), shared by the play + admin publishes of
  that change, so concurrent events never share a `seq`. Clients apply `GET /state` first, then ignore events
  with `seq ≤ snapshot.seq`, and re-`GET /state` on a `seq` gap.
- Reconnect: token in `localStorage` → `GET /state` → re-subscribe → snapshot-then-delta. Target: playable in < 2 s.
- Early-lock race: `answeredThisQuestion` increment is conditional on `(status, index)`; after the final answer,
  `submit` asynchronously invokes `schedulerLock`, which calls the same conditional idempotent `lock` as the
  deadline schedule. Only one wins. The HTTP answer acknowledgement does not wait for leaderboard calculation
  or result publication. If queuing fails, the deadline schedule remains active. The room owner may also force
  an early lock.
- Scheduler misfire guard: `schedulerLock` checks `(index, status)` before delegating; stale schedules no-op. The deadline schedule expression rounds UP to the next whole second so the fallback never fires before `questionDeadlineAt`; a `409 "still active"` throws so Scheduler retries instead of deleting the one-shot.
- Join/start race: the join transaction requires `status=LOBBY`; once Start changes META, a concurrent late join cannot commit.
- Fullscreen warning semantics: the Live Quiz client arms only after fullscreen has been held; a refresh/rejoin without fullscreen renders an **Enter fullscreen** gate without calling the warning route (hiding the tab while sitting at that gate also consumes no warning), and browser-initiated exits on unmount/after `FINISHED` do not count. Document teardown during refresh/navigation (`beforeunload`/`pagehide` followed by hidden `visibilitychange`) is treated as leaving, not as a warning, and resets on `pageshow`. Each explicit exit (coalescing the paired `fullscreenchange` + hidden `visibilitychange`) sends a fresh `eventId` and retries the same id on failure; the server caps at 3 and the META `ConditionCheck` serializes against `finishGame()`, so a warning racing the finish cannot change the result.

---

## 9. Security & anti-cheat

1. `correctOption` stripped server-side before any play broadcast; `toPublicQuestion()` is the only sanitizer —
   never hand-build a player payload. Covered by the no-leak test + demo-day DevTools check.
2. Admin namespace subscribes Cognito-only; **all** publishing is IAM-only → clients cannot forge broadcasts.
3. Player identity is a high-entropy secret token, not a client-supplied ID; hashes compared in constant time.
4. `zod` validation at every boundary (bank, join, submit); nicknames trimmed ≤20 chars; bank ≤200 questions,
   text ≤1 KB/field. No S3 bank archive in v1 — banks live as `Q#` items (dropped as YAGNI; the per-question design already solved the 400 KB limit).
5. API key is subscribe-only (no publish rights) and rotates ≤365 days (created post-deploy via
   `aws appsync create-api-key` or `scripts/provision_aws.py`, which reuses a live key; rotation is a
   calendar reminder, not a stack parameter).
6. CloudWatch API access, Lambda, and AppSync log groups use seven-day retention. Structured API logs omit IP address and request bodies; keep player-path logs free of PII and answer keys.
7. `/lock` is Cognito-owner-only (early lock); `/lock-public` is public only for a deadline/all-answered request. The DynamoDB condition repeats the deadline/all-answered guard to close request races.
8. An owner lock retry that finds the lock already committed republishes the reveal at a new `seq` (status must still be `QUESTION_RESULTS` for that index). Public retries return the idempotent response without broadcasting, so the replay path cannot be amplified anonymously.
9. **Copy/cut friction (all routes, including host):** `frontend/src/lib/contentProtection.ts` installs capture-phase listeners while `ProtectionLayer` is mounted: `copy`/`cut` are cancelled everywhere; `contextmenu`/`selectstart`/`dragstart` are cancelled outside editable targets; Ctrl/Cmd+C/X/S/P are cancelled, and Ctrl/Cmd+A is cancelled outside editable targets. Inputs, textareas, and contenteditable fields keep native selection, typing, and paste (their context menu stays available; copy/cut from fields is still blocked). CSS applies `user-select:none` globally with editable-field exceptions. This is UI friction only, not a security boundary: DevTools, cached HTML, OS screenshots, external recorders, and view-source remain outside page control.
10. **Player/public traceability overlays:** `/`, `/join/:roomCode`, and `/play/:roomCode` render a 12-cell `aria-hidden`, `pointer-events:none` trace watermark (`PLAYER/GUEST · room code · compact nickname (player only) · 6-hex tab session code from sessionStorage · HH:MM local clock`), add `html.nimbus-no-print` so `@media print` hides `#root` and shows a disabled notice, and show a privacy shield on `visibilitychange` when the tab is hidden. Host routes `/admin` and `/admin/*` are deliberately excluded from all three so projector captures stay clean; copy/cut blocking still applies there.
11. **Host-only capture (`HostCaptureBar`):** rendered in `AdminRoom` only after `getValidAdminJwt()` validates the Cognito session. Uses native `navigator.mediaDevices.getDisplayMedia` plus a canvas frame grab for **Capture PNG** and `MediaRecorder` for **Record screen** (VP9 → VP8 → WebM → MP4 selection); downloads are `nimbus-<ROOM>-snapshot-<timestamp>.png` or `nimbus-<ROOM>-recording-<timestamp>.<ext>`. Stops all stream tracks, revokes object URLs, cleans up on unmount/stream-ended, and maps cancel/unsupported/no-frame errors to inline messages. Ruling: native capture APIs were kept instead of adding `html-to-image` because the runtime dependency was unverified (Context7 unreachable); capture is a host convenience, not an OS-level capture restriction.
12. **Live Quiz fullscreen enforcement (best-effort browser control):** joining requests `documentElement.requestFullscreen()` synchronously from the Join tap (before awaiting `/join`) so the user-activation grant is preserved; if denied, no seat is created and fullscreen is left on API failure. `useQuizFullscreen`/`FullscreenGuard` gate quiz content behind a blocking overlay when fullscreen is lost or absent after refresh/rejoin (no warning consumed), coalesce `fullscreenchange` and hidden `visibilitychange` into one warning per exit, and call the idempotent warning endpoint. Warnings stop at `FINISHED` (server `ConditionCheck` + client effect teardown); fullscreen stays through the finale and is exited on Play unmount only. Unsupported browsers (e.g. iPhone Safari without page Fullscreen API) are handled by the host's per-room `ALLOW`/`BLOCK` policy (default `ALLOW`); the capability flag is reported by the client and is not a tamper-proof security boundary, and OS-level capture/kiosk escapes remain possible. Excluded players remain able to watch and submit answers, but `rankQuizPlayers` filters them out of all ranked outputs.

---

## 10. NFRs / SLOs (measured in Phase 4, recorded here)

| Signal | Target |
|---|---|
| `POST /submit` → HTTP ack | p95 < 250 ms on Indian 4G |
| publish → client receive | p95 < 300 ms |
| admin rope update end-to-end | p95 < 400 ms |
| deadline → quiz lock | Client request at deadline target < 300 ms; Scheduler fallback is not sub-second |
| 500 players × 10 questions | 0 lost events, 0 duplicate scores |
| refresh → playable | < 2 s |

Method: `scripts/load_test.py` joins cumulative waves into one lobby (one stable `deviceId` per bot, `x-device-id` on `/state`+`/submit`), waits for admin Start, then measures one answer burst. It uses a bounded worker pool and does not measure WebSocket delivery, duplicate-submit retries, or a full 10-question game. On 2026-12-09, a controlled one-player live flow passed all HTTP handlers and the scheduler-lock target. One warm submit took 869 ms client-side and one warm API integration sample was 403 ms; eight warm state reads had 468 ms median and 787 ms p95 client-side. Cold submit took 1.956 s client-side; observed Lambda init durations ranged roughly 315–684 ms. A 10-player run with 8 workers accepted all 10 answers but had submit p50 1,319 ms and p95 1,655 ms. A 100-player join wave with 25 workers reached only 72 joins because the AWS account's regional Lambda concurrency quota was 10; API Gateway returned 503 and CloudWatch recorded throttles. On 2026-12-14 the quota was verified as 1,000 (`L-B99A9384 Value 1000.0`, ap-south-1), so 500-bursts no longer 503: `TJ8HBC` quiz 50/50 joined+accepted p50 1,712 ms p95 2,505 ms; `2MX833` quiz 100→300→500 joins 500/500, burst 496/500 (2×409 + 2×500) p50 929 ms p95 2,810 ms; `9MVQ8Y` quiz 50→500 joins 500/500 (1×409 join race retried), burst 498/500 (2×409) p50 902 ms p95 2,444 ms; tug `4K85Y2` 10/10 (5v5 cap) state+submit 10/10 p50 685 ms p95 771 ms (blind `A`, all `correct:false`, rope publish not exercised). Lambda `Errors` and `Throttles` stayed 0; submit `Duration` p50 ~328 ms / Max ~1,256 ms vs client ~900–1,700 ms (gap = API-GW + agent-host→Mumbai network + 500-way cold start + `TransactWrite A#+P#+META` + `Get Q#` + `allocateSeq` + publish). The 409s are `submitQuiz:316 "could not be saved; please retry"` after 6 transact retries on hot `META` (`ADD answeredThisQuestion`); the script does not retry submits, real phones retry once and land. These are diagnostic samples from the agent host, not Indian mobile-network measurement. The p95 submit target is not met; publish-to-receive still unmeasured. Provisioned concurrency remains disabled because it adds continuous cost; the $1 budget and the six CloudWatch alarms now notify the `NotificationEmail` SNS topic once the owner sets a real inbox. The player screen retries `/lock-public` with backoff until the snapshot shows the lock; Scheduler remains the no-client fallback.

---

## 11. Test plan

| Level | What | Where |
|---|---|---|
| Unit | scoring (spec examples 554/506), rope clamp, shuffle preservation, timeout-adjusted ranking (including fullscreen exclusion/all-excluded), room-code alphabet, token round-trip | `backend/src/lib/game.test.ts` (`vitest run`) + `backend/game_math.py` via `scripts/verify_logic.py` |
| Unit/UI | copy/cut/shortcut guards, editable-field exceptions, route overlay scoping, watermark label format, privacy shield visibility, host capture format/filename/error/recording cleanup; fullscreen helpers/hook (refresh gate, warning 1→2→3, coalescing, FINISHED no-op, retry, unmount release), Join fullscreen gesture and ALLOW/BLOCK policy | frontend `vitest run`: `contentProtection.test.ts`, `protection.test.ts`, `ProtectionLayer.test.tsx`, `hostCapture.test.ts`, `HostCaptureBar.test.tsx`, `LobbyPanel.test.tsx`, `fullscreen.test.ts`, `FullscreenGuard.test.tsx`, `Join.test.tsx` |
| Contract | no-leak: inspect every `PlayEvent` variant + every `publishPlay` call site, assert no `correctOption` except `QUESTION_LOCKED` | `scripts/verify_no_leak.py` (CI gate) |
| Integration | join cap (6th → 409), join/start race, public early-lock rejection, owner force-lock, double-submit → `duplicate:true`, lock idempotency, finish/submit race, tie-breaks, seat-pin resume, fullscreen warning cap/idempotency/FINISHED race + result exclusion across lock/admin/finish/state, BLOCK join rejection, IAM-vs-handler gate | `vitest run` (17 files, incl. `fullscreenWarning.test.ts`, `adminGet.test.ts`, `finishGame.test.ts`, `iam.test.ts`) + manual rehearsal checklist |
| Load | 100 → 500 simulated players; measure SLOs | `scripts/load_test.py` |
| Manual | 360 px player flow, projector admin flow, airplane-mode resume, same-phone seat resume, wrong-phone seat prompt, DevTools leak check | acceptance criteria in PRD §5 (FR-01/FR-05/FR-06/FR-101) |

---

## 12. Cost model (verified 2026-12-14 via Price List API, ap-south-1)

Assumes 200 students, 10 matches/month (2,000 player-sessions, ~24k HTTP req, ~50 k Event ops, ~12 k conn-min):

| Service | What we use | Price Mumbai | Use/month | /month |
|---|---|---|---|---|
| AppSync Events | Live push (`QUESTION_PUSHED`, `ROPE_UPDATE`, `LEADERBOARD`). 5 KB = 1 op | $1.00/M ops + $0.08/M conn-min (verified `APS3-EventAPI-Operation $0.000001`) | 50k ops + 12k min | ~$0.051 |
| API Gateway HTTP | `POST /join /submit /lock /start /fullscreen-warning`, `GET /state`. Throttle 1000 r/s, 2000 burst | $1.00/M requests | 24k req (+ negligible warnings) | ~$0.024 |
| Lambda arm64 256 MB | 12 fns, ~300 ms avg → 0.077 GB-s each. 1M req + 400k GB-s always free | $0.20/M + $0.00001667/GB-s | 24k req, ~1.8k GB-s | $0.00 |
| DynamoDB on-demand | 1 table `GAME#`. `Transact: Put A# + Update P# + Update META`. No scans/GSI | ~$1.25/M writes, ~$0.25/M reads (Mumbai +10%) | ~36k writes, ~20k reads | ~$0.02–0.05 |
| EventBridge Scheduler | 1 one-shot per question, auto-delete, DLQ | 14M invocations/mo free | ~100 schedules | $0.00 |
| Cognito | Admins only (students need no login) | 10,000 MAU free (Lite/Essentials) | ~5 users | $0.00 |
| S3 + CloudFront | Site bucket (OAC private) + `SiteCDN PriceClass_200`, Compress, 60 s error-TTL | $0.023/GB store + $0.085–0.11/GB egress | ~10 MB store + <1 GB egress (cached) | ~$0.03–0.08 |
| CloudWatch Logs | `/nimbus/*` 7-day retention + API access logs | 5 GB/mo free | <1 GB | $0.00 |

**≈ $0.10–0.21 per event-month, $0.00 idle (only ~$0.0002 S3 store).** 500 students ×10 ≈ $0.38/mo; 1,000×10 ≈ $0.68/mo — linear, no step cost. Live check 2026-12-14: quota `L-B99A9384=1000`, `Errors 0`, `Throttles 0` during 500-bursts. Corrections to earlier drafts: the AppSync Events free tier
(250K ops + 600K conn-min) **expires after 12 months** and post-Jul-2025 accounts get **≤$200 credits** instead;
DynamoDB's 25 RCU/WCU free tier is **provisioned-mode only** (on-demand is billed); Cognito free tier is
**10,000 MAU, not 50,000**; Amplify is plan-based with delivery **pause** at allowance (hence S3+CloudFront). Provisioned concurrency stays OFF — it would trade $0 idle for ~200 ms.

---

## 13. Deployment runbook

**Prerequisite (verified 2026-12-08):** the deploying identity must NOT sit under an explicit-deny
SCP. `aws sts get-caller-identity` succeeding is not enough — probe one read per service
(S3 `ListBuckets`, CFN `ListStacks`, DynamoDB `ListTables`, …). The previous org account
(`<aws-account-id>`, SCP `<org-scp-id>`) was fully denied — see `Status.md`. A new
`AdministratorAccess` identity was verified 2026-12-08 with all read probes passing and no SCP
deny; use it for deploy. Account IDs stay redacted in this repo by policy.

1. `cd backend && npm i && npm run build && sam build && sam deploy` (defaults in `samconfig.toml`;
   first run uses `--guided` to set the SAM artifact bucket). CI: `.github/workflows/pr-check.yml`
   (backend + frontend typecheck, vitest, python gates + `sam validate --lint`); auto-deploy on `main`:
   `deploy-backend.yml` (backend/shared) + `deploy-frontend.yml` (frontend/shared, `VITE_*` derived from
   stack outputs). Both deploy jobs are serialized on one `production` concurrency group and run on `main` only.
2. Create the admin user: `python3 scripts/provision_aws.py --create-admin host@campus.edu` (or
   `aws cognito-idp admin-create-user …` + permanent password). Confirm the inbox owns the address before
   marking it verified (`admin-update-user-attributes … Name=email_verified,Value=true`); self-service reset
   needs a verified email. Cognito's default email delivery is used; no custom SES setup is required.
   Create the player subscribe key: `aws appsync create-api-key --api-id <EventApiId> --expires <epoch>`,
   or `python3 scripts/provision_aws.py` (reuses a live key when one has >24 h left).
3. Frontend env comes from stack outputs automatically: `scripts/provision_aws.py` writes the git-ignored
   `frontend/.env` for local dev; the `deploy-frontend` workflow reads outputs and injects `VITE_EVENT_API_KEY`
   from the `production` secret. Manual equivalent: build with `VITE_*`, `aws s3 sync dist/`, then
   `aws cloudfront create-invalidation --distribution-id … --paths '/*'`.
4. Rotate predictably: the player subscribe key expires ≤365 days — set a calendar reminder.
   Set the owner inbox once: `vars.NOTIFICATION_EMAIL` (production env) or
   `--parameter-overrides NotificationEmail=you@example.com`; alarms + $1 budget notify that SNS topic.
5. Pre-demo: open a dry-run room 60 s before judging (warms Lambda), confirm the alarm topic has a
   confirmed subscription, start the fallback screen-recording.
6. Rollback: re-run the deploy workflows from the last green `main` SHA (or `git checkout <sha> && sam deploy`);
   rooms are ephemeral (TTL 24 h) so no data migration.
7. One-time log adoption: `/nimbus/<stack>/lambda/room-info` was created by Lambda (infinite retention)
   before it was added to the template. Delete it immediately before the deploy that introduces
   `RoomInfoLogGroup`, or that deploy's changeset fails on "already exists" (the stack rolls back safely;
   delete + redeploy recovers):
   `aws logs delete-log-group --log-group-name "/nimbus/nimbus-arena-dev/lambda/room-info" --region ap-south-1`.
   Retention is 7 days either way (verified live).

### Admin Cognito session behavior

The SPA sends the Cognito ID token to API Gateway because the HTTP API JWT authorizer is configured with the app-client audience. The public app client has no secret. The current tab stores the ID, access, and refresh tokens in `sessionStorage`; it refreshes near expiry and retries one API request after a 401. Sign-out clears browser state and calls Cognito `RevokeToken` for that refresh token. A refresh failure returns the admin to sign-in. The user pool allows only provisioned accounts, enables verified email as the account recovery mechanism, and requires a verified email on each admin account for self-service reset. Recovery responses do not reveal whether a username exists.

## 14. Risks & fallbacks

| Risk | Mitigation |
|---|---|
| Event API quirks (auth propagation, publish limits) | Hour-6 fallback: swap the `publish*()` adapter to API Gateway WebSocket; game logic untouched |
| No ordering guarantee | `seq` + snapshot-then-delta (§8) |
| Leaderboard > 240 KB event | Top-50 in event, full list over `GET /games/{id}` |
| 1000 WCU/s per partition | §3 ceiling; shard PK if exceeded |
| Scheduler disabled in region | Admin lock button + all-answered lock; active clients request `/lock-public` at countdown expiry; Scheduler remains the no-client fallback |
| Scheduler deadline delay | Scheduler has 60-second invocation precision even with flexible windows off; the player client retries `/lock-public` at countdown expiry with backoff, Scheduler remains the no-client fallback |
| Concurrent event sequence reuse | Resolved: every broadcast `seq` is atomically allocated (`lib/seq.ts` for join/submit, `ALL_NEW` for start/next/lock/finish), so concurrent events never share a `seq`. Clients still repair via snapshot on a `seq` gap. |
| Cold-start latency | Cold starts remain measurable and the submit SLO is unmet. Provisioned concurrency is disabled; review its recurring cost before enabling it. Alarms + budget notify the SNS topic once `NotificationEmail` is a real inbox. |
| Fullscreen API limits | Browsers such as iPhone Safari lack page fullscreen; hosts choose per-room `ALLOW` (exempt) or `BLOCK` (refuse join). Fullscreen/warning enforcement is best-effort browser deterrence (capability flag is client-reported), while the server still enforces the 3-warning cap and excludes those players from every ranked output. |
| Lambda account quota | Current regional concurrency quota is 10; higher bursts returned 503. Request to increase to 1,000 is open with AWS; repeat 100–500 player load tests after approval |
| IAM scope | DynamoDB actions are restricted per Lambda to handler access patterns. Submit's `lambda:InvokeFunction` permission is scoped to `SchedulerLockFn` |
| Demo network failure | Pre-recorded video |

## 15. Verification results

| Gate | Result |
|---|---|
| 2026-12-27 Live Quiz fullscreen enforcement (`feat/content-protection`, not yet deployed) | Added join-time fullscreen request, refresh-safe **Enter fullscreen** gate, explicit-exit/visibility warning coalescing, blocking guard, 3-warning server cap with idempotent `eventId` + META `FINISHED` `ConditionCheck`, exclusion from live/final boards and winner/finale, host per-room `ALLOW`/`BLOCK` unsupported-browser policy, admin excluded-player notice, and `POST /games/{id}/fullscreen-warning` (new Lambda + least-privilege IAM). Verified locally: backend typecheck/build clean, 17 files / 105 tests; frontend typecheck/build clean, 11 files / 71 tests; `verify_no_leak.py` + `verify_logic.py` PASS. Live deploy/smoke pending. |
| 2026-12-23 content protection & host capture (`feat/content-protection`) | Added app-wide copy/cut suppression with editable-field exceptions, player/public tiled trace watermark + print block + hidden-tab privacy shield, host-only Capture PNG / Record screen controls (native `getDisplayMedia` + canvas/`MediaRecorder`, validated admin-session gating), and removed both host copy-link buttons while keeping QR + visible URL. Best-effort visually; no backend/AWS/shared changes. Frontend typecheck + build clean, 8/8 test files / 49/49 tests; `verify_no_leak.py` PASS. Browser verified at 390×844 and 1280×900: no horizontal overflow, watermark/privacy shield/print block only on player/public routes, host routes clean, inputs type/select/paste, copy/cut blocked, capture cancel/error and recording cleanup paths covered; OS capture remains unblocked by design. |
| 2026-12-14 integration-audit remediation (`fix/integration-audit-green`) | `JoinFn`+`GetStateFn` IAM gaps closed (verified missing on live roles) + `iam.test.ts` CI gate; `N#` atomic nickname reservation; realtime `data`-array decode + `connection_ack`-gated subscribe + error-frame handling + per-channel auth gating; snapshot-first `useRealtime` with 5 s live poll; room-keyed remounts; device-aware smoke/load harnesses + contract gate; frontend typecheck in `pr-check`; shared `production` deploy concurrency + main-only guard; owner-only `/lock-public` response; scheduler round-up + early-fire retry; publish `AbortSignal`; atomic publish `seq`; `quizQuestionsPresented` + shared response types; finish idempotency; SNS alarm topic + `AlarmActions`; `PriceClass_200`; CloudFront `Compress` + error-cache TTL; room-info 7-day retention (live); `verify_no_leak.py` 1b/1d repaired; Python/TS half-second rounding aligned; dead frontend code + unused deps removed; react-router-dom 7 + zod 4; `vitest` 5.1.2 aligned (frontend audit clean). Backend: typecheck clean, 79/79 vitest; frontend: typecheck + 5/5 tests + build clean; all Python gates PASS; `sam validate --lint` valid. Deploy verification (live smoke of resume/`resumed:true`, realtime frames, alarm delivery) is the remaining step before merge |
| `npm run typecheck` | clean |
| `npm run typecheck` | clean |
| `npm run build` + `vitest run` | build OK; 10/10 tests pass (incl. normalized rope) |
| `python3 scripts/verify_logic.py` | PASS (spec 554/506, rope, shuffle, ranking) |
| `python3 scripts/verify_no_leak.py` | PASS (incl. play-channel team-score check) |
| `sam validate --lint` | valid SAM Template |
| 2026-12-09 local backend audit | `npm run build`, typecheck, Vitest 12/12, `npm audit` (0 findings), both Python gates, `sam validate --lint`, `sam build`, and `git diff --check` pass |
| 2026-12-09 AWS deployment | CloudFormation `UPDATE_COMPLETE`; API access logs, 7-day log retention, throttling, six alarms, encrypted scheduler DLQ, scoped IAM, and rebuilt Lambda bundles deployed |
| 2026-12-09 live route/scheduler flow | Cognito create → join → start → state → submit → admin state → finish passed; `NextFn`, HTTP `LockFn`, and `SchedulerLockFn` exercised in the two-question flow; schedule auto-delete/retry/DLQ settings verified; temporary user, game rows, and schedules removed |
| 2026-12-09 response sample | Warm submit 869 ms client-side, API integration 403 ms; eight warm state reads p50 468 ms / p95 787 ms. Diagnostic only; submit SLO <250 ms is not met and 500-player/WebSocket delivery tests remain pending |
| 2026-12-09 concurrency checks | 10 players / 8 workers: 10/10 joins and answers accepted; submit p50 1,319 ms, p95 1,655 ms. 100 players / 25 workers: 72/100 joins; HTTP 503s traced to account Lambda concurrency quota 10. Quota increase to 1,000 is open with AWS. |
| 2026-12-09 operations cleanup | Five stale one-shot schedules deleted; 10 legacy Lambda groups and the AppSync group now have seven-day retention; no test schedules remain |
| Local backend/AWS-template audit (2026-12-08) | backend typecheck/build clean; frontend typecheck clean; 12/12 unit tests; both Python gates PASS; `sam validate --lint` + `sam build` pass; load-test script compiles; changes are local and not deployed |
| `aws sts get-caller-identity` (new) | OK → `AdministratorAccess` user, region ap-south-1 (IDs redacted) |
| Service read probes (new) | S3/CFN/DDB/Lambda/AppSync/APIGW/Scheduler/Cognito/Budgets all pass — no SCP deny |
| Live deploy 2026-12-08 | stack `nimbus-arena-dev` CREATE_COMPLETE (pass 2: CORS on SiteCDN); admin user + play key created; quiz + tug smokes PASS; 10/10 concurrent joins; site 200 on `/`, `/join/:code` |
| Frontend 2026-12-08 | `typecheck` + `build` clean (3D in lazy chunk, player bundle 260 KB); 390 px + arena screenshots; CDP mock admin flow 0 JS errors; deployed to SiteBucket + invalidated |
| Cognito admin auth 2026-12-09 | Frontend typecheck/build + SAM validate/build pass; isolated CloudFormation update completed without replacements; verified-email recovery and token revocation settings confirmed live; existing admin account has a verified email; deployed frontend bundle contains the expected client id and reset UI; no owner password/code used for live sign-in test |

