---
name: nimbus-rules
description: Enforce exact NIMBUS BUILDATHON 2.0 game mechanics, scoring formulas, and admin/player screen boundaries for Tug of War and Live Quiz.
---

# NIMBUS BUILDATHON 2.0 Rules

## Common Constraints

- Players join directly via link or QR code with NO account creation.
- Admin uploads question bank (question, options, correct answer) from the same web app.
- Must run smoothly on mobile browsers with zero lag and real-time sync.

## Game 1: Online Tug of War

- Exactly 2 teams; 1 to 5 players per team.
- Every player answers ALL questions in the bank, in an individually jumbled order.
- Correct answer = points for team + rope moves toward that team. Wrong answer = 0 points, rope does not move.
- Winner = highest total team score. Tiebreaker = lower total answer time.
- STRICT UI RULE: Live rope and winning animation appear ONLY on the Admin screen, NEVER on player mobile screens.

## Game 2: Live Quiz

- Individual players (no teams); one question displayed simultaneously to all players.
- Admin sets per-question time limit (e.g., 60s or 120s) and manually clicks Next to advance.
- Scoring: Wrong or timeout = 0. Correct = 500 base + speed bonus proportional to remaining time (e.g., 60s limit answered in 6s => 500 + 54 = 554 pts).
- Tiebreaker = lower total answer time. Admin screen updates live leaderboard after each question.
