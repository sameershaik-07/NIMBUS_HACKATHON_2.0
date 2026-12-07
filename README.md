# NIMBUS Arena

> Serverless real-time multiplayer for campus events — **Tug of War** and **Live Quiz**.

Broadcast-only realtime on AWS AppSync Events; all client-to-server traffic goes through
API Gateway HTTP + Lambda. Single DynamoDB table, room code as `gameId`, no native WebSocket
handlers.

**Status:** backend engine and infrastructure are complete and verified; AWS deployment is
currently blocked by an organization-level policy. Frontend is paused by owner instruction.
See [`Status.md`](Status.md) for the living tracker.

## Documentation

- [Product requirements and rubric mapping](docs/PRD.md)
- [System architecture, API, and data model](docs/SRS.md)
- [Contributing guide](CONTRIBUTING.md)
- [AWS credential handoff](docs/AWS_ACCESS.md)

## Repository layout

```text
shared/types.ts     single contract for both ends (events, REST, zod, scoring math)
backend/            SAM template, 10 Lambdas, shared libs, tests, deploy config
frontend/           paused — only AGENTS.md for now
docs/               product + engineering specs
scripts/            verification and load-test scripts
.github/            PR/issue templates and CI workflows
Status.md           phase tracker and verification log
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

See `docs/SRS.md` for the full runbook and API reference.

## License

MIT — see [LICENSE](LICENSE).
