# Backend and AWS audit

**Updated:** 2026-12-09 · **Region:** `ap-south-1` · **Stack:** `nimbus-arena-dev`

## Summary

The backend is deployed and its main game flow passed live HTTP, Cognito, DynamoDB, AppSync publishing, EventBridge Scheduler, and Lambda checks. I found and corrected a stale-build issue: SAM packages compiled `dist/` but does not compile TypeScript itself. The initial infrastructure deployment therefore left older handler code in Lambda. The deployment command now builds TypeScript before SAM packages it, and the refreshed bundle was deployed and exercised.

Response times improved on the warm path after moving all-answered quiz locking out of the submit request. The SRS submit target is still unmet: one warm request took 869 ms from the audit host, one API integration sample was 403 ms, and cold invocations took up to 1.956 s end to end. A 10-player run accepted every answer but recorded p95 1.655 s. A 100-player wave hit the account's regional Lambda concurrency limit of 10 and received HTTP 503 responses; the request to raise the limit to 1,000 is open with AWS. These are diagnostic samples, not a 500-player load p95 or mobile-network measurement. Provisioned concurrency remains disabled while the account's $1 monthly budget has no valid alert destination.

## Changes deployed

- Handler code rebuilt from TypeScript before `sam build`; deploy instructions and the npm script now preserve that order.
- Quiz all-answered handling queues the idempotent `SchedulerLockFn` asynchronously. Answer acknowledgements no longer wait for leaderboard calculation and result publishing. Start and Next publish and schedule in parallel.
- A previously accepted answer returns `duplicate: true` even if the question locked before the client retry; the conditional DynamoDB transaction remains the exactly-once guard.
- Per-function DynamoDB IAM actions are restricted to their table access patterns; no Lambda role has `Scan`. Submit may invoke only the `SchedulerLockFn` ARN.
- New one-shot schedules self-delete, retry up to five times for one hour, and send failures to the encrypted DLQ. Five overdue schedules were safely removed after verifying they did not match an active question.
- API Gateway now has structured access logs with seven-day retention, 1000 requests/second default throttling and 2000 burst, and alarms for API 5xx, join/submit latency, schedule creation/target failures, and DLQ depth.
- The ten previous Lambda log groups and the AppSync API log group now also have seven-day retention. New Lambda groups and API access logs use the same retention.
- Backend and shared Zod are upgraded to 4.6.7; backend test tooling is upgraded to Vitest 5.1.2. `npm audit` reports zero vulnerabilities for backend dependencies.

## Live service status

| Area | Result |
|---|---|
| CloudFormation | `UPDATE_COMPLETE`; 64 resources; no failed resources. |
| HTTP API | Nine routes. Cognito-protected admin routes and player-token checks passed in controlled flows. Structured access logging and default throttling are enabled. |
| Lambda | All ten Node.js 22 arm64 functions are active. Controlled flows exercised every handler, including the HTTP lock and scheduler-lock target. The live async lock was accepted and advanced the room to question results. Regional account concurrency is only 10; the attempted 100-player wave caused throttles and 503s. A quota request for 1,000 is open. |
| DynamoDB | `ACTIVE`, on-demand table, 24-hour TTL. Create/join/score/lock/finish and cleanup operations passed. PITR remains disabled because gameplay rows are ephemeral; reconsider if retaining results becomes a product requirement. |
| AppSync Events | IAM-only publishing and subscribe auth configuration match the broadcast-only design. The controlled flows generated no publish errors in Lambda logs. A real client subscription was not exercised because frontend work is paused. |
| EventBridge Scheduler + SQS | Live schedule had automatic deletion, five retries, one-hour max age, and DLQ configured. Smoke schedules were removed after use; no test schedules remain. |
| Cognito | Admin-only user creation and JWT authorization passed. MFA is disabled. Temporary audit users were deleted. |
| S3 + CloudFront | Private bucket, HTTPS/OAC hosting and the configured frontend origin were left unchanged. Browser cache behavior was not re-tested. |
| CloudWatch | Six alarms exist. Lambda, API access, and AppSync log groups use seven-day retention. The alarms have no notification actions because the email parameter is still an example value. |
| IAM | No DynamoDB `Scan` grants remain. Start/Next can pass the Scheduler role only to `scheduler.amazonaws.com`; Submit's function invoke permission is scoped to the scheduler-lock function. |

## Second-pass findings (2026-12-09)

