# NIMBUS Arena — Project Instructions

Read this before touching any code. Companion docs: `docs/PRD.md` (what), `docs/SRS.md` (how).
Area-specific rules live in `backend/AGENTS.md` and `frontend/AGENTS.md`.

## 1. What this is

Serverless real-time multiplayer for two campus games (Tug of War + Live Quiz).
**Broadcast-only realtime:** Lambda is the sole publisher to AppSync Events (IAM, SigV4 POST `/event`).
Players/admins subscribe only — they never publish. All client→server traffic is API Gateway HTTP + Lambda.

**Live tracker: `Status.md`** — update it on every code change (new file, fix, decision).
If the change affects behavior/architecture, update `docs/PRD.md` / `docs/SRS.md` in the same step.
Frontend pause was lifted 2026-12-09 (owner decision, see `Status.md`); `frontend/src/` is under active development.

## 2. Commands

| Task | Command |
|---|---|
| Backend install/build | `cd shared && npm ci && cd ../backend && npm ci && npm run build` |
| Backend typecheck | `cd backend && npm run typecheck` |
| Backend tests | `cd backend && npm test` |
| Math/logic check (no Node here) | `python3 scripts/verify_logic.py` |
| No-leak gate | `python3 scripts/verify_no_leak.py` |
| Deploy backend | `cd backend && npm ci && npm run build && sam build && sam deploy` |
| Frontend dev/build | `cd frontend && npm i && npm run dev` / `npm run build` |
| Load test (needs deployed stack) | `python3 scripts/load_test.py --url $HTTP_API --room $CODE` |

## 3. Architecture invariants (never violate)

1. **Never send `correctOption` to a play channel before lock.** Use `toPublicQuestion()`. Never hand-build a player payload.
2. **Clients never publish.** Publish auth is IAM-only on both namespaces; subscribe is key/Cognito (play) and Cognito-only (admin).
3. **Every broadcast carries monotonic `seq`** from `ADD seq :1 … RETURN_UPDATED_NEW`. Clients apply `GET /state` snapshot first, then drop events with `seq ≤ snapshot.seq`.
4. **All timestamps are server-side.** Speed scoring uses API Gateway `requestContext.timeEpoch`, never client clocks or post-cold-start `Date.now()`.
5. **Exactly-once scoring** via `Put A#… condition attribute_not_exists` inside the scoring transaction. No separate "check then write".
6. **Room code = gameId** (`^[A-Z2-9]{6}$`). No lookup tables, no GSIs.
7. **Questions are separate `Q#` items; answers are `A#` items.** Never embed the bank in `META` (400 KB limit).

## 4. Conventions

- TypeScript `strict`, no `any` (use `unknown` + narrowing). `zod` at every network boundary.
- Shared types in `shared/types.ts` only — both ends import from there; never duplicate event/REST shapes.
- DynamoDB: single table, key helpers from `backend/src/lib/dynamo.ts` (`pk()`, `skQuestion()`, …). No scans; all access patterns are in SRS §3.
- Errors: use `backend/src/lib/responses.ts` helpers (`ok/bad/unauthorized/conflict/…`); player-facing messages stay generic.
- Logging: structured `console.*` with room/player IDs; no PII, no answer keys in player-path logs; 7-day retention.

## 5. Pre-PR verification checklist (CI enforces the starred items)

- [ ] *`npm run typecheck` clean (backend + frontend + shared)
- [ ] *`vitest run` green
- [ ] *`python3 scripts/verify_no_leak.py` green
- [ ] New/changed events added to `shared/types.ts` first, then both ends
- [ ] New DynamoDB access uses an existing pattern or documents a new one in SRS §3
- [ ] Mobile check: 360 px wide, ≥48 px targets, no horizontal scroll
- [ ] Admin-only visuals (rope, full leaderboard) not referenced by player components

## 6. GitHub workflow (bonus marks depend on this)

- Protected `main`; work on `feat/<slug>` or `fix/<slug>`; PR with description + evidence (screenshot/log); ≥1 peer review; rebase and merge (linear history).
- Conventional commits: `feat:`, `fix:`, `docs:`, `infra:`, `test:`. Both teammates commit across the buildathon window.
- Keep the two halves balanced: frontend in `frontend/`, cloud/engine in `backend/`, contract in `shared/`.

## 7. Directory map

