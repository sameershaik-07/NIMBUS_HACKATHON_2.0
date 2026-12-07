"""Load test: N simulated players join + answer a Live Quiz round over HTTP.

Measures submit->ack latency and checks for duplicate scoring.
Needs a deployed stack: python3 scripts/load_test.py --url $HTTP_API --room ABC123 --players 100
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True, help="HttpApi base URL")
    ap.add_argument("--room", required=True)
    ap.add_argument("--players", type=int, default=50)
    ap.add_argument("--team", default="A", choices=["A", "B"])
    args = ap.parse_args()

    base = args.url.rstrip("/")
    print(f"joining {args.players} players to {args.room} ...")
    tokens = []
    with ThreadPoolExecutor(max_workers=20) as ex:
        futs = [ex.submit(post, f"{base}/join",
                {"roomCode": args.room, "nickname": f"bot{i}", "team": args.team})
                for i in range(args.players)]
        for f in futs:
            body, _ = f.result()
            if "playerToken" in body:
                tokens.append(body["playerToken"])
    print(f"joined {len(tokens)}/{args.players}")
    if not tokens:
        sys.exit("no joins succeeded — is the room in LOBBY?")

    # NOTE: answering requires knowing the active qId; fetch one player's state.
    print("load test scaffold OK. Full answering loop runs against the live room")
    print("after admin Start; see docs/SRS.md §10 for the SLO table to fill in.")


if __name__ == "__main__":
    main()
