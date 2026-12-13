# Single Session per Device Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One phone keeps one seat per room — same-device rejoin resumes, nickname collisions reject, IPs are stored as signal.

**Architecture:** Device-pinned idempotent join (same `deviceId` rotates secret, same `playerId`, no META write) plus case-insensitive nickname reservation via the existing `listPlayers` Query pattern; `authPlayer` enforces device match on `/state` and `/submit`.

**Tech Stack:** TypeScript strict, zod 4.x, AWS Lambda + DynamoDB single table (TransactWrite), React 18 + Vite frontend, vitest 5.x.

**Spec:** `docs/superpowers/specs/2026-12-13-single-session-design.md`

## Global Constraints

- TypeScript `strict`, no `any` (use `unknown` + narrowing); `zod` at every network boundary.
- Shared types in `shared/types.ts` first, both ends import from there; never duplicate event/REST shapes.
- DynamoDB single table, key helpers only (`pk()`, `skQuestion()`, `skPlayer()`, `skAnswer()`); no scans, no new GSIs.
- Every resumed join must NOT bump `META.seq`; fresh joins keep the existing transactional `ADD seq :1`.
- All timestamps server-side from `requestContext.timeEpoch ?? Date.now()`; never trust client clocks.
- `deviceId`/IPs never appear in play-channel payloads; use `toPublicQuestion()` and explicit field picks.
- Errors via `backend/src/lib/responses.ts` helpers; player messages stay generic.
- `VITE_*` bundle stays subscribe-key + Cognito IDs only; player token in `localStorage`, device id in `localStorage`.

## Review Focus

- Old phone without `deviceId` calling `/state` on a pre-feature seat expects success (grandfathered, no lockout) — pinned by Task 2 test.
- Two phones joining the same nickname at the same instant expect at most a logged double-row, never a 500 — pinned by Task 3 test.
- Fifty hall phones behind one NAT IP joining expect 50 seats, not IP blocks — pinned by Task 3 test.
- Same phone rejoining with a different nickname/team in LOBBY expects the original seat back unchanged — pinned by Task 3 test.
- Copied token on a second phone calling `/submit` expects generic `401`, not the victim's score — pinned by Task 4 test.

---

### Task 1: Contract — deviceId in, resumed out

**Files:**
- Modify: `shared/types.ts`
- Modify: `backend/src/lib/contract.test.ts`
- Test: `backend/src/lib/contract.test.ts`

**Interfaces:**
- Consumes: nothing (first task).
- Produces: `JoinRequestSchema` with `deviceId: z.string().min(8).max(64)`; `JoinResponse.resumed?: boolean`; `DEVICE_ID_HEADER = "x-device-id"` exported const.

- [ ] **Step 1: Write the failing test in `backend/src/lib/contract.test.ts`**

```ts
it("accepts a join with deviceId and flags resumed responses", () => {
  const req = JoinRequestSchema.safeParse({ roomCode: "ABC234", nickname: "Ravi", team: "A", deviceId: "550e8400-e29b-41d4-a716-446655440000" });
  expect(req.success).toBe(true);
  const short = JoinRequestSchema.safeParse({ roomCode: "ABC234", nickname: "Ravi", team: "A", deviceId: "x" });
  expect(short.success).toBe(false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/lib/contract.test.ts`
Expected: FAIL (`deviceId` unknown key stripped / no validation — `short.success` is `true`).

- [ ] **Step 3: Implement `deviceId` + `resumed` + `DEVICE_ID_HEADER` in `shared/types.ts`**

