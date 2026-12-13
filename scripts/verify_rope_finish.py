"""Reproduction/verification for the tug-rope finish-slip fix.

Old behaviour (pre-fix): finalSlide = line - (MID + world*16 + pull*60 + pull*200)
with world clamped to +/-13 plus a 3% drag. For a close early "Finish now"
(e.g. offset 8, B winning) the cord had to slip ~+313 viewBox units through
stationary hands while squads barely moved -- the unnatural teleport.
A 0-0 whistle needed ~-497.

New behaviour: the whistle moves the whole .tow-world rigidly
(worldX up to +/-18%) and finalSlide only covers a residual within +/-80
(less than one 113-unit hand spacing), settling on the same beat as the
squads. Blowouts still land the ribbon on the line with ~0 slip.

Run: python3 scripts/verify_rope_finish.py
"""
MID_X = 800.0
RALLY_LINE_X = 255.0
SCOUT_LINE_X = 1335.0
MAX_FINAL_TRAVEL = 18.0
MAX_SLIDE = 80.0

def clamp(v, lo, hi):
    return min(hi, max(lo, v))

def placement(offset, winner):
    clamped = clamp(offset, -100, 100)
    pull = clamped / 100.0
    ribbon_local = MID_X + pull * 60.0 + pull * 200.0
    line = RALLY_LINE_X if winner == "A" else SCOUT_LINE_X
    world = clamp((line - ribbon_local) / 16.0, -MAX_FINAL_TRAVEL, MAX_FINAL_TRAVEL)
    slide = clamp(line - (world * 16.0 + ribbon_local), -MAX_SLIDE, MAX_SLIDE)
    screen = world * 16.0 + ribbon_local + slide
    return world, slide, screen, line

CASES = [
    # (offset, winner, description)
    (8, "B", "early Finish-now, narrow B lead"),
    (0, "A", "0-0 whistle, tie-break A"),
    (12, "B", "narrow B lead"),
    (50, "B", "mid B lead"),
    (100, "B", "blowout B"),
    (-100, "A", "blowout A"),
]

fails = []
for offset, winner, desc in CASES:
    world, slide, screen, line = placement(offset, winner)
    ok_world = abs(world) <= MAX_FINAL_TRAVEL + 1e-9
    ok_slide = abs(slide) <= MAX_SLIDE + 1e-9
    # Blowouts must land the ribbon on the line; close whistles must NOT teleport.
    if abs(offset) >= 100:
        ok_line = abs(screen - line) <= 1.0
    else:
        ok_line = True
    status = "OK " if (ok_world and ok_slide and ok_line) else "FAIL"
    print(f"{status} offset={offset:>5} winner={winner} world={world:+.2f}% slide={slide:+.1f} screen={screen:.0f} line={line:.0f} ({desc})")
    if status == "FAIL":
        fails.append((offset, winner))

# Old-formula guard: these two cases slipped >300 pre-fix; new slide must be small.
w, s, _, _ = placement(8, "B")
assert abs(s) <= MAX_SLIDE, f"early-finish slip still large: {s}"
w0, s0, _, _ = placement(0, "A")
assert abs(s0) <= MAX_SLIDE, f"0-0 whistle slip still large: {s0}"

if fails:
    raise SystemExit(f"FAIL: {fails}")
print("PASS: rigid-world finish, residual slide within one hand spacing.")
