# Contributing to NIMBUS Arena

Thanks for helping build NIMBUS Arena. This file is the working agreement for the repo.

## 1. Before you start

- Read [`AGENTS.md`](AGENTS.md), [`docs/PRD.md`](docs/PRD.md) and [`docs/SRS.md`](docs/SRS.md).
- The frontend is **paused** — do not add implementation code under `frontend/src/`.
- Never commit secrets: AWS keys, Cognito secrets, API keys, or real player data. `.env*` is
  ignored; only `*.env.example` files with placeholders belong in git.

## 2. Local setup

Required tools: **Node.js 22**, **Python 3.12**, **AWS CLI v2**, **AWS SAM CLI**, **Git**.

```bash
cd shared && npm ci
cd ../backend && npm ci && npm run build
```

Verification gates (all must be green before a PR is opened):

```bash
cd backend
npm run typecheck
npm test
python3 ../scripts/verify_logic.py
python3 ../scripts/verify_no_leak.py
sam validate --lint
```

## 3. Branching model

- `main` is protected. Nobody pushes to it directly after the initial bootstrap.
- Every change goes through a short-lived branch:

  | Prefix | Use |
  |---|---|
  | `feat/` | new capability |
  | `fix/` | bug fix |
  | `docs/` | documentation only |
  | `infra/` | SAM / AWS resources |
  | `test/` | tests and verification scripts |
  | `ci/` | GitHub Actions |
  | `chore/` | tooling and housekeeping |

- Rebase on the latest `main` before opening or updating a PR:

  ```bash
  git fetch origin && git rebase origin/main
  ```

## 4. Commit convention

Use [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <imperative summary>
```

| Type | When | Example |
|---|---|---|
| `feat` | new behavior | `feat(api): join game with idempotent player registration` |
| `fix` | bug fix | `fix(engine): ignore stale scheduler fires` |
| `docs` | docs only | `docs: add architecture overview to README` |
| `test` | tests / gates | `test: add no-answer-leak verification gate` |
| `ci` | workflows | `ci: gate PRs on typecheck and SAM lint` |
| `infra` | AWS resources | `infra: provision AppSync Events namespaces` |
| `build` | build/deps | `build(backend): bootstrap TypeScript Lambda workspace` |
| `chore` | housekeeping | `chore: initialize repository tooling` |

Rules: imperative mood, lowercase summary, no trailing period, ≤72 characters, one logical
change per commit. Reference issues in the body (`Refs #12`) or PR description (`Closes #12`).

## 5. Pull request process

1. Create or pick an issue first; add it to the right milestone and labels.
2. Branch from `main`, make atomic commits, rebase on latest `main`.
3. Push and open a PR against `main`. **PR titles must be valid conventional commits.**
4. Fill the PR template: summary, test plan, evidence (logs/screenshots), risk/rollback.
5. CI (`pr-check`) must be green; get **at least one peer approval**.
6. Merge with **Rebase and merge** (linear history). Never squash-merge or merge-commit.
7. Delete the head branch after merge.

Because we rebase-merge, the commit messages you write are exactly what lands on `main` —
make them count.

## 6. Review checklist

Reviewers verify both quality and the architecture invariants:

- [ ] No `correctOption` in any player-facing event before lock; `toPublicQuestion()` used.
- [ ] Clients never publish; only Lambda publishes to AppSync Events with IAM/SigV4.
- [ ] Every broadcast carries monotonic `seq`; clients apply `GET /state` snapshot first.
- [ ] All timestamps are server-side (`requestContext.timeEpoch`), never client clocks.
- [ ] Exactly-once scoring via conditional `A#` writes; no check-then-write races.
- [ ] Room code = `gameId`; no GSIs or scans; questions in `Q#`, answers in `A#`.
- [ ] `zod` at every network boundary; TypeScript `strict`, no `any`.
- [ ] New/changed events added to `shared/types.ts` before either end.
- [ ] Tests and `Status.md` updated; no secrets, PII, or answer keys in logs.
- [ ] 360 px mobile check for any UI (when frontend work resumes).

## 7. Deployment

Deployment is documented in `docs/SRS.md` §13. AWS credentials are never stored in the repo;
use the `production` GitHub Environment with environment-scoped secrets. Do not run
`sam deploy` from a laptop without the owner's approval.

## 8. Keeping the tracker current

`Status.md` is updated on **every** code change. If the change affects behavior or
architecture, update `docs/PRD.md` / `docs/SRS.md` in the same step.

## 9. Getting help

Open an issue with the `status:blocked` label, or ask a maintainer in the repo discussion.
