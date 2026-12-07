## Summary

<!-- What changed and why? 1–3 bullets. -->

## Linked issue

Closes #

## What changed

<!-- Key files, new endpoints/events, behavior changes. -->

## Test plan

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `python3 scripts/verify_logic.py`
- [ ] `python3 scripts/verify_no_leak.py`
- [ ] `sam validate --lint` (if infra changed)
- [ ] Manual smoke check (if behavior changed)

## Evidence

<!-- Paste test output, `sam validate` result, or screenshots. Required for PR review. -->

## Risk / rollback

<!-- What could break, and how do we revert? -->

## Checklist

- [ ] PR title is a valid conventional commit
- [ ] Commits are atomic and rebased on `main`
- [ ] `Status.md` updated (and PRD/SRS if behavior changed)
- [ ] No secrets, PII, or answer keys added
