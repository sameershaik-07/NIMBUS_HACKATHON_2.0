import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { OptionKey, PlayerSnapshot, PlayEvent } from "../../../shared/types";
import { api, loadToken } from "../lib/api";
import { subscribe } from "../lib/events";
import { isMockMode, mockApi, mockSubscribe } from "../lib/mock";

type Verdict = { correct?: boolean; points?: number; yourTotal?: number };

export function Play() {
  const { roomCode = "" } = useParams();
  const nav = useNavigate();
  const code = roomCode.toUpperCase();
  const [snap, setSnap] = useState<PlayerSnapshot | null>(null);
  const [err, setErr] = useState("");
  const [live, setLive] = useState(false);
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const [picked, setPicked] = useState<Record<string, OptionKey>>({});
  const [reveal, setReveal] = useState<Record<string, OptionKey>>({});
  const [winner, setWinner] = useState("");
  const [now, setNow] = useState(Date.now());
  const tokenRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return;
    try {
      const s = isMockMode() ? mockApi.state(code, token) : await api.state(code, token);
      setSnap(s);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't load game state.");
    }
  }, [code]);

  useEffect(() => {
    const token = loadToken(code);
    if (!token) {
      nav(`/join/${code}`);
      return;
    }
    tokenRef.current = token;
    void refresh();

    const onEvent = (seq: number, event: PlayEvent) => {
      void seq;
      if (event.type === "GAME_STARTED" || event.type === "QUESTION_PUSHED") {
        void refresh();
      } else if (event.type === "QUESTION_LOCKED") {
        setReveal((r) => ({ ...r, [event.qId]: event.correctOption }));
        void refresh();
      } else if (event.type === "GAME_OVER") {
        setWinner(event.winnerText);
        void refresh();
      }
    };

    let unsub: () => void;
    if (isMockMode()) {
      unsub = mockSubscribe("play", code, 0, (seq, e) => onEvent(seq, e as PlayEvent));
      setLive(true);
    } else {
      unsub = subscribe({
        channel: "play",
        gameId: code,
        fromSeq: 0,
        onEvent: ({ seq, event }) => onEvent(seq, event as PlayEvent),
        onGap: () => void refresh(),
        onStatus: (s) => setLive(s === "live"),
      });
    }
    // Snapshot-then-delta: refresh again after subscribing so no event is missed.
    void refresh();
    return unsub;
  }, [code, nav, refresh]);

  // Countdown ticker (quiz). Display only; the server deadline is authoritative.
  useEffect(() => {
    if (snap?.gameType !== "LIVE_QUIZ" || snap.status !== "ACTIVE") return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [snap?.gameType, snap?.status]);

  async function answer(qId: string, option: OptionKey): Promise<void> {
    const token = tokenRef.current;
    if (!token || picked[qId]) return; // double-tap safe: one tap per question
    setPicked((p) => ({ ...p, [qId]: option }));
    try {
      const res = isMockMode()
        ? mockApi.submit(code, token, qId, option)
        : await api.submit(code, token, qId, option);
      if (res.accepted) {
        setVerdicts((v) => ({ ...v, [qId]: { correct: res.correct, points: res.points, yourTotal: res.yourTotal } }));
      }
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Submit failed.");
    }
  }

  if (err && !snap) {
    return (
      <main className="wrap-player">
        <h2>{code}</h2>
        <p role="alert">{err}</p>
      </main>
    );
  }
  if (!snap) {
    return (
      <main className="wrap-player">
        <h2>{code}</h2>
        <p>Loading…</p>
      </main>
    );
  }

  const remaining = snap.activeQuestion ? Math.max(0, snap.activeQuestion.deadlineMs - now) : 0;

  return (
    <main className="wrap-player">
      <div className="kv">
        <span>
          {code} · {snap.team !== "SOLO" && <span className={snap.team === "A" ? "team-a-tag" : "team-b-tag"}>Team {snap.team}</span>}
        </span>
        <span>{live ? "live" : "connecting…"}</span>
      </div>
      <div className="kv">
        <span>Score {snap.score}</span>
        <span>
          {snap.answeredCount}/{snap.questionCount} answered
        </span>
      </div>

      {winner && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>{winner}</h2>
          <p>Final score: {snap.score}</p>
        </div>
      )}

      {snap.status === "LOBBY" && !winner && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Lobby</h2>
          <p>Waiting for the host to start. Keep this screen open.</p>
        </div>
      )}

      {snap.gameType === "TUG_OF_WAR" && snap.status !== "LOBBY" && !winner && (
        <section style={{ marginTop: 12 }}>
          <h2>Answer every question</h2>
          <p>Your team pulls the rope on the host screen with each correct answer.</p>
          {(snap.bank ?? []).map((q, i) => {
            const v = verdicts[q.qId];
            const key = snap.order[i] ?? q.qId;
            const shown = (snap.bank ?? []).find((x) => x.qId === key) ?? q;
            return (
              <div className="card" key={q.qId} style={{ marginTop: 10 }}>
                <p>
                  <strong>
                    Q{i + 1}. {shown.text}
                  </strong>
                </p>
                <div className="opt-grid">
                  {(Object.keys(shown.options) as OptionKey[]).map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={`opt ${picked[shown.qId] === o ? "opt-picked" : ""} ${
                        v && picked[shown.qId] === o ? (v.correct ? "opt-correct" : "opt-wrong") : ""
                      }`}
                      disabled={!!picked[shown.qId]}
                      onClick={() => void answer(shown.qId, o)}
                    >
                      {o}. {shown.options[o]}
                    </button>
                  ))}
                </div>
                {v && (
                  <p>
                    {v.correct ? `Correct +${v.points ?? 0}` : "Wrong — no pull"} · total {v.yourTotal ?? snap.score}
                  </p>
                )}
              </div>
            );
          })}
        </section>
      )}

      {snap.gameType === "LIVE_QUIZ" && snap.status === "ACTIVE" && snap.activeQuestion && !winner && (
        <section className="card" style={{ marginTop: 12 }}>
          <h2>
            {snap.activeQuestion.text}
          </h2>
          <p>{Math.ceil(remaining / 1000)}s left</p>
          <div className="opt-grid">
            {(Object.keys(snap.activeQuestion.options) as OptionKey[]).map((o) => {
              const qId = snap.activeQuestion!.qId;
              return (
                <button
                  key={o}
                  type="button"
                  className={`opt ${picked[qId] === o ? "opt-picked" : ""} ${
                    reveal[qId] ? (o === reveal[qId] ? "opt-correct" : picked[qId] === o ? "opt-wrong" : "") : ""
                  }`}
                  disabled={!!picked[qId]}
                  onClick={() => void answer(qId, o)}
                >
                  {o}. {snap.activeQuestion!.options[o]}
                </button>
              );
            })}
          </div>
          {snap.activeQuestion && verdicts[snap.activeQuestion.qId] && (
            <p>
              {verdicts[snap.activeQuestion.qId].correct
                ? `Correct +${verdicts[snap.activeQuestion.qId].points ?? 0}`
                : "Wrong — 0"}{" "}
              · total {verdicts[snap.activeQuestion.qId].yourTotal ?? snap.score}
            </p>
          )}
        </section>
      )}

      {snap.gameType === "LIVE_QUIZ" && snap.status === "QUESTION_RESULTS" && !winner && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Locked</h2>
          <p>Answers are in — the host reveals the board next.</p>
        </div>
      )}

      {snap.status === "FINISHED" && !winner && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Finished</h2>
          <p>
            Final score: {snap.score} in {Math.round(snap.totalTimeMs / 100) / 10}s of answering.
          </p>
        </div>
      )}
      {err && <p role="alert">{err}</p>}
    </main>
  );
}
