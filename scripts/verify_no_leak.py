"""No-answer-leak gate (CI): assert no pre-lock player payload can carry an answer.

Checks:
1. shared/types.ts: PublicQuestion has no answer field; PlayEvent pre-lock
   variants (GAME_STARTED/QUESTION_PUSHED) have no correctOption/answer key.
2. backend handlers: no play-channel publish passes correctOption except
   QUESTION_LOCKED (grep over src/handlers + lib).
Run: python3 scripts/verify_no_leak.py
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
failures = []


def fail(msg):
    print(f"[FAIL] {msg}")
    failures.append(msg)


shared = (ROOT / "shared" / "types.ts").read_text()

# 1a. PublicQuestion must not contain answer-ish fields
# (word-boundary match; "OptionKey" is a type name, not an answer field)
m = re.search(r"interface PublicQuestion \{(.*?)\}", shared, re.S)
if not m:
    fail("PublicQuestion interface not found in shared/types.ts")
elif re.search(r"correctOption|\banswer\b|\banswerKey\b|\bsecret\b", m.group(1), re.I):
    fail(f"PublicQuestion leaks answer-ish field: {m.group(1)!r}")
else:
    print("[ok] PublicQuestion has no answer field")

# 1b. Pre-lock play events must not carry correctOption.
# NOTE: the union body cannot be captured with `=(.*?);` — the first `;` sits
# inside GAME_STARTED's fields. Split the section on top-level `|` instead and
# assert every expected variant was actually inspected.
play_section_1b = shared.split("export type PlayEvent")[1].split("export type AdminEvent")[0]
EXPECTED_PLAY = {"GAME_STARTED", "QUESTION_PUSHED", "QUESTION_LOCKED", "GAME_OVER", "ROPE_UPDATE"}
seen: set[str] = set()
for variant in re.split(r"\n\s*\|", play_section_1b):
    m = re.search(r'type:\s*"([A-Z_]+)"', variant)
    if not m:
        continue
    vtype = m.group(1)
    seen.add(vtype)
    if vtype == "QUESTION_LOCKED":
        continue  # post-lock reveal may carry the key
    if re.search(r"correctOption|correct_answer|answerKey", variant):
        fail(f"PlayEvent {vtype} carries an answer field pre-lock")
    else:
        print(f"[ok] PlayEvent {vtype} carries no answer field")
if seen != EXPECTED_PLAY:
    fail(f"PlayEvent variants inspected {sorted(seen)} != expected {sorted(EXPECTED_PLAY)}")

# 1c. Play GAME_OVER must not carry team scores (admin-only). A final rope
# offset is safe because ROPE_UPDATE already broadcasts the same derived value.
play_section = shared.split("export type PlayEvent")[1].split("export type AdminEvent")[0]
variants = re.findall(r"\{[^}]*?type:\s*\"([A-Z_]+)\"(.*?)\}", play_section, re.S)
game_over_bodies = [b for t, b in variants if t == "GAME_OVER"]
if not game_over_bodies:
    fail("PlayEvent GAME_OVER missing")
elif any(re.search(r"teamAScore|teamBScore", b) for b in game_over_bodies):
    fail("PlayEvent GAME_OVER carries team scores (admin-only)")
else:
    print("[ok] PlayEvent GAME_OVER carries no team scores (derived rope offset is allowed)")
rope_bodies = [b for t, b in variants if t == "ROPE_UPDATE"]
if not rope_bodies:
    fail("PlayEvent ROPE_UPDATE missing (rope sync for player phones)")
elif any(re.search(r"correctOption|correct_answer|answerKey", b) for b in rope_bodies):
    fail("PlayEvent ROPE_UPDATE carries an answer field")
else:
    print("[ok] PlayEvent ROPE_UPDATE carries scores only, no answers")
# 1d. No play-channel publish may carry the key except QUESTION_LOCKED.
# The file allowlist above cannot see a `correctOption` smuggled into a
# publishPlay argument, so inspect the published object directly.
for path in sorted((ROOT / "backend" / "src").rglob("*.ts")):
    if path.name.endswith(".test.ts"):
        continue  # fixtures may carry answer keys to assert they never leave
    text = path.read_text()
    for m in re.finditer(r"publishPlay\s*\(\s*\w+\s*,\s*\w+\s*,(.*?)\}\s*\)", text, re.S):
        event_literal = m.group(1)
        if "correctOption" in event_literal and "QUESTION_LOCKED" not in event_literal:
            fail(f"{path.relative_to(ROOT)} publishes correctOption to the play channel outside QUESTION_LOCKED")

for path in sorted((ROOT / "backend" / "src").rglob("*.ts")):
    if path.name.endswith(".test.ts"):
        continue  # fixtures may carry answer keys to assert they never leave
    text = path.read_text()
    # Strip comments: the gate is about shipped code paths, not prose that
    # happens to name the field.
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    text = re.sub(r"//[^\n]*", "", text)
    if "correctOption" in text:
        rel = path.relative_to(ROOT)
        if path.name in ("lock.ts",) or "correctOption: q" in text or "correctOption: Q" in text:
            print(f"[ok] {rel} references correctOption (lock-time reveal path)")
        elif "toPublicQuestion" in text or "ServerQuestion" in text or "correctOption: OptionKey" in text:
            print(f"[ok] {rel} references correctOption (storage/compare path)")
        else:
            fail(f"{rel} references correctOption outside an approved path")

print("PASS" if not failures else f"{len(failures)} FAILURES")
sys.exit(1 if failures else 0)