```
shared/types.ts          contract: events, REST, schemas, scoring math
backend/template.yaml    SAM: table, Event API, HTTP API, 12 Lambdas, Cognito, S3+CF, SNS alarms, budget
backend/samconfig.toml    deploy defaults (stack nimbus-arena-dev, ap-south-1)
backend/src/handlers/    createGame join roomInfo getState adminGet start next lock finish submit schedulerLock fullscreenWarning
backend/src/lib/         dynamo responses identity(auth tokens) store events(publish) seq scheduler earlyLock tugProgress finishGame
backend/game_math.py     Python mirror of scoring math (this env has no Node)
frontend/src/            React 18 SPA: player join/play + host console (pause lifted 2026-12-09)
docs/PRD.md docs/SRS.md  product + engineering specs (Status.md tracks sync)
docs/AWS_ACCESS.md       how to give the agent AWS credentials (read before sharing keys)
Status.md                living tracker: phases, fixes, verification log — update on every change
scripts/                 verify_logic.py verify_no_leak.py verify_harness_contract.py verify_rope_finish.py smoke_test.py load_test.py provision_aws.py
.github/workflows/       pr-check.yml (CI gates) + deploy-backend.yml + deploy-frontend.yml (auto deploy on main)
```

## 8. OpenCode tooling (Buildathon lean setup)

Project config: `opencode.json` (committed; OpenCode v2 format — `plugins` + `mcp.servers`).
Secrets stay in shell env (`export GITHUB_PAT=...`), never in `opencode.json`.

| Need | Tool | Notes |
|---|---|---|
| Spec→plan→TDD workflow | Superpowers plugin | Loads automatically; brainstorm before features, systematic-debugging before fixes |
| Live library/framework docs | Context7 MCP | Query before writing boilerplate or stating API facts |
| AWS docs + serverless patterns | AWS Knowledge MCP | Query before writing SAM/IAM/AppSync config |
| Cost justification for judges | AWS Pricing MCP (`uvx`) | Requires `uv`; record cost breakdown in `README.md` |
| Mobile + multi-tab sync tests | Playwright MCP | 390×844 viewport, no h-overflow; 1 admin + 2 player contexts |
| PRs, reviews, issues | `gh` CLI (already authed) — GitHub MCP dropped: endpoint has no DCR for OAuth and server env can't resolve `{env:}` headers |
| Game mechanics guardrails | `.opencode/skills/nimbus-rules` | Rope/leaderboard = admin-only; `500 + time_left` quiz scoring |
| UI craft + React perf + a11y | `.agents/skills/` (`frontend-design`, `vercel-react-best-practices`, `web-design-guidelines`) + `skills-lock.json` | Consult on frontend work |
| Astryx design system | Global CLI (`npm i -g @astryxdesign/cli`, needs Node ≥22.13) | React 19 + StyleX; do NOT run `astryx init` or add project deps without owner approval; use `astryx docs/search` + Context7 for API facts |
| 21st Dev components | CLI installed globally (`21st`, logged in); MCP `21st-dev` connected via per-machine global config (Find+Generate tools only via `x-21st-tools: core`) | Token in `~/.config/21st/auth.json` → `Authorization` header in `~/.config/opencode/opencode.jsonc` (never in repo); if MCP auth fails later, re-run `21st login` and ask agent to re-wire; search free, `get_component`/generate paid |
| Anti-slop build skill | `.agents/skills/hallmark` | `/hallmark <prompt>`; 50 themes, sloplint browser gates via Playwright MCP |
| Interactive figures | `.agents/skills/hairline-create` + `hairline-adopt` | Agent skills that draw pointer-reactive figures; npm package (`@lucasmarkes/hairline`) only when frontend resumes |
| Redline review skill | `.agents/skills/unslop` | `/unslop <screen>` audit-then-edit passes; CC-BY-4.0 — credit Damir Sokolovsky + link repo when sharing output; story video needs ffmpeg |
| Game-dev skills (25) | `.agents/skills/` from `gamedev-skills/awesome-gamedev-agent-skills` | `router` + 6 web-engine (three.js/Phaser/PixiJS) + 15 disciplines (`game-feel`, `game-ui-ux`, `create-game-assets`, `audio-design`, `camera-systems`, …) + `game-docs` / `game-jam` / `prototype-fast`; Apache-2.0, notice in `.agents/skills/NOTICE-awesome-gamedev-agent-skills`; re-add with `npx skills add gamedev-skills/awesome-gamedev-agent-skills` or copy folders by hand |

Verification gate for tooling changes: `opencode mcp list` shows connected; skill tool lists the project skills (25 gamedev entries under `.agents/skills/` plus the design/UI set).
