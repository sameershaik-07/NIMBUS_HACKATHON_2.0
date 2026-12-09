# Demo runbook for judges

This runbook assumes the AWS stack is deployed. If deployment is still blocked, use the
**fallback** section — it needs no cloud access.

## 5-minute live flow

1. **Create the room.** Admin signs in with Cognito, then:
   ```bash
   curl -X POST "$HTTP_API/games" \
     -H "Authorization: Bearer $ADMIN_JWT" -H 'content-type: application/json' \
     -d '{"gameType":"LIVE_QUIZ","timeLimitSec":60,"questions":[...]}'
   ```
   Note the 6-character room code (it is the `gameId`). `timeLimitSec` is required for `LIVE_QUIZ`.
2. **Join two players.** Each calls `POST /join` with `roomCode`, `nickname`, and (for Tug of War)
   `team: "A" | "B"`. Save each returned player token.
3. **Show subscribe-only realtime.** Open two browser tabs subscribed to `/play/{code}` and one
   to `/admin/{code}`. Point out: players never publish; every event has `seq`.
4. **Start.** Admin calls `POST /games/{code}/start`. Players receive the public question —
   demonstrate that `correctOption` is absent.
5. **Answer.** Submit one answer quickly and one slowly; explain server-side speed scoring
   from `requestContext.timeEpoch`.
6. **Lock/reveal.** Wait for the scheduler, or call `POST /games/{code}/lock` early with the admin token
   (`/lock-public` is the deadline/all-answered fallback). Show the reveal on play and the answer key on admin only.
7. **Finish.** `POST /games/{code}/finish` → final leaderboard; rope animation for Tug of War.

## Talking points

- Broadcast-only AppSync Events: zero channel handlers, Lambda is sole IAM publisher.
- Snapshot-first reconnect: `GET /state`, then drop events with `seq ≤ snapshot.seq`.
- Exactly-once scoring via conditional `A#` writes; conditional `lock` makes every timer path idempotent.
- Single DynamoDB table; room code is the primary key; no scans or GSIs.

## Fallback (no live stack)

- Show `git log --oneline` — protected `main`, 12 rebase-merged PRs with conventional commits.
- Run `npm test` (10/10), `python3 scripts/verify_logic.py`, `python3 scripts/verify_no_leak.py`,
  and `sam validate --lint` on the demo machine.
- Walk through `docs/SRS.md` architecture and `shared/types.ts` contract.
