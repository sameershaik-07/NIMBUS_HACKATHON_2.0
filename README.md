# ⚡ NIMBUS Arena

[![AWS SAM](https://img.shields.io/badge/AWS-SAM-FF9900?logo=amazonaws&logoColor=white)](https://aws.amazon.com/serverless/sam/)
[![AWS Lambda](https://img.shields.io/badge/AWS-Lambda%20Node22-FF9900?logo=awslambda&logoColor=white)](https://aws.amazon.com/lambda/)
[![AppSync Events](https://img.shields.io/badge/AWS-AppSync%20Events-FF9900?logo=amazonaws&logoColor=white)](https://aws.amazon.com/appsync/)
[![Amazon DynamoDB](https://img.shields.io/badge/AWS-DynamoDB-4053D6?logo=amazondynamodb&logoColor=white)](https://aws.amazon.com/dynamodb/)
[![AWS Cognito](https://img.shields.io/badge/AWS-Cognito%20Auth-DD344C?logo=amazonaws&logoColor=white)](https://aws.amazon.com/cognito/)
[![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

> Serverless real-time multiplayer for campus events — **Tug of War** and **Live Quiz**.

Broadcast-only realtime on AWS AppSync Events: Lambda is the sole publisher (IAM SigV4
`POST /event`), clients subscribe only. All client→server traffic goes through API Gateway
HTTP + Lambda. One DynamoDB table, room code = `gameId`, no native WebSocket handlers.

**Status:** backend is LIVE on AWS (`nimbus-arena-dev`, ap-south-1) with both smokes passing;
frontend is built, deployed to the stack's CloudFront URL, and verified headless. One console
step left: copy the play subscribe key value (see [`Status.md`](Status.md)).

---

## 📋 Table of Contents

- [High-Level Design (HLD)](#-high-level-design-hld)
- [Low-Level Design (LLD)](#-low-level-design-lld)
- [System Architecture & Workflow](#-system-architecture--workflow)
- [Key Features & Highlights](#-key-features--highlights)
- [Git Branching & Workflow Strategy](#-git-branching--workflow-strategy)
- [API Contracts & JSON Examples](#-api-contracts--json-examples)
- [Database Schema & Platform ID Design](#-database-schema--platform-id-design)
- [SAM-Managed Table & TTL](#-sam-managed-table--ttl)
- [GitHub Actions CI/CD Pipeline & Secrets](#-github-actions-cicd-pipeline--secrets)
- [Security & Production Hardening](#-security--production-hardening)
- [Troubleshooting & Diagnostic Matrix](#-troubleshooting--diagnostic-matrix)
- [Deployment Rollbacks & Log Auditing](#-deployment-rollbacks--log-auditing)
- [Local Setup Guide](#-local-setup-guide)
- [Cost](#cost-model--re-verify-before-demo)
- [HTTP API](#-http-api)
- [Repository layout](#-repository-layout)
- [Documentation](#-documentation)
- [Team](#-team)
- [License](#-license)

---

## 🏗 High-Level Design (HLD)

Global architecture: player/host browsers, CloudFront hosting, Cognito admin boundary, API
Gateway ingress, ten Lambda handlers, EventBridge Scheduler fallbacks, AppSync Events
broadcast fan-out, and a single DynamoDB table. Clients never publish — Lambda is the sole
event publisher (IAM only); players subscribe to `/play/*`, the host to `/admin/*`.

```mermaid
flowchart TD

subgraph Clients["Clients"]
    Player["Player phones (React SPA)"]
    Host["Host projector (React SPA + Cognito)"]
end

subgraph Hosting["Hosting"]
    CF["CloudFront + S3 SiteBucket"]
end

subgraph AuthN["Identity and Authentication"]
    Cognito["Cognito User Pool (admins only)"]
end

subgraph Ingress["API Ingress"]
    HTTP["API Gateway HTTP API"]
end

subgraph Compute["Serverless Compute - Node 22"]
    Create["createGame - join - roomInfo"]
    State["getState - adminGet"]
    Flow["start - next - lock - schedulerLock - submit - finish"]
end

subgraph Realtime["Realtime Broadcast Only"]
    Events["AppSync Events API"]
end

subgraph Data["Persistence and Timers"]
    DDB[("DynamoDB Single Table")]
    Sched["EventBridge Scheduler"]
end

Player -->|"HTTPS site"| CF
Host -->|"HTTPS site"| CF
Player -->|"REST + player token"| HTTP
Host -->|"REST + Cognito JWT"| HTTP
HTTP -->|"Cognito authorizer (admin routes)"| Cognito
Create -->|"Put / TransactWrite"| DDB
State -->|"Get / Query / BatchGet"| DDB
Flow -->|"TransactWrite + seq bump"| DDB
Flow -->|"SigV4 POST /event (sole publisher)"| Events
Events -->|"subscribe /play/{id}"| Player
Events -->|"subscribe /admin/{id} + answer key"| Host
Flow -->|"schedule per-question lock"| Sched
Sched -->|"deadline fires"| Flow
```

Every broadcast carries a monotonic `seq` (atomically allocated: `ALL_NEW` on the
state-changing write, or one atomic `ADD #seq :one` per join/submit shared by that change's
play + admin publishes); clients apply `GET /state` first, drop events with `seq ≤ snapshot.seq`,
and re-`GET /state` on a `seq` gap. All timestamps are server-side (`requestContext.timeEpoch`),
never client clocks.

---

## 🔍 Low-Level Design (LLD)

### LLD-1 — Join, seat pin, and resume

```mermaid
sequenceDiagram
    autonumber
    actor Player as Player phone
    participant UI as React SPA
    participant API as API Gateway HTTP
    participant Join as join Lambda
    participant DDB as DynamoDB Single Table

    Player->>UI: Open /join/{code}, nickname + team
    UI->>UI: Mint stable deviceId (localStorage nimbus.device.v1)
    UI->>API: POST /join {roomCode, nickname, team?, deviceId}
    API->>Join: Invoke (public route, zod validation)
    Join->>DDB: Get META (room must be LOBBY, cap check)
    alt Same device rejoin (deviceId match)
        Join->>DDB: Update P# (rotate tokenHash, refresh ttl) — no new row
        Join-->>UI: 200 {playerToken, resumed:true, snapshot}
    else Nickname already taken (case-insensitive)
        Join-->>UI: 409 {error: name taken}
    else Fresh seat (team cap enforced atomically)
        Join->>DDB: TransactWrite Put P# + Update META counts + Put N# nickname reservation
        Join-->>UI: 201 {playerToken, snapshot}
    end
    UI->>UI: Save token (nimbus.{code}.token), go /play/{code}
    UI->>API: GET /state?gameId= + Bearer token + x-device-id
    API->>DDB: authPlayer (tokenHash + device pin) → snapshot + seq
```

### LLD-2 — Quiz question lifecycle (tug notes inline)

```mermaid
sequenceDiagram
    autonumber
    actor Host as Host projector
    actor Player as Player phone
    participant API as API Gateway HTTP
    participant L as start/next/lock/submit Lambdas
    participant DDB as DynamoDB Single Table
    participant EV as AppSync Events
    participant SCH as Scheduler

    Host->>API: POST /games/{id}/start (Cognito JWT)
    API->>L: start: flip LOBBY→ACTIVE, arm per-question lock
    L->>SCH: scheduleLock(deadline = now + timeLimitSec)
    L->>DDB: seq bump + QUESTION_PUSHED
    L->>EV: Publish /play QUESTION_PUSHED (no answer key)
    EV-->>Player: Event (seq > snapshot.seq applies)
    Player->>API: POST /submit {qId, option} + token + x-device-id
    API->>L: submit: arrival time from timeEpoch, speed score
    L->>DDB: TransactWrite Put A# (attribute_not_exists) + Update P# + META
    alt Duplicate submit (same A# exists)
        L-->>Player: 200 {accepted:true, duplicate:true, recorded score}
    else First submit
        L-->>Player: 200 {accepted:true, correct, points, yourTotal, seq}
    end
    Host->>API: POST /lock (owner early) or deadline/all-answered path
    API->>L: lock: DynamoDB repeats readiness condition atomically
    L->>DDB: QUESTION_RESULTS + reveal
    L->>EV: Publish QUESTION_LOCKED (answer key now safe) + LEADERBOARD
    Host->>API: POST /next → repeat per question, then finished:true
    Note over Host,Player: Tug differs: self-paced pulls, full bank on /state,<br/>rope math server-side, finish when all done or host ends it
```

---

## ⚙ System Architecture & Workflow

1. **Single Page Application**: Vite 6 + React 18 SPA served from S3 via CloudFront; player routes (`/join`, `/play`) need no account, host routes (`/admin`) need Cognito sign-in.
2. **Identity boundary**: Cognito User Pool holds admins only. Players are identified by a per-game secret token + a stable per-phone device id — no player accounts, no personal data.
3. **API ingress**: API Gateway HTTP API with a CORS allow-list (CloudFront origin + localhost dev) and a Cognito JWT authorizer on admin routes; player routes are public at the edge and authorized in code.
4. **Serverless engine**: twelve Node 22 Lambdas (one file per route, shared `lib/`); `finishGame()` in one place is the only finisher; publish calls are bounded by `AbortSignal` timeouts and publish failures never fail the HTTP response — clients converge via `GET /state` + `seq`.
5. **Broadcast-only realtime**: AppSync Events with IAM-only publish; `/play/*` subscribes via API key or Cognito, `/admin/*` via Cognito only. Snapshot-first protocol (snapshot awaits before subscribing) with polling fallback when the socket is unavailable, plus a slow poll while live to repair a dropped frame.
6. **Speed scoring**: arrival time from `requestContext.timeEpoch`; base 500 + up to 500 by remaining time, 500 ms grace; tug rope `(B−A)×4/pointsPerQuestion`, clamped ±100.
7. **Timers**: EventBridge Scheduler arms one self-deleting lock per quiz question (60 s precision — a fallback, not a sub-second timer); the client `/lock-public` countdown call covers the gap; submissions queue idempotent scheduler work asynchronously.
8. **Storage**: one DynamoDB table (`GAME#` PK; `META` / `Q#` / `P#` / `A#` / `N#` SKs, no GSIs, no scans), 24 h TTL on game rows, on-demand billing.

---

## ✨ Key Features & Highlights

- **Two games, one room code**: Tug of War (5v5 rope, shuffled per-player order) and Live Quiz (solo, speed-scored, fullscreen-enforced with 3-warning result exclusion and a host `ALLOW`/`BLOCK` policy for browsers without fullscreen).
- **Zero-friction join**: QR/link + nickname (+ team picker with live counts); 6-char unambiguous codes.
- **Single-session seat pin**: same phone rejoining resumes its seat (`resumed:true`, no double headcount); taken nicknames get a clear 409; seats opened from another phone get a rejoin prompt, never чужой state.
- **Recoverable player errors**: unreachable rooms show an in-place **Try again** card instead of a dead end; host links always use the shareable server-issued URL.
- **Host projector console**: QR + live counts, start/lock/next/finish, answer key visible host-only, full leaderboard, golden-draw closer.
- **Fairness rails**: exactly-once scoring (`Put A#` + `condition attribute_not_exists` in one transaction), atomic team caps, owner-only early lock with the guard repeated in DynamoDB.
- **Collection shelf**: sticker awards on finals, persisted per device.
- **Verified live**: quiz + tug end-to-end on real phones via Playwright (1 admin + isolated player contexts), 0 console errors.

---

## 🌿 Git Branching & Workflow Strategy

Protected `main`, short-lived branches, rebase-and-merge (linear history), ≥1 peer review.
Conventional commits (`feat:`, `fix:`, `docs:`, `infra:`, `test:`); both teammates commit
across the buildathon. CI (`pr-check`) gates every PR; backend/frontend deploy on `main`.

```mermaid
flowchart LR
    main["main - protected, deploys"]
    feat["feat/* - features"]
    fix["fix/* - bug fixes"]
    docs["docs/* - docs only"]

    feat -->|"PR + review, rebase-merge"| main
    fix -->|"PR + review, rebase-merge"| main
    docs -->|"PR + review, rebase-merge"| main
```

---

## 🔌 API Contracts & JSON Examples

Base: `HttpApiUrl` stack output (`https://<api-id>.execute-api.ap-south-1.amazonaws.com`).
Room codes match `^[A-Z2-9]{6}$`. Player calls carry `Authorization: Bearer <playerToken>`
(`base64url(gameId.playerId.secret)`) plus `x-device-id`. Errors are `{error: string}`.

### 1. Join a room (`POST /join`)

```http
POST /join HTTP/1.1
Content-Type: application/json

{
  "roomCode": "Q7THRM",
  "nickname": "PullA",
  "team": "A",
  "deviceId": "9e2a4aa3-a4a8-43ee-aef2-6eb41127276c"
}
```

```json
{
  "playerId": "p-4d40b0f7981c",
  "playerToken": "UTdUSFJNLnAtNGQ0YjBmNzk4MWMuby1sREJNT0lERTEzWEwxSGdOa25RTEV2d1B6ajFqaUw",
  "gameId": "Q7THRM",
  "gameType": "TUG_OF_WAR",
  "team": "A",
  "snapshot": { "gameId": "Q7THRM", "status": "LOBBY", "team": "A", "score": 0, "questionCount": 3, "seq": 6 },
  "resumed": true
}
```

`resumed:true` appears only on same-device rejoins. Full team → `409 Team A is full (max 5)`;
taken nickname → `409`; started room → `409 Game already started`.

### 2. Player snapshot (`GET /state?gameId=Q7THRM`)

```http
GET /state?gameId=Q7THRM HTTP/1.1
Authorization: Bearer <playerToken>
x-device-id: 9e2a4aa3-a4a8-43ee-aef2-6eb41127276c
```

```json
{
  "gameId": "Q7THRM",
  "gameType": "TUG_OF_WAR",
  "status": "ACTIVE",
  "team": "A",
  "score": 20,
  "answeredCount": 2,
  "questionCount": 3,
  "order": ["q3", "q1", "q2"],
  "bank": [{ "qId": "q3", "text": "How many players fit on one rope team?", "options": { "A": "3", "B": "4", "C": "5", "D": "8" } }],
  "seq": 14
}
```

The bank carries `qId/text/options` only — never `correctOption`. Wrong device → `401`.

### 3. Submit an answer (`POST /games/{id}/submit`)

```http
POST /games/Q7THRM/submit HTTP/1.1
Authorization: Bearer <playerToken>
x-device-id: 9e2a4aa3-a4a8-43ee-aef2-6eb41127276c
Content-Type: application/json

{ "qId": "q3", "option": "C" }
```

```json
{ "accepted": true, "duplicate": true, "correct": true, "points": 10, "yourTotal": 30, "seq": 14 }
```

Replays of an accepted answer return `duplicate:true` with the recorded score, even after
lock. Closed questions → `409 Game is not accepting answers right now`.

---

## 🗄 Database Schema & Platform ID Design

Single DynamoDB table (live: `nimbus-arena-dev-arena`), key helpers only (`pk()`,
`skQuestion()`, `skPlayer()`, `skAnswer()`) — never inline key strings, no scans, no new
GSIs without an SRS amendment.

| PK | SK | Contents |
|---|---|---|
| `GAME#{gameId}` | `META` | mode, status, counts, scores, rope inputs, `seq`, question ids, deadlines, `ttl` |
| `GAME#{gameId}` | `Q#{qId}` | `qId text options correctOption ttl` (bank rows; never embedded in `META`) |
| `GAME#{gameId}` | `P#{playerId}` | `name team score order answeredCount tokenHash deviceId joinIp lastIp lastSeenAt ttl` |
| `GAME#{gameId}` | `A#{playerId}#{qId}` | `correct points` + `ttl` (exactly-once guard) |

### Platform ID formats

- **Room code / gameId**: 6 chars, `^[A-Z2-9]{6}$` (e.g. `Q7THRM`) — the only lookup key, no secondary indexes.
- **Player id**: `p-` + 11 hex chars (e.g. `p-4d40b0f7981c`).
- **Player secret/token**: 24 random bytes; token = `base64url(gameId.playerId.secret)`; only `sha256(secret)` is stored, compared with `timingSafeEqual`.
- **Device id**: UUID v4 persisted as `nimbus.device.v1`; sent in `/join` and as `x-device-id`.
- **Request id**: `req-` prefixed ids in server logs for tracing.

---

## 🧱 SAM-Managed Table & TTL

The table is owned by `backend/template.yaml` — there are no manual migrations. Game rows
(`META`, `Q#`, `P#`, `A#`, `N#` nickname reservations) carry a 24 h `ttl`, so rooms fully expire a day after creation;
handlers additionally treat expired rows as missing before TTL deletion runs. Changing
capacity mode, keys, or TTL goes through the template + `sam deploy`, never the console.

---

## 🔄 GitHub Actions CI/CD Pipeline & Secrets

| Workflow | Trigger | Does |
|---|---|---|
| `pr-check.yml` | PR + `main` push | Conventional title check, backend + frontend typecheck + vitest, `verify_logic.py` + `verify_no_leak.py` + `verify_harness_contract.py`, `sam validate --lint` |
| `deploy-backend.yml` | `main` push on `backend/**`, `shared/**` + manual (`main` only, serialized) | `tsc` build → `sam build` → `sam deploy` (stack `nimbus-arena-dev`); passes `NotificationEmail` from `vars.NOTIFICATION_EMAIL` when set |
| `deploy-frontend.yml` | `main` push on `frontend/**`, `shared/**` + manual (`main` only, serialized) | `VITE_*` endpoints from stack outputs → Vite build → S3 sync → CloudFront invalidation |

Required secrets on the `production` environment: `AWS_ACCESS_KEY_ID`,
`AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `SAM_ARTIFACT_BUCKET`, plus `VITE_EVENT_API_KEY`
(the only endpoint value that stays a secret). `VITE_HTTP_API`, `VITE_EVENT_HTTP`,
`VITE_EVENT_REALTIME`, `VITE_COGNITO_*` are read from stack outputs at deploy time.
Optional vars: `FRONTEND_BASE_URL` (falls back to the live CloudFront URL),
`NOTIFICATION_EMAIL` (owner inbox for alarms + budget; placeholder default delivers nowhere).
`pr-check` needs no secrets beyond `GITHUB_TOKEN`.

---

## 🛡 Security & Production Hardening

1. **Seat pin**: `deviceId` required on join, enforced on `/state` + `/submit`; legacy rows without one keep working.
2. **Admin boundary**: Cognito User Pool holds admins only; owner-only routes check `game.adminSub === sub`; lock repeats its readiness condition inside DynamoDB.
3. **Answer-key containment**: `correctOption` lives only in `Q#` rows and post-lock payloads; the `verify_no_leak.py` CI gate inspects every `PlayEvent` variant and every `publishPlay` call site (plus an `iam.test.ts` gate pins each handler's DynamoDB actions to its template policy).
4. **CORS allow-list**: CloudFront origin + localhost dev, `authorization/content-type/x-device-id` headers only.
5. **Least-privilege IAM**: per-function policies pinned by `iam.test.ts` (`TransactWriteItems` only where needed, AppSync `EventPublish` only on broadcasting paths); `iam:PassRole` scoped to scheduler creation; submit's invoke grant scoped to `SchedulerLockFn`.
6. **No client trust**: scoring clocks use `requestContext.timeEpoch`; nicknames/banks validated with shared zod schemas on both ends.

---

## 💡 Troubleshooting & Diagnostic Matrix

| Symptom | Cause | Fix |
|---|---|---|
| `The room isn't answering` + `took too long` | Slow link + 3 concurrent `/state` polls aborting at timeout | Fixed: serialized refresh, single snapshot, 20 s timeout, in-place **Try again** |
| `Invalid or expired player token` on a valid seat | `x-device-id` missing/mismatched (seat opened from another phone) | Rejoin from the phone that took the seat; clients always send the header |
| `Invalid join request` (400, `deviceId`) | Frontend not sending `deviceId` | Upgrade to a bundle with `nimbus.device.v1` support |
| `Team A is full (max 5)` (409) | Team cap reached | Join the other team or ask the host for a new round |
| `Game already started` (409) on join | Room left `LOBBY` | Host opens the next round; join page shows this before submitting |
| Preflight 204 without CORS headers | Custom header not allow-listed | Keep `x-device-id` in template `AllowHeaders`; never widen to `*` |
| QR opens `localhost` on phones | Host shared a dev-origin link | Copy the server-issued `joinUrl` (CloudFront) from the host console |
| `MOCK-ADMIN` unlocks console | Stale placeholder in session storage | Removed — only real Cognito sessions unlock the console |
| 503s during 100-player ramps | Regional Lambda concurrency quota (10) | Quota increase requested; waves stay under the limit until approved |

---

## ⏪ Deployment Rollbacks & Log Auditing

SAM/CloudFormation keeps every deployment as a change set — rolling back is redeploying the
last good ref (or `workflow_dispatch` from it), never hand-editing the console:

```bash
git checkout <last-good-sha>
cd backend && npm ci && npm run build && sam build && sam deploy
```

Tail the real log groups (7-day retention) during an event:

```bash
aws logs tail /nimbus/nimbus-arena-dev/lambda/get-state --since 30m --region ap-south-1
aws logs tail /nimbus/nimbus-arena-dev/lambda/join --since 30m --region ap-south-1
aws logs tail /nimbus/nimbus-arena-dev/apigateway/access --since 30m --region ap-south-1
```

---

## 💻 Local Setup Guide

Prerequisites: **Node 22**, **Python 3.12**, AWS CLI (for deploys), `sam` CLI (validates locally).

```bash
# 1. Backend: install shared + backend, compile, verify
cd shared && npm ci
cd ../backend && npm ci && npm run build
npm run typecheck
npm test                                  # 79 tests incl. iam.test.ts gate
python3 ../scripts/verify_logic.py
python3 ../scripts/verify_no_leak.py
python3 ../scripts/verify_harness_contract.py

# 2. Frontend: point at the stack, run the dev server (proxies /api to it)
cd ../frontend
cp .env.example .env   # fill values from `sam deploy` outputs (or run scripts/provision_aws.py)
npm ci && npm run dev   # http://127.0.0.1:5173
npm run typecheck && npm test && npm run build
```

| Script | Where | Purpose |
|---|---|---|
| `npm run dev` | `frontend` | Vite dev server with HMR + `/api` proxy |
| `npm run typecheck` | any package | `tsc --noEmit`, zero-`any` policy |
| `npm test` | `backend`, `frontend` | vitest unit suites |
| `sam build && sam deploy` | `backend` | Package `dist/` and deploy the stack |
| `python3 scripts/load_test.py --url $HTTP_API --room $CODE` | repo root | Needs a deployed stack |

Host sign-in needs a real Cognito admin (CLI-provisioned); there is no offline or demo mode.

## Cost (model — verified 2026-12-14, ap-south-1)

| Service | Basis | /event-month |
|---|---|---|
| AppSync Events | $1.00/M ops + $0.08/M conn-min (50k ops + 12k min) | ~$0.051 |
| API Gateway HTTP | $1.00/M requests (24k req) | ~$0.024 |
| Lambda arm64 | 1M req + 400k GB-s free, ~1.8k GB-s used | $0.00 |
| DynamoDB on-demand | ~36k writes + ~20k reads | ~$0.02–0.05 |
| EventBridge Scheduler / Cognito / Logs | free tiers | $0.00 |
| S3 + CloudFront | <1 GB egress, cached | ~$0.03–0.08 |

**≈ $0.10–0.21/event-month, $0 idle.** Full model + traps + scale (500→$0.38, 1000→$0.68) in `docs/SRS.md` §12.

## HTTP API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/games` | Cognito JWT | Create room |
| POST | `/join` | public + `deviceId` | Join room, get player token (409 when full/started/taken) |
| GET | `/rooms/{id}` | public (capability by code) | Pre-join room card (counts, cap, `joinable`) |
| GET | `/state?gameId=` | player token + `x-device-id` | Authoritative snapshot with `seq` |
| GET | `/games/{id}` | Cognito JWT | Admin snapshot (answer key) |
| POST | `/games/{id}/start` | Cognito JWT | Start game + schedule lock |
| POST | `/games/{id}/next` | Cognito JWT | Advance question |
| POST | `/games/{id}/lock` | Cognito JWT (owner) | Lock/reveal early (idempotent) |
| POST | `/games/{id}/lock-public` | public + conditional guard | Deadline/all-answered lock fallback |
| POST | `/games/{id}/submit` | player token + `x-device-id` | Submit answer (`duplicate:true` on replay) |
| POST | `/games/{id}/fullscreen-warning` | player token + `x-device-id` | Record a Live Quiz fullscreen warning (`{eventId}`, capped at 3, idempotent) |
| POST | `/games/{id}/finish` | Cognito JWT | Finish + final leaderboard |

Shapes and examples: [API Contracts](#-api-contracts--json-examples).

## Repository layout

```text
shared/types.ts          contract: events, REST, schemas, scoring math
backend/template.yaml    SAM: table, Event API, HTTP API, 12 Lambdas, Cognito, S3+CF, budget
backend/samconfig.toml   deploy defaults (stack nimbus-arena-dev, ap-south-1)
backend/src/handlers/    createGame join roomInfo getState adminGet start next lock finish submit schedulerLock fullscreenWarning
backend/src/lib/         dynamo responses identity store events seq scheduler earlyLock tugProgress finishGame
backend/game_math.py     Python mirror of scoring math
frontend/src/            React 18 SPA: player join/play + host console (verified live)
docs/PRD.md docs/SRS.md  product + engineering specs
Status.md                living tracker
scripts/                 verify_logic.py verify_no_leak.py verify_harness_contract.py verify_rope_finish.py smoke_test.py load_test.py provision_aws.py
.github/workflows/       pr-check.yml + deploy-backend.yml + deploy-frontend.yml
```

## Documentation

- [Product requirements](docs/PRD.md) · [System design](docs/SRS.md) · [Demo runbook](docs/DEMO.md)
- [AWS credential handoff](docs/AWS_ACCESS.md) · [Status tracker](Status.md)
- [Contributing](CONTRIBUTING.md) — branching, conventional commits, PR/review rules

## Team

- SHAIK SAMEER ([@sameershaik-07](https://github.com/sameershaik-07))
- Chaitanya Puliga ([@ChaitanyaPuliga](https://github.com/ChaitanyaPuliga))

## License

MIT — see [LICENSE](LICENSE).
