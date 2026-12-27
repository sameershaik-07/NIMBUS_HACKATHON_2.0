# NIMBUS Arena — Product Requirements Document (PRD)

**Version:** 1.0 · **Event:** NIMBUS BUILDATHON 2.0 · **Client:** AWS Student Builder Group, RGUKT Ongole
**Source of truth for behavior.** For how it is built, see `docs/SRS.md`. For how to work in the repo, see `AGENTS.md`.

---

## 1. Purpose & strategic objective

NIMBUS Arena is a responsive, mobile-first web platform that hosts two real-time multiplayer event games —
**Game 1: Online Tug of War ("Tug of Quiz")** and **Game 2: Live Quiz** — controlled from one admin projector dashboard.

It exists so the AWS Student Builder Group can reuse it for campus workshops and tech fests. That drives three product priorities:

1. **Zero-lag synchronization** across dozens to hundreds of concurrent mobile browsers.
2. **Zero-friction mobile onboarding** — no player accounts; join via QR/link + nickname.
3. **~$0 idle infrastructure cost** — serverless, pay-per-use, minimum one AWS service.

## 2. Non-goals (explicitly out of scope for v1)

- No player accounts, passwords, or social login. Players are identified by a per-game secret token plus a stable per-phone device id (seat pin, `x-device-id`); no personal data is collected.
- No native apps. One responsive web app for mobile players + desktop admin.
- No cross-game tournaments, persistent seasons, or global leaderboards. Each game room is self-contained and auto-expires after 24 h (DynamoDB TTL).
- No in-game chat, voice, or video.
- No offline play. A network connection is required; refresh/reconnect resumes, offline answering does not.
- No DRM or OS-level capture blocking. Copy/selection friction, trace watermarks, print blocking, and the hidden-tab shield are best-effort browser deterrence only; OS screenshots, external screen recorders, and DevTools cannot be blocked by a web app.
- No OS-level kiosk or device-lock mode. Live Quiz fullscreen enforcement uses the browser Fullscreen API; browsers without it (for example iPhone Safari) are governed per room by the host (`ALLOW` or `BLOCK`).

## 3. Personas & access control

| Persona | Device | Auth | Can do |
|---|---|---|---|
| **Event Admin (host)** | Laptop → auditorium projector (desktop 16:9) | Required: AWS Cognito username/password (admin-only user pool, CLI-provisioned); verified email password recovery | Create rooms (including the Live Quiz unsupported-browser policy), upload question banks, show join QR/link, start/lock/advance/finish games, watch rope + leaderboard on the big screen, and use host-only Capture PNG / Record screen controls |
| **Student Player** | Personal smartphone browser (Chrome Android / Safari iOS, 4G/5G/Wi-Fi) | None — joins via QR/link + nickname; receives a secret `playerToken` in `localStorage` and mints a stable device id that pins the seat to that phone | Join a team (Tug) or the solo field (Quiz, in fullscreen), answer questions with large touch targets, resume after refresh/drop, re-enter fullscreen after a refresh |

## 4. Core user journeys

### J0 — Admin account access and recovery
1. Admin signs in with the provisioned Cognito account; first-time temporary passwords require setting a permanent password.
2. If the password is forgotten, Cognito sends a reset code to the account's verified email; the admin confirms the code and chooses a new password.
3. The browser keeps the Cognito session for the current tab, refreshes short-lived tokens while the refresh token is valid, and revokes the session on sign-out.

### J1 — Admin runs a Tug of War round
1. Admin logs in → creates a Tug room → uploads CSV/JSON bank → sees Room Code + QR on projector.
2. Students scan, enter nicknames, pick Team A/B (live counts shown; warn if unbalanced).
3. Admin clicks **Start** → every player gets the full bank in their own shuffled order.
4. Players race simultaneously. Admin screen shows the rope pulling live with each correct answer.
5. When all players finish (or admin force-finishes), the rope-crossing animation + winner banner play on the admin screen only; player phones show their personal win/lose art + result text, never the rope.

