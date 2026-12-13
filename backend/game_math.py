"""NIMBUS Arena backend — shared Python reference for logic verification.

Node.js is not available in this environment, so scoring/rope/ranking math
is mirrored here in Python and exercised by scripts/verify_logic.py.
The TypeScript implementation in shared/types.ts is authoritative;
this file must stay in sync with it.
"""
from __future__ import annotations
import math
import random

QUIZ_BASE_POINTS = 500
QUIZ_GRACE_MS = 500
TUG_POINTS_PER_CORRECT = 10


def quiz_points_for_answer(correct: bool, elapsed_ms: float, time_limit_sec: float) -> int:
    if not correct:
        return 0
    if elapsed_ms > time_limit_sec * 1000 + QUIZ_GRACE_MS:
        return 0
    elapsed_sec = elapsed_ms / 1000
    # Match TypeScript Math.round (half up toward +inf); Python round() is
    # banker's (half to even) and disagrees at exact .5 s boundaries.
    return QUIZ_BASE_POINTS + max(0, math.floor(time_limit_sec - elapsed_sec + 0.5))


def rope_offset(team_a_score: float, team_b_score: float, points_per_question: float = 10) -> float:
    per_q = points_per_question if points_per_question > 0 else 10
    diff = team_b_score - team_a_score
    return max(-100, min(100, (diff * 4) / per_q))


def shuffled(arr: list, seed: int | None = None) -> list:
    rng = random.Random(seed)
    a = list(arr)
    for i in range(len(a) - 1, 0, -1):
        j = rng.randrange(i + 1)
        a[i], a[j] = a[j], a[i]
    return a


def rank_players(players: list[dict]) -> list[dict]:
    ordered = sorted(players, key=lambda p: (-p["score"], p["totalTimeMs"]))
    return [{"rank": i + 1, **p} for i, p in enumerate(ordered)]
