"""Gate: the Python HTTP harnesses must honour the shared join/device contract.

`JoinRequestSchema` requires `deviceId`, and `authPlayer` requires `x-device-id`
on /state and /submit. Both harnesses silently went stale when the single-session
seat pin landed; this check fails CI instead of letting a smoke/load run 400.
"""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
HARNESSES = {
    "scripts/smoke_test.py": (
        r'"deviceId":\s*devices\[i\]',
        r'device_id=devices\[0\]',
        r'device_id=devices\[i\]',
    ),
    "scripts/load_test.py": (
        r'"deviceId":\s*device_id_for\(index\)',
        r'device_id=seat\["deviceId"\]',
        r'headers\["x-device-id"\]',
    ),
}


def main() -> int:
    ok = True
    shared = (ROOT / "shared/types.ts").read_text()
    if not re.search(r'deviceId:\s*z\.string\(\)\.min\(8\)', shared):
        print("[fail] shared/types.ts no longer requires deviceId (min 8) — update this gate")
        ok = False
    else:
        print("[ok] JoinRequestSchema requires deviceId")
    for path, patterns in HARNESSES.items():
        source = (ROOT / path).read_text()
        file_ok = True
        for pattern in patterns:
            if not re.search(pattern, source):
                print(f"[fail] {path} missing {pattern}")
                file_ok = False
        if '"x-device-id"' not in source and 'headers["x-device-id"]' not in source:
            print(f"[fail] {path} never sends x-device-id")
            file_ok = False
        if file_ok:
            print(f"[ok] {path} sends deviceId + x-device-id")
        ok = ok and file_ok
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