### J2 — Admin runs a Live Quiz round
1. Admin logs in → creates a Quiz room with a time limit (60 s / 120 s) and chooses whether phones without the Fullscreen API may join (`ALLOW`, default) or are blocked (`BLOCK`) → uploads bank → shows QR.
2. Students scan + enter nicknames (no teams). Joining opens fullscreen; a blocked unsupported browser sees a clear "use Chrome, Edge or Firefox" message instead of a seat.
3. Admin clicks **Start** → Q1 broadcasts to every phone with a synced countdown.
4. Players answer once before the timer ends while staying in fullscreen. Admin sees `Answered: n / total` live.
5. Server locks the question when everyone answered **or** the timer expires → live leaderboard updates (players with 3 fullscreen warnings are left off) → admin clicks **Next** → repeat → final podium.
6. Once the server marks the room `FINISHED`, fullscreen warnings stop counting; the player stays in fullscreen through the finale until they leave the Play screen. Players who used all 3 warnings see a "Not listed in the results" finale instead of a win/loss card.

### J3 — Player joins and plays (both games)
1. Scan QR / open link → enter nickname (+ team for Tug) → land on lobby/waiting screen. A nickname already taken in the room returns `409` — pick another name. Live Quiz requests fullscreen inside the Join tap; if the browser denies it, no seat is created.
2. Game starts automatically on their phone (via real-time event).
3. Answer with ≥48 px touch targets. Double-taps are safe (idempotent scoring).
4. Refresh or lose 4G mid-game → reopen link → resume exactly where they left off (token in `localStorage` + `GET /state` snapshot + `seq`-ordered events). Rejoining from the same phone resumes the same seat (`resumed:true`, no extra headcount); opening the seat from a different phone is rejected with a "rejoin from the phone that took the seat" message. On a Live Quiz, a refresh/rejoin that is not fullscreen shows an **Enter fullscreen** gate before quiz content and consumes no warning; only an explicit exit while the room is live counts.
5. Leaving fullscreen or hiding the tab/app during a live Live Quiz shows a blocking "Return to fullscreen" overlay (question content stays hidden) and consumes one of 3 warnings; the paired events coalesce into one warning. The third warning marks the player excluded from all results while still letting them watch and answer unranked.
6. If the room is unreachable, the player gets a **Try again** card (in-place retry) instead of a dead end; the seat survives in `localStorage`.

## 5. Functional requirements

### 5.1 Core platform

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-01 | Single responsive web app with routes `/`, `/join/:roomCode`, `/play/:roomCode`, `/admin/*` | No horizontal scroll at 360 px width; admin dashboard usable at 1280 px+; player flows completable one-handed |
| FR-02 | Room creation yields a 6-char Room Code (unambiguous alphabet, no `0/O/1/I/L`), join URL, and QR | Code matches `^[A-Z2-9]{6}$`; QR scans to the join URL on stock camera apps |
| FR-03 | Question bank upload via JSON/CSV with template + client-side preview and server-side re-validation | Invalid files rejected with field-level errors; max 200 questions; each item has text + 4 options + `correctOption` |
| FR-04 | Real-time sync of joins, starts, questions, locks, scores, rope, leaderboard, game-over to all connected clients | Measured p95 publish→receive < 300 ms in load test (see SRS §10); zero lost events at 500 players |
| FR-05 | Mobile reconnect/resume without re-entry of nickname | Refresh mid-question → playable again in < 2 s with score intact; same-phone rejoin resumes the seat with no extra headcount; wrong-phone seat access shows a rejoin prompt, never another player's state |
| FR-06 | `correctOption` never reaches a player client before the lock event | Automated no-leak test green (inspects every `PlayEvent` variant + every `publishPlay` call site); staging DevTools check on demo day |

