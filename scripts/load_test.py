"""Load test: N simulated players join + answer a Live Quiz round over HTTP.

Measures submit->ack latency and checks for duplicate scoring.
Needs a deployed stack. Ramp example:
  python3 scripts/load_test.py --url $HTTP_API --room ABC123 --ramp 100,300,500
Single level:
  python3 scripts/load_test.py --url $HTTP_API --room ABC123 --players 100
"""
import argparse
import statistics
import sys
import time
import urllib.request
import urllib.error
import json
from concurrent.futures import ThreadPoolExecutor


def post(url, payload, token=None):
    req = urllib.request.Request(
        url, data=json.dumps(payload).encode(),
        headers={"content-type": "application/json", **({"authorization": f"Bearer {token}"} if token else {})},
        method="POST",
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.load(r), (time.perf_counter() - t0) * 1000
    except urllib.error.HTTPError as e:
        return {"_http": e.code, "_body": e.read().decode()[:200]}, (time.perf_counter() - t0) * 1000


def get(url, token=None):
    req = urllib.request.Request(
        url,
        headers={**({"authorization": f"Bearer {token}"} if token else {})},
        method="GET",
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.load(r), (time.perf_counter() - t0) * 1000
    except urllib.error.HTTPError as e:
        return {"_http": e.code, "_body": e.read().decode()[:200]}, (time.perf_counter() - t0) * 1000


def percentile(data, p):
    if not data:
        return 0.0
    ordered = sorted(data)
    k = (len(ordered) - 1) * (p / 100.0)
    lo = int(k)
    hi = min(lo + 1, len(ordered) - 1)
    if lo == hi:
        return float(ordered[lo])
    frac = k - lo
    return float(ordered[lo] * (1 - frac) + ordered[hi] * frac)


def run_level(base, room, players, team, option):
    print(f"\n--- level: {players} players (team {team}) ---")
    print(f"joining {players} players to {room} ...")
    tokens = []
    pending = list(range(players))
    # Two passes: players retry once, like a real user tapping Join again.
    for attempt in (1, 2):
        if not pending:
            break
        with ThreadPoolExecutor(max_workers=20) as ex:
            futs = [(i, ex.submit(post, f"{base}/join",
                    {"roomCode": room, "nickname": f"bot{i}", "team": team}))
                    for i in pending]
            pending = []
            for i, f in futs:
                body, _ = f.result()
                if "playerToken" in body:
                    tokens.append(body["playerToken"])
                else:
                    pending.append(i)
        if pending:
            print(f"attempt {attempt}: {len(pending)} joins failed, retrying ...")
    print(f"joined {len(tokens)}/{players}")
    if not tokens:
        print("no joins succeeded — is the room in LOBBY?")
        return None

    # Discover the active question from one player's snapshot.
    state, _ = get(f"{base}/state?gameId={room}", token=tokens[0])
    active = (state.get("activeQuestion") or {}) if isinstance(state, dict) else {}
    qid = active.get("qId")
    if not qid:
        print("no active question — ask the admin to Start, then re-run.")
        return {"joined": len(tokens), "answered": 0, "note": "no-active-question"}

    print(f"answering {qid} with option {option} ...")
    latencies = []
    duplicates = 0
    accepted = 0
    errors = 0
    with ThreadPoolExecutor(max_workers=20) as ex:
        futs = [ex.submit(post, f"{base}/games/{room}/submit",
                {"qId": qid, "option": option}, token=t)
                for t in tokens]
        for f in futs:
            body, ms = f.result()
            latencies.append(ms)
            if isinstance(body, dict) and body.get("accepted"):
                accepted += 1
                if body.get("duplicate"):
                    duplicates += 1
            else:
                errors += 1
    latencies.sort()
    p50 = percentile(latencies, 50)
    p95 = percentile(latencies, 95)
    print(f"answered: {accepted}/{len(tokens)} accepted, "
          f"{duplicates} duplicate:true, {errors} rejected/errors")
    print(f"submit->ack: p50={p50:.0f}ms p95={p95:.0f}ms "
          f"(SLO: p95 < 250ms)")
    return {"joined": len(tokens), "answered": accepted,
            "duplicates": duplicates, "errors": errors,
            "p50": round(p50, 1), "p95": round(p95, 1)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True, help="HttpApi base URL")
    ap.add_argument("--room", required=True)
    ap.add_argument("--players", type=int, default=50)
    ap.add_argument("--ramp", default="",
                    help="Comma-separated player levels, e.g. 100,300,500 (overrides --players)")
    ap.add_argument("--team", default="A", choices=["A", "B"])
    ap.add_argument("--option", default="A", choices=["A", "B", "C", "D"])
    args = ap.parse_args()

    base = args.url.rstrip("/")
    levels = [int(x) for x in args.ramp.split(",") if x.strip().isdigit()] or [args.players]

    results = []
    for n in levels:
        r = run_level(base, args.room, n, args.team, args.option)
        if r is None:
            sys.exit(1)
        results.append((n, r))

    print("\n=== ramp summary ===")
    for n, r in results:
        print(f"{n}: {r}")
    print("Paste p50/p95 into docs/SRS.md §10.")


if __name__ == "__main__":
    main()
