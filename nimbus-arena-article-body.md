NIMBUS Arena is a mobile-first web platform for campus events with two real-time games run from one projector console. Players join with QR plus nickname, no accounts. Hosts run everything from a Cognito-protected admin console.

GitHub repo: https://github.com/sameershaik-07/NIMBUS_HACKATHON_2.0
Live demo: https://de5hg6our9u2p.cloudfront.net

The two games are Tug of War (5v5 simultaneous race, per-player shuffled bank, live rope on admin screen only) and Live Quiz (50 to 500 players, admin-paced Start, question, lock, leaderboard, Next, speed-scored). Room codes look like Q7THRM, 6 chars, no confusing 0 O 1 I L. Rooms auto-expire in 24 hours via DynamoDB TTL.

Live stack in ap-south-1: 10 Lambda functions on Node 22 arm64, API Gateway HTTP API, AppSync Events, single-table DynamoDB, Cognito for admins only, S3 plus CloudFront hosting, EventBridge Scheduler for locks, 1 dollar Budget alarm. Frontend is Vite plus React 18. Contract lives in shared/types.ts and both ends import it.

## How it works - broadcast-only realtime

Clients never publish. Lambda is the sole publisher via SigV4 POST to /event. Players subscribe to /play/roomId. Host subscribes to /admin/roomId.

```text
Phones --REST plus player token--> API Gateway --> Lambda --> AppSync Events --> Phones (subscribe only)
Host --Cognito JWT--> same API --> same Lambdas --> play channel plus admin channel
Lambda --> DynamoDB (GAME PK, META Q P A rows) plus Scheduler (one-shot lock)
```

Every broadcast carries a monotonic seq number from DynamoDB ADD seq. Clients load GET /state snapshot first, then ignore events where seq is not greater than snapshot seq. A 2 second polling fallback keeps play going when sockets drop.

I skipped AppSync channel handlers on purpose. An onPublish handler can only return to its own channel, so cross-channel fan-out still needs Lambda. Scoring already needs transactions, token checks, and scheduler, so handlers added risk with zero benefit.

## Five hard problems I solved

1. Exactly-once scoring under double-tap.
TransactWrite puts an answer row A playerId qId with attribute_not_exists, plus updates to player and room counters in one transaction. Replays return accepted true and duplicate true with the recorded score, even after lock.

2. Never leak the answer key.
Question rows hold correctOption server-only. Only toPublicQuestion() builds player payloads with qId, text, and options. CI gate verify_no_leak.py serializes every PlayEvent variant and fails on any key field. Only QUESTION_LOCKED reveals the key, after scoring closes.

3. One seat equals one phone.
Client mints a stable deviceId in localStorage and sends x-device-id on every player call. Join stores sha256 of secret plus deviceId. Same-device rejoin rotates the secret and returns resumed true with no new row and no headcount bump. Taken nickname returns 409. Copied token on another phone returns 401 with a rejoin prompt. IPs are logged as signal only, never a block.

4. Cold-start proof scoring.
Elapsed time uses API Gateway requestContext.timeEpoch minus questionStartedAt, never handler Date.now. Quiz points equal 500 plus remaining seconds, capped, only if inside time limit plus 500ms grace. Example for 60s timer: 6s is 554 pts, 54s is 506 pts. Tug rope equals clamp of (B minus A) times 4 divided by pointsPerQuestion, range minus 100 to 100. One correct always pulls 4 units.

5. Owner-only lock that cannot be forged.
POST /lock needs Cognito owner JWT. POST /lock-public is public but DynamoDB repeats the guard for deadline passed or all answered. Scheduler one-shot per question is the fallback with 60 second precision. Stale schedules no-op on index and status check.

## Data model - one table, no GSIs

Partition key GAME plus roomCode. Sort keys META, Q plus qId, P plus playerId, A plus playerId plus qId. Room code is the gameId, no lookup table.

META holds mode, status, counts, scores, rope inputs, seq, deadlines, ttl. Q rows hold bank items, never embedded in META to avoid the 400KB limit. P rows hold name, team, score, order, tokenHash, deviceId. A rows double as idempotency keys and audit trail.

Join requires status LOBBY in the transaction. Tug shuffle uses crypto.randomInt at join time, saving up to 500 writes at Start.

## Cost - about 5 to 15 cents per event, zero idle

For 200 students and 10 matches per month, about 50k events: AppSync Events about 3 cents, API Gateway about 2 cents, DynamoDB on-demand about 2 cents, S3 plus CloudFront egress about 3 cents. Lambda, Scheduler, Cognito, and Logs stay in free tier. Corrections I learned: AppSync free tier expires after 12 months, DynamoDB on-demand has no 25 free RCU WCU, Cognito free is 10k MAU not 50k.

## Honest test results

Targets were submit ack p95 under 250ms, publish to receive under 300ms, zero loss at 500 players. Reality so far: warm submit 869ms client and 403ms integration sample, 10-player p95 1655ms, 100-player wave stopped at 72 joins on regional Lambda concurrency quota 10 with 503s. Quota increase to 1000 is open with AWS. I kept this in SRS section 10 instead of claiming green.

What is verified: full tug plus quiz flows live via API and Playwright, duplicate resubmit returns duplicate true, finish serializes before final read, CloudFormation UPDATE_COMPLETE with 64 resources, 6 alarms OK, typecheck clean, vitest green, verify_logic and verify_no_leak PASS.

## Run it yourself

GitHub: https://github.com/sameershaik-07/NIMBUS_HACKATHON_2.0
Live site: https://de5hg6our9u2p.cloudfront.net

```bash
cd shared && npm ci
cd ../backend && npm ci && npm run build
npm run typecheck
npm test
python3 ../scripts/verify_logic.py
python3 ../scripts/verify_no_leak.py
```

Deploy with sam build and sam deploy using backend/samconfig.toml defaults for stack nimbus-arena-dev. Create admin with Cognito admin-create-user with verified email. Create play subscribe key with appsync create-api-key. Build frontend with VITE values from stack outputs, sync dist to SiteBucket, invalidate CloudFront.

Full high level design, low level sequences, API JSON examples, and troubleshooting matrix are in the repo README and docs. Start from the GitHub repo linked above, live demo is running at the CloudFront URL.

Built for NIMBUS BUILDATHON 2.0, AWS Student Builder Group RGUKT Ongole. Team: SHAIK SAMEER and Chaitanya Puliga. MIT license.