| Severity | Finding | Resolution |
|---|---|---|
| 🔴 | Tug `GET /state` returned whole `Q#` rows, exposing `correctOption` and TTL to players | Explicit `{qId,text,options}` projection in `getState.ts` + regression test |
| 🔴 | The least-privilege IAM rewrite omitted `dynamodb:TransactWriteItems` from JoinFn and SubmitFn | Added the action to both policies; the next deploy would otherwise 500 every join and submit |
| 🔴 | Concurrent final Tug answers could leave `finished=false` and undercount `playersFinished` | The scoring transaction no longer sets `finished`/`playersFinished`; the exactly-once conditional P# close + META increment does, after a consistent re-read. One player can no longer count as two finishers and end the room early |
| 🟠 | Tug's first answer was timed from join, so lobby waiting time decided the tie-break | `startedAt` written on Tug start; `tugElapsedMs` uses it for the first gap |
| 🟠 | `/lock` had no Cognito authorizer, so the owner could never take the early-lock path | `/lock` is owner-only over Cognito; public fallback moved to `/lock-public`; answer key is read before the lock commit |
| 🟠 | A lock retry after a committed update could leave the reveal unpublished forever (status no longer `ACTIVE`) | Owner retries republish both reveal events at a fresh `seq`; public retries only return the idempotent response. `schedulerLock` also re-enters with the owner identity when it finds `QUESTION_RESULTS`, covering a post-commit crash |
| 🟠 | `schedulerLock` swallowed a lock handler 5xx | Throw so EventBridge Scheduler applies its retry/DLQ policy |
| 🟠 | A scheduled `submit` could read a just-created question eventually and 404 | `ConsistentRead` on the question lookup |
| 🟠 | `JoinRequestSchema` rejected lowercase room codes even though the handler uppercases them | Normalize trim/uppercase before length/alphabet checks |
| 🟡 | The no-leak gate flagged comments and test fixtures | Strip comments and skip `*.test.ts`; handler tests now cover the REST snapshot leak |

## Latency observations

| Measurement | Observed | Interpretation |
|---|---:|---|
| One warm `POST /submit` | 869 ms client-side | Single sample, not a percentile. |
| Same warm submit API integration | 403 ms | One API Gateway access-log sample. |
| Eight warm `GET /state` calls | 468 ms median; 787 ms p95 client-side | Small sample from the audit host. |
| Cold submit | 1.956 s client-side | Cold-start diagnostic; Lambda init in observed cold records ranged about 315–684 ms. |
| 10 players, 8 workers | 10/10 answers accepted; p50 1.319 s and p95 1.655 s | Diagnostic load run; 250 ms target still not met. |
| 100 players, 25 workers | 72/100 joined before the quota cap; remaining requests received 503 | Lambda account concurrency maxed at 10. Retest after the open quota request is approved. |

The 250 ms submit p95 target is not met or established. The 500-player load test, WebSocket publish-to-receive timing, and a full multi-question load run remain outstanding. Scheduler precision is up to 60 seconds, so timeout-only rounds still depend on client `/lock-public` behavior for a prompt reveal; frontend remains paused.

## Remaining issues

1. **Alarm recipient:** the `NotificationEmail` parameter is still a placeholder, so CloudWatch alarms currently have no notification actions. Supply an owner-controlled address before relying on alert delivery.
2. **Cold starts and SLO:** measure with the 100–500 player load test. Provisioned concurrency adds recurring cost and was not enabled under the current $1 budget configuration.
3. **AWS Lambda quota:** regional concurrency is 10. A request to raise it to 1,000 is open; until AWS approves it, bursts above the limit can return 503. Do not claim 500-player readiness before rerunning the load test.
4. **Frontend integration:** client subscribe-key wiring and countdown-triggered `/lock-public` are unverified while frontend work is paused.
5. **Event sequence caveat:** DynamoDB transactions do not return the updated sequence. Concurrent join/submit events can reuse a later read value; snapshot polling repairs state, but a durable ordered publisher is needed before claiming lossless event ordering.
6. **Admin security:** Cognito MFA remains off; decide whether it is required before a public event.
7. **Recovery:** DynamoDB PITR and S3 versioning remain off. Gameplay data expires after 24 hours; enable recovery controls if the product later retains important results.
8. **Credentials:** the administrator key supplied for this task was exposed in chat and stored in the ignored root `.env`. CloudTrail showed 655 events on 2026-12-08 from Boto3/AWS CLI user-agent families, with no authentication failures. The failed calls were 11 deletes of already absent schedules plus API discovery/validation errors. The key is now inactive and its two entries were removed from `.env` (file mode remains `0600`). No replacement long-lived key was created; use short-lived AWS Identity Center credentials/profile for later work.

## Verification

- `npm run build`, `npm run typecheck`, `npm test` (12/12; 29/29 after the second-pass tests), `npm audit` (0 findings), `python3 scripts/verify_logic.py`, `python3 scripts/verify_no_leak.py`, `sam validate --lint`, `sam build`, and `git diff --check` passed.
- The second-pass fixes are local only: the deployed stack still runs the prior build. A new least-privilege AWS key is required before deploy and the 100-player retest; root `.env` is empty and the cached profile is inactive.
- Live smoke: create → join → start → player state → submit → admin state → finish passed; the two-question flow also exercised Next, HTTP lock, and SchedulerLock.
- Async lock smoke: submit returned an accepted answer; background lock reached `QUESTION_RESULTS`; answer acknowledgement and lock event work are separate.
- 10-player / 8-worker load: 10/10 joins and answers accepted; p95 1.655 s client-side. 100-player / 25-worker load: 72 joined before Lambda concurrency cap 10 produced 503s; quota increase to 1,000 is open.
- Exposed-key response: reviewed 655 CloudTrail events from 2026-12-08, found no authentication failures, deactivated the key, and removed its entries from root `.env`.
- Temporary Cognito users, DynamoDB audit games/answers, and smoke schedules were removed. No frontend files were inspected or changed. No changes were pushed.