### 5.2 Game 1 — Online Tug of War

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-101 | Exactly two teams, 1–5 players each; server enforces the cap atomically | 6th join to a full team returns 409; concurrent double-joins cannot exceed 5; duplicate nickname returns 409 name-taken (atomic `N#` reservation — concurrent same-name joins admit exactly one); same-device rejoin resumes (`resumed:true`) without growing either count |
| FR-102 | On Start, every player receives the full bank in an independently shuffled (Fisher-Yates) order | 2 players × 10 questions → 20 scored submissions; orders differ (probabilistically) per player |
| FR-103 | Simultaneous self-paced race; no waiting on teammates/opponents | Player B can finish while Player A is on Q2; both scores count |
| FR-104 | Correct = +N points (default 10) to the player's team and a visible rope pull; wrong = 0 pts, no rope movement | Rope offset = `clamp((B−A) × 4 / pointsPerQuestion, −100, +100)` — 1 correct answer always pulls 4 units; clamps at ±100 |
| FR-105 | Live rope + winning animation render on the admin projector only (problem-statement rule); player phones show their team tag, personal score and answered progress, never the rope | Player event frames carry `ROPE_UPDATE` (scores + offset, no answers) for future use but the player UI does not render the rope; `GAME_OVER` carries winner text, never team scores |
| FR-106 | Round ends when all players finish, or admin force-finishes. Highest team score wins; ties broken by lower combined answer time | Forced tie in test → faster team declared winner; `GAME_OVER` broadcast on both channels |

### 5.3 Game 2 — Live Quiz

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-201 | Individual competition, no teams; 50–500+ concurrent players | Load test with 500 simulated players completes 10 questions with 0 lost events |
| FR-202 | Admin-paced synchronized rounds: Start → broadcast Q with synced countdown (10–600 s configurable) → lock on all-answered or timeout → leaderboard → Next → final podium | When all players answer, the scoring request returns its answer acknowledgement while an idempotent background lock publishes results. At countdown expiry the client requests lock and the server validates arrival time; EventBridge Scheduler is the fallback. Only the room owner can lock early. Scheduler-only locking can be delayed by up to 60 seconds. |
| FR-203 | Speed scoring: wrong/timeout = 0; correct = `500 + max(0, round(T − elapsedSec))` where `elapsedMs` is measured from API Gateway arrival time | 60 s timer: 6 s → 554 pts; 54 s → 506 pts (spec examples reproduce exactly); cold starts cannot distort scores |
| FR-204 | Cumulative leaderboard ranked by total score DESC, tie-break by total answer time ASC; shows rank, name, score, total time | Forced score tie → faster player ranks higher; each missed question adds `T×1000` ms to derived ranking time without a per-player timeout write |
| FR-205 | Leaderboard event capped at top 50 (240 KB event limit); full list available over HTTP | 500-player leaderboard event stays under limit; admin screen can still show full list via `GET /games/{id}` |
| FR-206 | Live Quiz fullscreen enforcement: join requests fullscreen from the user gesture and keeps it through the finale; leaving fullscreen hides quiz content behind a blocking overlay with **Return to fullscreen** | Join cannot create a seat if fullscreen is denied; explicit exits during `LOBBY`/`ACTIVE`/`QUESTION_RESULTS` show the overlay and hide lobby/question/results content; a paired `fullscreenchange` + hidden `visibilitychange` counts as one warning; after refresh/rejoin without fullscreen an **Enter fullscreen** gate appears with no warning consumed; warnings stop once the status is `FINISHED`, fullscreen remains until leaving Play, and leaving Play releases fullscreen without counting; Tug of War is unchanged |
| FR-207 | Live Quiz warning limit and exclusion: 3 persisted fullscreen warnings remove the player from every result | Warnings are stored on the player row through an idempotent `eventId` endpoint; the player snapshot reports `fullscreenWarnings`, `excludedFromResults`, and `unsupportedBrowserPolicy`; players with ≥3 warnings are omitted from the live admin leaderboard, admin snapshot, final `GAME_OVER` leaderboard, and player `finale` winner text; if all players are excluded the winner text is `Game over`; an excluded player can still watch and answer but never appears ranked |
| FR-208 | Host-selectable policy for browsers without the Fullscreen API, chosen per Live Quiz room at creation | `unsupportedBrowserPolicy: "ALLOW"` (default) admits unsupported browsers without fullscreen enforcement and shows an explanatory note; `"BLOCK"` rejects joins reporting `supportsFullscreen:false` with `409` and disables Join in the UI; the policy is returned by room info and snapshots; Tug rooms always treat it as `ALLOW` |

