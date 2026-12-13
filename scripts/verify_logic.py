"""Verify game math against the problem-statement spec examples.

Mirrors shared/types.ts (authoritative) via backend/game_math.py.
Run: python3 scripts/verify_logic.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from game_math import quiz_points_for_answer, rope_offset, shuffled, rank_players

failures = []


def check(name, got, want):
    status = "ok" if got == want else "FAIL"
    print(f"[{status}] {name}: got={got} want={want}")
    if got != want:
        failures.append(name)


# Spec examples, 60s timer (p.4 of problem statement)
check("quiz 6s/60s", quiz_points_for_answer(True, 6000, 60), 554)
check("quiz 54s/60s", quiz_points_for_answer(True, 54000, 60), 506)
# 120s timer scales: bonus ceiling = T
check("quiz instant/120s", quiz_points_for_answer(True, 200, 120), 620)
check("quiz wrong", quiz_points_for_answer(False, 1000, 60), 0)
check("quiz timeout", quiz_points_for_answer(True, 61_000, 60), 0)
check("quiz grace boundary", quiz_points_for_answer(True, 60_400, 60), 500)
# Half-second boundaries: TS Math.round is half-up, Python round() is
# banker's — the mirror must agree with TS here (554/506 cases cover the rest).
check("quiz half-second up", quiz_points_for_answer(True, 5500, 60), 555)
check("quiz half-second up 2", quiz_points_for_answer(True, 1500, 60), 559)
check("quiz half-second up 3", quiz_points_for_answer(True, 7500, 60), 553)

# Rope (normalized: 1 correct answer = 4 units at 10 pts/question)
check("rope neutral", rope_offset(0, 0), 0)
check("rope A leads 10pts", rope_offset(10, 0), -4)
check("rope custom ppq", rope_offset(5, 0, 5), -4)
check("rope clamp", rope_offset(0, 1000), 100)

# Shuffle keeps all elements, deterministic with seed
bank = [f"q{i}" for i in range(10)]
s1, s2 = shuffled(bank, seed=7), shuffled(bank, seed=7)
check("shuffle deterministic", s1, s2)
check("shuffle complete", sorted(s1), sorted(bank))

# Ranking: score desc, time asc
board = rank_players([
    {"playerId": "a", "name": "A", "score": 100, "totalTimeMs": 5000},
    {"playerId": "b", "name": "B", "score": 100, "totalTimeMs": 3000},
    {"playerId": "c", "name": "C", "score": 200, "totalTimeMs": 9000},
])
check("rank order", [p["playerId"] for p in board], ["c", "b", "a"])

print("PASS" if not failures else f"{len(failures)} FAILURES")
sys.exit(1 if failures else 0)
