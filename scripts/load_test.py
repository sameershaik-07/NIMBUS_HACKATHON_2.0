"""Load test a Live Quiz room with simulated joins and one answer burst.

Join all requested players while the room is still in LOBBY, then have the
admin start it. The script waits for Q1 and measures one concurrent submit
burst. Ramp values are cumulative targets in the same room (100,300,500 means
join 100, then 200 more, then 200 more); answering never happens between waves.

Needs a deployed stack. Example:
  python3 scripts/load_test.py --url "$HTTP_API" --room ABC123 --ramp 100,300,500
"""
import argparse
from collections import Counter
import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor


def post(url, payload, token=None, device_id=None):
    headers = {"content-type": "application/json"}
    if token:
        headers["authorization"] = f"Bearer {token}"
    if device_id:
        headers["x-device-id"] = device_id
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers=headers,
        method="POST",
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            return json.load(response), (time.perf_counter() - t0) * 1000
    except urllib.error.HTTPError as error:
        return {"_http": error.code, "_body": error.read().decode()[:200]}, (time.perf_counter() - t0) * 1000
    except (TimeoutError, urllib.error.URLError) as error:
        return {"_error": str(error)}, (time.perf_counter() - t0) * 1000


def get(url, token=None, device_id=None):
    headers = {"authorization": f"Bearer {token}"} if token else {}
    if device_id:
        headers["x-device-id"] = device_id
    req = urllib.request.Request(
        url,
        headers=headers,
        method="GET",
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            return json.load(response), (time.perf_counter() - t0) * 1000
    except urllib.error.HTTPError as error:
        return {"_http": error.code, "_body": error.read().decode()[:200]}, (time.perf_counter() - t0) * 1000
    except (TimeoutError, urllib.error.URLError) as error:
        return {"_error": str(error)}, (time.perf_counter() - t0) * 1000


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


def device_id_for(index):
    """Stable per simulated phone: retries resume the same seat, never a new one."""
    return f"load-device-{index:06d}"


def join_to_count(base, room, target, team, seats, workers):
    if target < len(seats):
        print(f"ramp targets must increase; {target} is below {len(seats)} joined")
        return False
    pending = list(range(len(seats), target))
    failure_counts = Counter()
    for attempt in range(1, 4):
        if not pending:
            break
        print(f"joining {len(pending)} additional players (target {target}) ...")
        with ThreadPoolExecutor(max_workers=min(workers, len(pending))) as executor:
            futures = [
                (index, executor.submit(
                    post,
                    f"{base}/join",
                    {"roomCode": room, "nickname": f"bot{index}", "team": team,
                     "deviceId": device_id_for(index)},
                ))
                for index in pending
            ]
            pending = []
            for index, future in futures:
                body, _ = future.result()
                if isinstance(body, dict) and "playerToken" in body:
                    seats.append({"token": body["playerToken"], "deviceId": device_id_for(index)})
                else:
                    pending.append(index)
                    if isinstance(body, dict) and body.get("_http"):
                        failure_counts[f"HTTP {body['_http']}"] += 1
                    elif isinstance(body, dict) and body.get("_error"):
                        failure_counts["transport error"] += 1
                    else:
                        failure_counts["unexpected response"] += 1
        if failure_counts:
            print(f"join failures so far: {dict(failure_counts)}")
        if pending and attempt < 3:
            print(f"attempt {attempt}: {len(pending)} joins failed, retrying ...")
            time.sleep(0.1 * attempt)
    print(f"joined {len(seats)}/{target}")
    return len(seats) == target


def wait_for_question(base, room, seat, timeout_sec):
    deadline = time.monotonic() + timeout_sec
    while time.monotonic() < deadline:
        state, _ = get(f"{base}/state?gameId={room}", token=seat["token"], device_id=seat["deviceId"])
        if isinstance(state, dict) and state.get("status") == "ACTIVE":
            active = state.get("activeQuestion") or {}
            if active.get("qId"):
                return active
        if isinstance(state, dict) and state.get("_http"):
            print(f"state request failed: HTTP {state['_http']} {state.get('_body', '')}")
            return None
        time.sleep(1)
    return None


def answer_burst(base, room, qid, seats, option, workers):
    print(f"answering {qid} with {len(seats)} players ...")
    latencies = []
    duplicates = 0
    accepted = 0
    errors = 0
    error_counts = Counter()
    with ThreadPoolExecutor(max_workers=min(workers, len(seats))) as executor:
        futures = [
            executor.submit(post, f"{base}/games/{room}/submit", {"qId": qid, "option": option},
                             token=seat["token"], device_id=seat["deviceId"])
            for seat in seats
        ]
        for future in futures:
            body, elapsed_ms = future.result()
            latencies.append(elapsed_ms)
            if isinstance(body, dict) and body.get("accepted"):
                accepted += 1
                if body.get("duplicate"):
                    duplicates += 1
            else:
                errors += 1
                if isinstance(body, dict) and body.get("_http"):
                    error_counts[f"HTTP {body['_http']}"] += 1
                elif isinstance(body, dict) and body.get("_error"):
                    error_counts["transport error"] += 1
                else:
                    error_counts["rejected answer"] += 1
    p50 = percentile(latencies, 50)
    p95 = percentile(latencies, 95)
    print(f"answered: {accepted}/{len(seats)} accepted, {duplicates} duplicate:true, {errors} rejected/errors")
    if error_counts:
        print(f"submit failures: {dict(error_counts)}")
    print(f"submit->ack: p50={p50:.0f}ms p95={p95:.0f}ms (SLO: p95 < 250ms)")
    return {"joined": len(seats), "answered": accepted, "duplicates": duplicates,
            "errors": errors, "p50": round(p50, 1), "p95": round(p95, 1)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", required=True, help="HttpApi base URL")
    parser.add_argument("--room", required=True, help="Fresh Live Quiz room in LOBBY with no existing players")
    parser.add_argument("--players", type=int, default=50)
    parser.add_argument("--ramp", default="", help="Cumulative targets such as 100,300,500")
    parser.add_argument("--team", default="A", choices=["A", "B"])
    parser.add_argument("--option", default="A", choices=["A", "B", "C", "D"])
    parser.add_argument("--workers", type=int, default=100, help="Maximum in-flight HTTP requests")
    parser.add_argument("--start-timeout", type=int, default=300, help="Seconds to wait for the admin to start")
    args = parser.parse_args()
    if args.players < 1 or args.workers < 1 or args.start_timeout < 1:
        parser.error("players, workers, and start-timeout must be positive")

    base = args.url.rstrip("/")
    levels = [int(value) for value in args.ramp.split(",") if value.strip()]
    if not levels:
        levels = [args.players]
    if any(level < 1 for level in levels) or levels != sorted(set(levels)):
        parser.error("ramp values must be positive, unique, and increasing")

    seats = []
    for target in levels:
        if not join_to_count(base, args.room, target, args.team, seats, args.workers):
            sys.exit(f"Only {len(seats)} players joined; stop and use a fresh lobby room")

    print(f"All {len(seats)} players joined. Start the Live Quiz in the admin screen now.")
    question = wait_for_question(base, args.room, seats[0], args.start_timeout)
    if not question:
        sys.exit("No active question observed before timeout; start the room and re-run with a fresh lobby")

    result = answer_burst(base, args.room, question["qId"], seats, args.option, args.workers)
    print(f"\nLoad result: {result}")
    print("This measures join waves and one answer burst; it does not measure WebSocket delivery or a full 10-question game.")
    print("Paste measured p50/p95 into docs/SRS.md §10 after recording the room size and worker count.")
    if result["errors"] or result["answered"] != len(seats):
        sys.exit("Load test failed: not every player received an accepted answer")


if __name__ == "__main__":
    main()
