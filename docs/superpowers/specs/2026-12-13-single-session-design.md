# Single session per device + nickname lock — short design

**Date:** 2026-12-13 · **Status:** proposed, awaiting owner approval
**Request:** "one user can use one session only in one device" + IP handling.
**Clarified problem:** same phone re-joining mints a second `P#` row, double-counting
`playerCount` / team counts and orphaning the old seat.

## Intent / why

One phone = one seat per room. Tapping Join again on the same phone must
restore the existing seat, never create a second player. Separately, two
different phones must not share one nickname in a room.

## Goals

- Same device + same room → idempotent join: same `playerId`, secret rotated,
  **no** new `P#`, **no** `playerCount`/`teamCount`/`seq` bump.
- Different device presenting another seat's token → `401`, no state leak.
- Same nickname (case-insensitive, trimmed) from a different device →
  `409 "That name is taken in this room."`
- Capture and store per-player IPs (`joinIp`, `lastIp`, `lastSeenAt`) for
  abuse visibility without blocking legit hall NAT traffic.
- Old rows without `deviceId` keep working (grandfathered).

## Non-goals / anti-goals

- No strict one-player-per-IP blocking (hall Wi-Fi shares one public IP;
  mobile IPs rotate — would lock out real players).
- No kicking the first session when a second appears; second loses.
- No admin UI for IPs in v1 (store + log only; admin event carries `ip`).
- No Cognito/admin session change (admins stay tab-scoped `sessionStorage`).

## Constraints (repo invariants)

- `shared/types.ts` first, both ends import from there.
- Single table, key helpers only (`pk`, `skPlayer`); no scans, no GSIs.
  Nickname check reuses the existing `listPlayers` Query pattern (document in SRS §3).
- Resumed join must NOT touch `META.seq` (monotonic seq invariant; avoids the
  known concurrent-reuse issue). Fresh joins keep the existing transactional seq bump.
- Server timestamps from `requestContext.timeEpoch`; never trust client clocks.
- `deviceId`/IPs never go to play-channel payloads (no-leak gate stays green).
- Errors via `lib/responses` helpers; player messages stay generic.

## Approaches considered

1. **Device-pinned idempotent seat (chosen).** `deviceId` (UUID, `nimbus.device.v1`)
   sent on join (`deviceId` body field) and on authed player routes
   (`x-device-id` header). `P#` stores `deviceId`. `authPlayer` rejects mismatches.
   Same-device rejoin rotates `tokenHash` and returns the same seat.
   Tradeoff: needs a small frontend device lib + header plumbing, but it is the
   only option that actually kills same-phone double rows.
2. **Nickname reservation (chosen, combined).** Join checks existing names via
   `listPlayers` projection; collision → `409`. Cheap and user-visible.
   Tradeoff: without a GSI it is check-then-write (concurrent same-name race can
   leak two rows); accepted for v1 and logged.
3. **Strict one-player-per-IP (rejected).** Would satisfy a literal "IP handling"
   reading but breaks venue NAT and rotating mobile IPs. Kept as signal only.

## The design (v1)

- `JoinRequestSchema.deviceId`: `z.string().min(8).max(64)`.
- `JoinResponse.resumed?: boolean` (backward compatible).
- `PlayerRow` += `deviceId?: string; joinIp?: string; lastIp?: string; lastSeenAt?: number`.
- `POST /join`: extract `sourceIp` from
  `event.requestContext.http.sourceIp ?? identity.sourceIp`. If a `P#` in this
  room already carries this `deviceId` → rotate `tokenHash`/`lastIp`/`lastSeenAt`,
  return same `playerId` + fresh token + current `seq`, `resumed:true`, no META
  write, no broadcast. Else nickname-collision check → `409`; else existing
  transactional fresh join + `deviceId`/`joinIp`/`lastIp` stored.
- `authPlayer(gameId, auth, deviceId)`: after hash check, if row has `deviceId`
  and caller differs/missing → return `null` (callers map to `401`).
- `GET /state`, `POST /submit`: read `x-device-id`, update `lastIp`/`lastSeenAt`
  best-effort (never fail the response on it).
- Frontend: new `lib/device.ts#getDeviceId()`; `api.join/state/submit` send it;
  `Join.tsx` keeps the resume banner and surfaces `resumed` as "Seat restored";
  `Play.tsx` maps device-mismatch `401` to "This seat lives on another device."
- Tests: idempotent rejoin, nickname `409`, device-mismatch `401` on state/submit,
  IP stored, old rows without `deviceId` still pass. Gates:
  `typecheck`, `vitest`, `verify_no_leak.py`, `verify_logic.py`.

## Left to the builder

- Exact `deviceId` zod bounds + `x-device-id` header name (defaults above).
- Resume in `LOBBY`: ignore new nickname/team and keep the original seat (v1 call).
- No `PLAYER_REJOINED` broadcast in v1 (client `GET /state` converges).
