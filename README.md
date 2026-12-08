# NIMBUS Arena

> Serverless real-time multiplayer for campus events — **Tug of War** and **Live Quiz**.

Broadcast-only realtime on AWS AppSync Events: Lambda is the sole publisher (IAM SigV4
`POST /event`), clients subscribe only. All client→server traffic goes through API Gateway
HTTP + Lambda. One DynamoDB table, room code = `gameId`, no native WebSocket handlers.

**Status:** backend engine, infrastructure, tests, CI, and GitHub history are complete and hardened.
New `AdministratorAccess` credentials verified 2026-12-08 (all read probes pass, no SCP deny); deploy is ready pending inputs below. Frontend is paused. See [`Status.md`](Status.md).

## Architecture

```mermaid
flowchart LR
  B[Browser / SPA] -->|HTTP REST| API[API Gateway HTTP API]
  API --> L[Lambda handlers]
  L --> D[(DynamoDB single table)]
  L -->|SigV4 POST /event| E[AppSync Events]
  E -->|subscribe /play + /admin| B
  S[EventBridge Scheduler] --> SL[schedulerLock Lambda]
  SL --> LK[lock handler]
```

Every broadcast carries a monotonic `seq`; clients apply `GET /state` first and drop events
with `seq ≤ snapshot.seq`. Timestamps come from `requestContext.timeEpoch`, never client clocks.

## Features

- Two game modes: Tug of War (team rope) and Live Quiz (speed-scored questions).
- 6-character room codes, admin-owned rooms, signed player tokens, 24h TTL.
- Question banks stored as `Q#` items; answers as idempotent `A#` items.
- Server-side scoring: base 500 + up to 500 by speed, 500 ms grace; rope offset clamped.
- Host controls: start, next, reveal/lock, early lock, force finish.
- Scheduled per-question locks with stale-fire protection.
- Admin Cognito pool + JWT authorizer; answer key only on the admin channel.

## Tech stack

TypeScript (strict), zod, AWS Lambda (Node 22), API Gateway HTTP API, AppSync Events,
DynamoDB, EventBridge Scheduler, Cognito, S3 + CloudFront, AWS SAM, vitest, GitHub Actions.

## Repository layout

```text
shared/types.ts          contract: events, REST, schemas, scoring math
backend/template.yaml    SAM: table, Event API, HTTP API, 10 Lambdas, Cognito, S3+CF, budget
backend/samconfig.toml   deploy defaults (stack nimbus-arena-dev, ap-south-1)
backend/src/handlers/    createGame join getState adminGet start next lock finish submit schedulerLock
backend/src/lib/         dynamo responses identity store events scheduler finishGame
backend/game_math.py     Python mirror of scoring math
frontend/src/            PAUSED — do not implement
docs/PRD.md docs/SRS.md  product + engineering specs
docs/DEMO.md             judge demo runbook
Status.md                living tracker
scripts/                 verify_logic.py verify_no_leak.py load_test.py
.github/workflows/       pr-check.yml + deploy-backend.yml
```

## Quick start (backend)

```bash
cd shared && npm ci
cd ../backend && npm ci && npm run build
npm run typecheck
npm test
python3 ../scripts/verify_logic.py
python3 ../scripts/verify_no_leak.py
sam validate --lint
```

## HTTP API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/games` | Cognito JWT | Create room |
| POST | `/join` | public | Join room, get player token |
| GET | `/state?gameId=` | player token | Authoritative snapshot with `seq` |
| GET | `/games/{id}` | Cognito JWT | Admin snapshot (answer key) |
| POST | `/games/{id}/start` | Cognito JWT | Start game + schedule lock |
| POST | `/games/{id}/next` | Cognito JWT | Advance question |
| POST | `/games/{id}/lock` | public + conditional guard | Lock/reveal (idempotent) |
| POST | `/games/{id}/submit` | player token | Submit answer |
| POST | `/games/{id}/finish` | Cognito JWT | Finish + final leaderboard |

## Documentation

- [Product requirements](docs/PRD.md) · [System design](docs/SRS.md) · [Demo runbook](docs/DEMO.md)
- [AWS credential handoff](docs/AWS_ACCESS.md) · [Status tracker](Status.md)
- [Contributing](CONTRIBUTING.md) — branching, conventional commits, PR/review rules

## Team

- SHAIK SAMEER ([@sameershaik-07](https://github.com/sameershaik-07))
- Chaitanya Puliga ([@ChaitanyaPuliga](https://github.com/ChaitanyaPuliga))

## License

MIT — see [LICENSE](LICENSE).