### 5.4 Content protection & host capture (best-effort UI)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-301 | Copy/cut deterrence on every route, for players and host | `copy`/`cut` events and Ctrl/Cmd+C/X are blocked, including from inputs; page text is not selectable; context menu and drag are blocked outside editable targets; inputs, textareas, and contenteditable fields remain typeable, selectable for editing, and pasteable; host copy-link buttons are removed while QR + visible join URL remain |
| FR-302 | Player/public traceability overlays | Player and public routes show a tiled, non-interactive watermark (`PLAYER/GUEST · room code · compact nickname · tab session code · local HH:MM`), block printing, and show a privacy shield while the tab is hidden; host routes `/admin*` keep clean capture frames with no watermark, print block, or privacy shield |
| FR-303 | Host-only capture and recording | Capture PNG and Record screen render only after a validated admin session; native screen picker captures a PNG or records via `MediaRecorder` with VP9/VP8/WebM→MP4 fallback; downloads use timestamped room-scoped filenames; tracks stop and object URLs revoke on completion/unmount; unsupported, cancelled, and failed captures show inline plain-language messages |
| FR-304 | Honest protection boundary | Content protection itself (FR-301–303) needs no backend, AWS, or shared-contract changes; browser screenshots/recording remain possible outside the app and the UI does not claim DRM or OS-level enforcement. Live Quiz fullscreen enforcement (FR-206–208) is likewise browser-level deterrence, not a kiosk or anti-cheat guarantee: a patched client could misreport fullscreen capability or skip events, while the server still enforces the 3-warning cap and result exclusion |

## 6. Evaluation rubric traceability

| Criterion (weight) | How NIMBUS Arena guarantees it |
|---|---|
| Complete working game + real-time sync (30%) | End-to-end AppSync Events broadcast, atomic DynamoDB transactions, server-anchored timers, snapshot+`seq` reconnect; designed for 500 players, load measurement pending (see SRS §10–11) |
| Client requirements + cost-minimal architecture (20%) | Every FR above maps to the problem statement; serverless pay-per-use ≈ $0.05–0.15/event-month (SRS §12 model, re-verify before demo), $0 idle; ≥1 AWS service (actually 7: AppSync Events, Lambda, API Gateway, DynamoDB, Cognito, S3, CloudFront, + EventBridge Scheduler) |
| Equal team contribution (20%) | Clean frontend/backend split (`frontend/` vs `backend/`, contract in `shared/`); protected `main`, `feat/*` branches, PR reviews, conventional commits; each teammate demos their own half (frontend half reserved for second contributor) |
| Mobile responsiveness (15%) | Mobile-first hand-written CSS, ≥48 px targets, no horizontal overflow; device matrix (Chrome Android + Safari iOS) to be recorded before demo |
| UI & innovation (15%) | Spring-physics rope, confetti winner + podium, live answer-count bar, QR lobby, drag-and-drop bank uploader |
| Bonus: GitHub workflow | Branch protection (`verify` status check + linear history), PR template, PR reviews requested, rebase merge, CI (backend + frontend typecheck, vitest, no-leak + harness-contract gates) |
| Bonus: extra AWS services | AppSync Events + DynamoDB + Lambda + API Gateway + Cognito + S3 + CloudFront + EventBridge Scheduler, each justified in SRS §12 |

## 7. Success metrics (demo day)

- Both games run end-to-end on real phones with zero manual refreshes.
- p95 submit→ack < 250 ms; p95 publish→receive < 300 ms (measured, printed in SRS).
- These are targets, not established results; see the dated live measurements and limitations in SRS §10.
- 0 duplicate scores under double-tap + retry; 0 lost events at 500 players.
- DevTools shows no answer key in player frames and no admin events on player connections.
- Each teammate explains their half in ≤3 minutes.

## 8. Open questions / admin decisions (pre-event)

1. Points per Tug question (default 10) — confirm with organizers.
2. Quiz time limits offered (default 60/120 s) — confirm.
3. Admin contact email for the $1 AWS Budget alarm (template defaults to `admin@example.com`).
4. Region: default **ap-south-1 (Mumbai)**; switch to ap-south-2 only after the 15-min service check passes.
5. Sample question banks (AWS/Python) to preload into S3 before demo.
