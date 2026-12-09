# Backend — Agent Instructions

Scope: `backend/` (SAM + Lambda engine). Root rules in `AGENTS.md` still apply.

## 1. Handler conventions

- One file per route in `src/handlers/`; shared logic in `src/lib/` (`finishGame`, `store`, `events`, `scheduler`).
- Shape: parse JSON → `zod.safeParse` → auth (`store.authPlayer` for players; Cognito `sub` for admin routes) → load `META` → conditional write → publish → return `responses.*`.
- Admin ownership: `game.adminSub === sub` on every Cognito route. `lock` accepts a public call only after the server deadline or when every player has answered (public `/lock-public`); only the room owner may lock early via the Cognito `/lock` route. The DynamoDB update repeats the readiness condition atomically.
- Arrival time: `event.requestContext.timeEpoch ?? Date.now()` — compute `elapsedMs` from this, never from post-await wall-clock.
- Always `ReturnValues: "ALL_NEW"` on the `seq`-bumping write and publish with the returned `seq`.

## 2. DynamoDB rules

- Single table, helpers only: `pk() SK_META skQuestion() skPlayer() skAnswer()`. Key format is a contract — never inline strings.
- Allowed operations: `Get Put(Query) BatchGet BatchWrite Update TransactWrite`. **No `Scan`, no new GSIs** without an SRS amendment.
- Team cap and room-open check: `Update META … teamXCount+1` with a `LOBBY` status condition and capacity condition **in the same transaction** as `Put P#`.
- Scoring: `Put A# condition attribute_not_exists` + `Update P# (ADD …)` + `Update META (ADD … + seq, conditional)` in **one** `TransactWrite`.
- `finishGame()` in `lib/finishGame.ts` is the only finisher — `submit` (auto) and `finish` (admin) both call it. Never duplicate winner logic.

## 3. Events (publish side)

- Only `lib/events.ts` talks to AppSync (`publishPlay` / `publishAdmin`). Handlers never `fetch` the `/event` endpoint directly.
- Pre-lock play payloads: `toPublicQuestion()` or explicit field picks. If you add a field to any play event, re-run the no-leak gate.
- Failure policy: publish failures never fail the HTTP response (log + continue) — clients converge via `GET /state` + `seq`.
- All-answered quiz lock: `submit` queues `schedulerLock` asynchronously after the scoring transaction so leaderboard and publish work do not delay the answer acknowledgement. The same conditional `lock` handler is idempotent; the deadline schedule remains the fallback.
- Scheduler: `scheduleLock()` per question; `schedulerLock` handler no-ops on stale `(index, status)`. EventBridge Scheduler has 60-second invocation precision; it is a fallback, not a sub-second timer. Submit's invoke permission must stay scoped to the `SchedulerLockFn` ARN.

## 4. Error taxonomy

| Case | Helper | Example |
|---|---|---|
| schema/JSON | `400 bad` | invalid bank, bad nickname, unknown option |
| auth | `401 unauthorized` | missing admin JWT, bad/expired player token |
| ownership | `401/403` | admin reads another admin's room |
| state race | `409 conflict` | join after start, submit to locked Q, double start, full team |
| missing | `404 notFound` | unknown room/question |
| fault | `500 serverError` | no bank rows, publish infra error (log with `req-` id) |

## 5. Tests & verification

- `npm run build` before `sam build`; SAM packages the compiled `dist/` directory and does not compile TypeScript by itself. Then run `npm run typecheck && npm test`, `npm audit`, and `python3 scripts/verify_logic.py` + `verify_no_leak.py`.
- Load path: `scripts/load_test.py` against a deployed stack; paste p95s into `docs/SRS.md` §10.
- Rehearsal proofs: forced tie → tie-break; double-submit → `duplicate:true`; scheduler-killed game still locks via admin button.

## 6. Forbidden

- No `correctOption` outside `Q#` rows and the `QUESTION_LOCKED` play event. No answer fields in log lines.
- No client-supplied `playerId`/`team` trusted without token verification (`authPlayer`).
- No `Put` that overwrites a `P#` row (use `Update`); no unbounded `Query` without `ProjectionExpression`.
- No new env vars without a `template.yaml` entry + a fallback that logs `[skip]` instead of crashing.