Add `deviceId: z.string().min(8).max(64)` to `JoinRequestSchema`, `resumed?: boolean` to `JoinResponse`, export `DEVICE_ID_HEADER = "x-device-id" as const`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/lib/contract.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/types.ts backend/src/lib/contract.test.ts
git commit -m "feat: add deviceId to join contract"
```

### Task 2: Store — device-aware auth + IP helpers

**Files:**
- Modify: `backend/src/lib/store.ts`
- Create: `backend/src/lib/store.test.ts`
- Test: `backend/src/lib/store.test.ts`

**Interfaces:**
- Consumes: `DEVICE_ID_HEADER` name from Task 1 (header read is string-based, no import needed).
- Produces: `PlayerRow { deviceId?: string; joinIp?: string; lastIp?: string; lastSeenAt?: number }`; `authPlayer(gameId: string, authHeader: string | undefined, deviceId?: string) => Promise<PlayerRow | null>`; `getSourceIp(event: unknown) => string | undefined`; `normalizeName(name: string) => string`.

- [ ] **Step 1: Write the failing tests in `backend/src/lib/store.test.ts`**

```ts
it("rejects a mismatched device on a pinned seat", async () => {
  const row = await authPlayer("ABC234", "Bearer token-for-p1", "other-device");
  expect(row).toBeNull();
});
it("grandfathers rows without deviceId", async () => {
  const row = await authPlayer("ABC234", "Bearer token-for-legacy", undefined);
  expect(row?.playerId).toBe("p-legacy");
});
it("normalizes nicknames for comparison", () => {
  expect(normalizeName("  Ravi ")).toBe("ravi");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/lib/store.test.ts`
Expected: FAIL (file/symbols do not exist).

- [ ] **Step 3: Implement `PlayerRow` fields + `authPlayer(gameId, auth, deviceId?)` + `getSourceIp` + `normalizeName` in `backend/src/lib/store.ts`**

Device rule: if row has `deviceId` and caller `deviceId` differs or is missing/empty → return `null`. Rows without `deviceId` skip the check. `getSourceIp` reads `(event.requestContext.http.sourceIp ?? event.requestContext.identity.sourceIp)` as strings only. `normalizeName` returns `name.trim().toLowerCase()`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && npx vitest run src/lib/store.test.ts src/lib/contract.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/store.ts backend/src/lib/store.test.ts
git commit -m "feat: device-aware player auth and IP helpers"
```

### Task 3: Join — idempotent seat + nickname lock + IP store

**Files:**
- Modify: `backend/src/handlers/join.ts`
- Create: `backend/src/handlers/join.test.ts`
- Test: `backend/src/handlers/join.test.ts`

**Interfaces:**
- Consumes: `JoinRequestSchema` (with `deviceId`), `authPlayer`/`normalizeName`/`getSourceIp` semantics from Task 2, `PlayerRow` shape.
- Produces: `POST /join` behavior: same-device resume (same `playerId`, rotated secret, `resumed:true`, no META write/broadcast) vs fresh transactional join vs `409` nickname-taken.

- [ ] **Step 1: Write the failing tests in `backend/src/handlers/join.test.ts`**

```ts
it("resumes the same playerId for the same device without growing counts", async () => {
  const first = bodyOf(await run(joinEvent({ deviceId: "dev-1", nickname: "Ravi" })));
  const second = bodyOf(await run(joinEvent({ deviceId: "dev-1", nickname: "Ravi2" })));
  expect(second.playerId).toBe(first.playerId);
  expect(second.resumed).toBe(true);
});
it("rejects the same nickname from another device with 409", async () => {
  await run(joinEvent({ deviceId: "dev-1", nickname: "Ravi" }));
  const res = await run(joinEvent({ deviceId: "dev-2", nickname: " ravi " }));
  expect(res.statusCode).toBe(409);
});
it("admits 50 different nicknames from one shared NAT IP", async () => {
  for (let i = 0; i < 50; i++) await run(joinEvent({ deviceId: `dev-${i}`, nickname: `P${i}`, ip: "203.0.113.7" }));
  expect(playerCount()).toBe(50);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/handlers/join.test.ts`
Expected: FAIL (handler always mints a new `playerId`).

- [ ] **Step 3: Implement idempotent resume + nickname check in `backend/src/handlers/join.ts`**

Order: validate → `getGame` LOBBY check → find existing `P#` with this `deviceId` via `listPlayers(gameId, "playerId, #n, deviceId")` (match in code, exact equality) → if found, `Update P# SET tokenHash, lastIp, lastSeenAt` (arrivalMs), return same `playerId` + fresh `mintPlayerToken` + current `seq`, `resumed:true`, no META write, no `PLAYER_JOINED` publish. Else `normalizeName` collision check over the same list → `409` → else existing TransactWrite fresh join with `deviceId/joinIp/lastIp/lastSeenAt` stored; include `ip` in the `PLAYER_JOINED` admin publish only.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && npx vitest run src/handlers/join.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/handlers/join.ts backend/src/handlers/join.test.ts
git commit -m "feat: idempotent device seat and nickname lock on join"
```

### Task 4: Enforce on state + submit

**Files:**
- Modify: `backend/src/handlers/getState.ts`
- Modify: `backend/src/handlers/submit.ts`
- Modify: `backend/src/handlers/getState.test.ts`
- Modify: `backend/src/handlers/submit.test.ts`
- Test: `backend/src/handlers/getState.test.ts`, `backend/src/handlers/submit.test.ts`

**Interfaces:**
- Consumes: `authPlayer(gameId, auth, deviceId)` from Task 2; `DEVICE_ID_HEADER` from Task 1.
- Produces: `401 "Invalid or expired player token"` on device mismatch; best-effort `lastIp`/`lastSeenAt` refresh that never fails the response.

- [ ] **Step 1: Write the failing tests**

```ts
it("rejects a copied token on a second device", async () => {
  store.authPlayer.mockImplementation(async (_g: string, _a?: string, d?: string) => (d === "dev-2" ? null : basePlayer()));
  const res = await run(stateEvent({ deviceId: "dev-2" }));
  expect(res.statusCode).toBe(401);
});
```

(mirror for `submit.test.ts`: mismatched `x-device-id` → `401`, body never contains the victim's score).

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && npx vitest run src/handlers/getState.test.ts src/handlers/submit.test.ts`
Expected: FAIL (handlers call `authPlayer(gameId, auth)` without device).

- [ ] **Step 3: Implement device read-through in `getState.ts` and `submit.ts`**

Read header case-insensitively (`x-device-id`), pass to `authPlayer`. After auth, fire-and-forget `Update P# SET lastIp, lastSeenAt` wrapped in `try/catch` (log `[skip]` on failure, never throw). No play-payload changes.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && npx vitest run`
Expected: PASS (full suite green).

- [ ] **Step 5: Commit**

```bash
git add backend/src/handlers/getState.ts backend/src/handlers/submit.ts backend/src/handlers/getState.test.ts backend/src/handlers/submit.test.ts
git commit -m "feat: enforce device binding on state and submit"
```

### Task 5: Frontend — device id plumbing + resume UX

**Files:**
- Create: `frontend/src/lib/device.ts`
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/pages/Join.tsx`
- Modify: `frontend/src/pages/Play.tsx`
- Test: manual + `npm run typecheck && npm run build`

**Interfaces:**
- Consumes: `JoinRequest.deviceId`, `JoinResponse.resumed`, `DEVICE_ID_HEADER` value `"x-device-id"`.
- Produces: `getDeviceId(): string`; `api.join` sends `deviceId`, `api.state/submit` send the header; Join shows "Seat restored" on `resumed:true`; Play shows "This seat lives on another device." on device `401`.

- [ ] **Step 1: Write the failing check (no test runner in frontend — use typecheck)**

Add `frontend/src/lib/device.ts` with `getDeviceId()` backed by `localStorage "nimbus.device.v1"` + `crypto.randomUUID()` fallback, and reference it from `api.ts` before implementing the header send; run `cd frontend && npm run typecheck` and confirm the unused/missing wiring error you expect.

- [ ] **Step 2: Implement `device.ts` + `api.ts` header/body plumbing**

`api.join` includes `deviceId: getDeviceId()` in the POST body; `api.state/submit/lockPublic` attach `"x-device-id": getDeviceId()` headers via the shared `call()` helper.

- [ ] **Step 3: Implement Join/Play UX copy**

`Join.tsx`: on `response.resumed` show "Seat restored — taking you back in." then `nav(/play/code)`. `Play.tsx`: on `ApiError status 401` after a device change show "This seat lives on another device. Rejoin from the phone that took the seat."

- [ ] **Step 4: Run verification**

Run: `cd frontend && npm run typecheck && npm run build`
Expected: clean. Walk `/join/ABC234` → Join → Play at 360px, no h-overflow, re-Join restores the seat.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/device.ts frontend/src/lib/api.ts frontend/src/pages/Join.tsx frontend/src/pages/Play.tsx
git commit -m "feat: pin player seat to one device"
```

### Task 6: Docs + gates

**Files:**
- Modify: `docs/SRS.md`
- Modify: `Status.md`
- Modify: `scripts/verify_no_leak.py` (only if the gate needs the new admin-only `ip` field allowlisted)
- Test: gates

**Interfaces:**
- Consumes: final behavior of Tasks 1–5.
- Produces: SRS §3 documents the nickname-check Query + new `P#` attributes; Status.md phase/fix entry; gates green.

- [ ] **Step 1: Update `docs/SRS.md` §3 (DynamoDB patterns) + `Status.md` fix row**

Document: nickname check = existing `Query PK + begins_with(SK=P#)` + in-code `normalizeName` match (no new GSI); new `P#` attrs `deviceId/joinIp/lastIp/lastSeenAt`; resumed join skips META.

- [ ] **Step 2: Run the full gates**

Run: `cd backend && npm run typecheck && npm test`
Run: `cd frontend && npm run typecheck && npm run build`
Run: `python3 scripts/verify_no_leak.py && python3 scripts/verify_logic.py`
Expected: all green; play-channel payloads contain no `deviceId`/`joinIp`/`correctOption`.

- [ ] **Step 3: Commit**

```bash
git add docs/SRS.md Status.md scripts/verify_no_leak.py
git commit -m "docs: single-session device pinning"
```
