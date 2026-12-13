# SDD ledger — plan: docs/superpowers/plans/2026-12-13-host-auth-demo-removal.md
Pre-flight: T1→T2 share Admin.tsx (T1 adds PasswordInput, T2 deletes demo around it — no conflict, sequential).
Pre-flight: T2→T3 share live-only api/auth (T3 consumes direct api.* calls — matches T2 output).
Pre-flight: T3→T4 share demo-file deletion boundary (T3 removes all imports first — matches T4 precondition).
Pre-flight: no conflicting interfaces; tasks run in order.
Ruling: TDD adapted to verification-based RED/GREEN (grep + typecheck + build) — repo has no frontend unit tests covering these paths; each task watches the "after" check fail (refs present/toggle absent) before implementing, then pass after. Cost if wrong: a deletion could miss a reference; the Task 4 tree-wide grep is the backstop.
Task 1: complete (tests: npm run typecheck → clean; grep PasswordInput count=10, autocomplete/minLength/required pass-through intact)
Task 2: complete (tests: typecheck clean; 3 files demo-free; stale MOCK-ADMIN can no longer resolve — jwt init is loadAdminJwt() only)
Task 3: complete (tests: typecheck clean; 7 files demo-free; session effects unconditional, missing token redirects to /admin)
