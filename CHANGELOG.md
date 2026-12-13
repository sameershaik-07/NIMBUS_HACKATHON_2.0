# Changelog

All notable changes to NIMBUS Arena are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Added

- Single-session seat pin: the client mints a stable per-phone `deviceId`
  (`nimbus.device.v1`), sends it on `/join`, and repeats it as `x-device-id`
  on `/state` and `/submit`. Rejoining from the same phone resumes the seat
  (`resumed:true`, secret rotated, no extra headcount); a nickname already
  taken returns 409; a seat opened from another phone is rejected with a
  rejoin prompt. CORS allows `x-device-id`.
- Player "room isn't answering" card is now recoverable: in-place **Try
  again** retry plus a connection hint; host QR/copy-link prefers the
  server-issued `joinUrl` so localhost dev origins never reach player phones.

### Changed

- Admin Tug of War arena now uses the supplied stadium illustration as the full
  stage: 1–5 sprites per side with ready/pull/heave/anchor/slip/win poses, a
  shared rope at hand height driven by `ropeOffset`, and live scores inside the
  stadium's score plates. Sprites are normalised to WebP under
  `frontend/public/arena/`; player routes are untouched.

### Fixed

- Admin tug arena: removed the Team B sprite mirror (the blue art already faces
  the centre, so the flip turned the squad away from the rope) and thinned the
  rope to hand scale.
- Admin tug finale no longer shows the live `Finished 0 of N` progress line after
  the game ends; it reads `Final result is on the board`.
- Deploy: added `iam:PassRole` for schedule creation; removed stale `ApiKeyExpiryDays`
  override; budget alarm email is now the `NotificationEmail` parameter.
- Scoring: `A#` answers carry TTL; tug double-finish overcount closed; duplicate-submit
  responses unified (`duplicate:true` with recorded score on both paths).
- Rope: normalized to 4 units per correct answer at any points-per-question rate.
- Realtime: play-channel `GAME_OVER` carries winner text only (scores/rope admin-only);
  admin snapshot includes the current answer key; `lastScorerName` populated.
- Scale: paginated player listing, concurrent lock penalties and order assignment,
  chunked tug bank fetch.
- Robustness: orphan-room rollback on bank-write failure; race-lost finish reports success.

### Tooling

- Added 25 game-development agent skills from `gamedev-skills/awesome-gamedev-agent-skills`
  (Apache-2.0): router, three.js/Phaser/PixiJS engine skills, cross-engine disciplines
  (game feel, game UI/UX, asset creation, audio, camera, save, performance), and the
  game-docs/game-jam/prototype-fast workflows. `skills-lock.json` pins all 31 skill sources.

## [0.1.0] - 2026-12-07

### Added

- Shared contract (`shared/types.ts`) with zod schemas, event/REST types, scoring and rope math.
- Ten Lambda handlers: createGame, join, getState, adminGet, start, next, lock, submit, finish,
  schedulerLock.
- Backend libs: DynamoDB keys, responses, player identity, state store, AppSync Events publisher,
  EventBridge Scheduler client, idempotent finish rollup.
- SAM infrastructure: DynamoDB, AppSync Events namespaces, HTTP API, Cognito, S3 + CloudFront,
  budget alarm, stack outputs.
- Verification: 8 vitest tests, Python logic/no-leak gates, 100-player load-test harness.
- CI: PR gates for typecheck, tests, conventional PR titles, Python gates, SAM lint; manual
  environment-scoped deploy workflow.
- Documentation: PRD, SRS, AGENTS guides, AWS access guide, status tracker, demo runbook.
- GitHub contribution setup: protected `main`, rebase-only merges, templates, labels, milestones,
  linked issues, nine feature PRs.
