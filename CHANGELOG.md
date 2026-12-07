# Changelog

All notable changes to NIMBUS Arena are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/).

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
