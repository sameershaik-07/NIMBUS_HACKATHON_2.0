"""Smoke test: create -> join -> start -> submit -> lock -> next -> finish.

Covers one Live Quiz room end-to-end over HTTP (admin JWT required).
Usage:
  python3 scripts/smoke_test.py --url $HTTP_API --admin-jwt $ADMIN_JWT
  python3 scripts/smoke_test.py --help
Tug path:
  python3 scripts/smoke_test.py --url $HTTP_API --admin-jwt $ADMIN_JWT --game-type TUG_OF_WAR
"""
import argparse
import json
import sys
import uuid
import urllib.request
import urllib.error

BANK_QUIZ = [
    {"text": "Smoke Q1: 2+2?", "options": {"A": "4", "B": "3", "C": "5", "D": "6"}, "correctOption": "A"},
    {"text": "Smoke Q2: sky color?", "options": {"A": "blue", "B": "green", "C": "red", "D": "yellow"}, "correctOption": "A"},
]
BANK_TUG = [
    {"text": "Tug Q1: 1+1?", "options": {"A": "2", "B": "3", "C": "4", "D": "5"}, "correctOption": "A"},
    {"text": "Tug Q2: 3+3?", "options": {"A": "6", "B": "5", "C": "7", "D": "8"}, "correctOption": "A"},
]


def req(method, url, payload=None, token=None, admin_jwt=None, device_id=None):
    headers = {"content-type": "application/json"}
    auth = admin_jwt or (f"Bearer {token}" if token else None)
    if auth:
        headers["authorization"] = auth if auth.startswith("Bearer ") else f"Bearer {auth}"
    if device_id:
        headers["x-device-id"] = device_id
    data = json.dumps(payload).encode() if payload is not None else None
    r = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=15) as resp:
            return json.load(resp), resp.status
    except urllib.error.HTTPError as e:
        return {"_http": e.code, "_body": e.read().decode()[:300]}, e.code


def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f" — {detail}" if detail and not cond else ""))
    if not cond:
        sys.exit(f"smoke FAILED at: {name} {detail}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True, help="HttpApi base URL")
    ap.add_argument("--admin-jwt", required=True, help="Cognito admin JWT (Bearer value or raw)")
    ap.add_argument("--game-type", default="LIVE_QUIZ", choices=["LIVE_QUIZ", "TUG_OF_WAR"])
    ap.add_argument("--time-limit", type=int, default=60)
    args = ap.parse_args()

    base = args.url.rstrip("/")
    jwt = args.admin_jwt
    bank = BANK_TUG if args.game_type == "TUG_OF_WAR" else BANK_QUIZ

    # 1. create
    body, code = req("POST", f"{base}/games",
                     {"gameType": args.game_type, "questions": bank,
                      **({"timeLimitSec": args.time_limit} if args.game_type == "LIVE_QUIZ" else {})},
                     admin_jwt=jwt)
    check("create room", code in (200, 201) and "roomCode" in body, str(body)[:200])
    room = body["roomCode"]
    print(f"room: {room}")

    # 2. join two players
    teams = ["A", "B"] if args.game_type == "TUG_OF_WAR" else [None, None]
    devices = [f"smoke-device-{i:06d}-{uuid.uuid4().hex[:8]}" for i in range(2)]
    tokens = []
    for i, team in enumerate(teams):
        payload = {"roomCode": room, "nickname": f"smoke{i}", "deviceId": devices[i]}
        if team:
            payload["team"] = team
        body, code = req("POST", f"{base}/join", payload)
        check(f"join player{i}", code in (200, 201) and "playerToken" in body, str(body)[:200])
        tokens.append(body["playerToken"])
    print("joined 2 players")
    # Same phone rejoining must resume the seat, not mint a duplicate.
    resume, code = req("POST", f"{base}/join",
                       {"roomCode": room, "nickname": "smoke0-again", "deviceId": devices[0]})
    check("same-device rejoin resumes", code == 200 and resume.get("resumed") is True, str(resume)[:200])
    tokens[0] = resume["playerToken"]

    # 3. start
    body, code = req("POST", f"{base}/games/{room}/start", {}, admin_jwt=jwt)
    check("start", code == 200, str(body)[:200])

    # 4. state + submit one answer per player
    body, code = req("GET", f"{base}/state?gameId={room}", token=tokens[0], device_id=devices[0])
    check("state", code == 200 and "seq" in body, str(body)[:200])
    if args.game_type == "TUG_OF_WAR":
        bank_qs = body.get("bank") or []
        check("tug bank visible", len(bank_qs) == len(bank), f"got {len(bank_qs)}")
        qid = bank_qs[0]["qId"]
    else:
        aq = body.get("activeQuestion") or {}
        check("quiz active question", bool(aq.get("qId")), str(body)[:200])
        qid = aq["qId"]
    for i, t in enumerate(tokens):
        body, code = req("POST", f"{base}/games/{room}/submit",
                         {"qId": qid, "option": "A"}, token=t, device_id=devices[i])
        check(f"submit player{i}", code == 200 and body.get("accepted"), str(body)[:200])
        if i == 0:
            # Duplicate while the question is still open (before all-answered lock).
            body, code = req("POST", f"{base}/games/{room}/submit",
                             {"qId": qid, "option": "A"}, token=t, device_id=devices[i])
            check("double-submit duplicate:true",
                  code == 200 and body.get("duplicate") is True, str(body)[:200])

    # 5. lock (quiz) / finish (tug resolves via finish)
    if args.game_type == "LIVE_QUIZ":
        body, code = req("POST", f"{base}/games/{room}/lock", {"index": 0}, admin_jwt=jwt)
        check("lock", code in (200, 409), str(body)[:200])
        body, code = req("POST", f"{base}/games/{room}/next", {}, admin_jwt=jwt)
        check("next", code == 200, str(body)[:200])

    # 6. finish
    body, code = req("POST", f"{base}/games/{room}/finish", {}, admin_jwt=jwt)
    check("finish", code == 200 and body.get("finished"), str(body)[:200])

    print(f"\nSMOKE PASS: {args.game_type} room {room} create->join->start->submit->lock/next->finish")


if __name__ == "__main__":
    main()
