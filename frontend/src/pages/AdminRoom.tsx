import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import type { AdminEvent, AdminSnapshot } from "../../../shared/types";
import { api, loadAdminJwt, saveAdminJwt } from "../lib/api";

function saveAdminJwtSafe(jwt: string): void {
  try {
    saveAdminJwt(jwt);
  } catch {
    /* ignore */
  }
}
import { subscribe } from "../lib/events";
import { isMockMode, mockApi, mockSubscribe } from "../lib/mock";
import { TugArena } from "../components/admin/TugArena";

export function AdminRoom() {
  const { roomCode = "" } = useParams();
  const code = roomCode.toUpperCase();
  const [snap, setSnap] = useState<AdminSnapshot | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [rope, setRope] = useState({ a: 0, b: 0, offset: 0, scorer: "" });
  const [progress, setProgress] = useState({ answered: 0, total: 0 });
  const joinUrl = `${window.location.origin}/join/${code}`;

  const refresh = useCallback(async () => {
    let jwt = loadAdminJwt();
    if (!jwt && isMockMode()) {
      jwt = "MOCK-ADMIN"; // mock rooms are explicitly offline — no login needed
      saveAdminJwtSafe(jwt);
    }
    if (!jwt) {
      setErr("Admin session expired — sign in again from /admin.");
      return;
    }
    try {
      const s = isMockMode() ? mockApi.adminSnapshot(code) : await api.adminSnapshot(code, jwt);
      setSnap(s);
      if (s.teamA && s.teamB) {
        setRope((r) => ({
          a: s.teamA.score,
          b: s.teamB.score,
          offset: s.ropeOffset ?? r.offset,
          scorer: r.scorer,
        }));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't load the room.");
    }
  }, [code]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 2000);
    const onEvent = (e: AdminEvent) => {
      if (e.type === "ROPE_UPDATE") {
        setRope({ a: e.teamAScore, b: e.teamBScore, offset: e.ropeOffset, scorer: e.lastScorerName });
      } else if (e.type === "ANSWER_PROGRESS") {
        setProgress({ answered: e.answered, total: e.total });
      } else if (e.type === "PLAYER_JOINED" || e.type === "LEADERBOARD_UPDATE" || e.type === "GAME_OVER") {
        void refresh();
      }
    };
    let unsub: () => void;
    if (isMockMode()) {
      unsub = mockSubscribe("admin", code, 0, (_seq, e) => onEvent(e as AdminEvent));
    } else {
      const jwt = loadAdminJwt() ?? "";
      unsub = subscribe({
        channel: "admin",
        gameId: code,
        fromSeq: 0,
        jwt,
        onEvent: ({ event }) => onEvent(event as AdminEvent),
        onGap: () => void refresh(),
      });
    }
    return () => {
      clearInterval(t);
      unsub();
    };
  }, [code, refresh]);

  async function act(label: string, fn: () => Promise<unknown>): Promise<void> {
    const jwt = loadAdminJwt();
    if (!jwt) {
      setErr("Admin session expired — sign in again from /admin.");
      return;
    }
    setBusy(label);
    setErr("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : `${label} failed.`);
    } finally {
      setBusy("");
    }
  }

  const jwt = loadAdminJwt() ?? "";
  const unbalanced =
    snap && snap.gameType === "TUG_OF_WAR" && Math.abs(snap.teamA.count - snap.teamB.count) >= 2;

  return (
    <main className="wrap-admin">
      <h1>Room {code}</h1>
      {snap && (
        <p>
          {snap.gameType === "TUG_OF_WAR" ? "Tug of War" : "Live Quiz"} · {snap.status} · {snap.playerCount} players
        </p>
      )}
      <div className="card">
        <h2>Lobby</h2>
        <QRCodeSVG value={joinUrl} size={180} />
        <p>{joinUrl}</p>
        {unbalanced && <p role="alert">Teams look unbalanced — ask players to even out before Start.</p>}
      </div>

      {snap?.gameType === "TUG_OF_WAR" && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Rope</h2>
          <TugArena
            offset={rope.offset}
            scoreA={rope.a}
            scoreB={rope.b}
            winner={snap.status === "FINISHED" ? (rope.b >= rope.a ? "B" : "A") : null}
            lastScorer={rope.scorer}
          />
        </div>
      )}

      {snap?.gameType === "LIVE_QUIZ" && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Board</h2>
          <div className="kv">
            <span>
              Answered {progress.answered}/{progress.total || snap.playerCount}
            </span>
            <span>
              Q{(snap.currentQuestionIndex ?? -1) + 1}/{snap.questionCount}
            </span>
          </div>
          <ol>
            {snap.leaderboard.slice(0, 10).map((l) => (
              <li key={l.playerId}>
                {l.rank}. {l.name} — {l.score} pts ({Math.round(l.totalTimeMs / 100) / 10}s)
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="card" style={{ marginTop: 12 }}>
        <h2>Controls</h2>
        <div className="opt-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <button className="btn" disabled={!!busy} onClick={() => void act("start", () => (isMockMode() ? Promise.resolve(mockApi.start(code)) : api.start(code, jwt)))}>
            {busy === "start" ? "…" : "Start"}
          </button>
          <button className="btn btn-secondary" disabled={!!busy} onClick={() => void act("next", () => api.next(code, jwt))}>
            {busy === "next" ? "…" : "Next"}
          </button>
          <button
            className="btn btn-secondary"
            disabled={!!busy}
            onClick={() => void act("lock", () => api.lock(code, snap?.currentQuestionIndex ?? 0, jwt))}
          >
            {busy === "lock" ? "…" : "Reveal / lock"}
          </button>
          <button className="btn btn-secondary" disabled={!!busy} onClick={() => void act("finish", () => api.finish(code, jwt))}>
            {busy === "finish" ? "…" : "Finish"}
          </button>
        </div>
        {err && <p role="alert">{err}</p>}
      </div>
    </main>
  );
}
