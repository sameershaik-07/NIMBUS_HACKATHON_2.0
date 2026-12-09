import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { OptionKey, PlayerSnapshot, PlayEvent } from "../../../shared/types";
import { api, loadToken } from "../lib/api";
import { haptics } from "../lib/haptics";
import { sfx } from "../lib/sounds";
import { isMockMode } from "../lib/useAdminSnapshot";
import { mockApi } from "../lib/mock";
import { awardPull } from "../components/collection/ShelfDrawer";
import { ShelfDrawer } from "../components/collection/ShelfDrawer";
import { PageHeader } from "../components/site/PageHeader";
import { DemoBar } from "../components/site/DemoBar";
import { DemoRecovery } from "../components/site/DemoRecovery";
import { useNow } from "../lib/useNow";
import { useRealtime } from "../lib/useRealtime";
import { CountdownRing } from "../components/player/CountdownRing";
import { QuestionCard } from "../components/player/QuestionCard";
import { ScoreBug } from "../components/player/ScoreBug";

export function Play() {
  const { roomCode = "" } = useParams();
  const nav = useNavigate();
  const code = roomCode.toUpperCase();
  const [snap, setSnap] = useState<PlayerSnapshot | null>(null);
  const [err, setErr] = useState("");
  const [verdicts, setVerdicts] = useState<Record<string, { correct?: boolean; points?: number; yourTotal?: number }>>({});
  const [picked, setPicked] = useState<Record<string, OptionKey>>({});
  const [reveal, setReveal] = useState<Record<string, OptionKey>>({});
  const [winner, setWinner] = useState("");
  const [lastTick, setLastTick] = useState(-1);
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

  const onEvent = useCallback(
    (event: PlayEvent) => {
      if (event.type === "GAME_STARTED" || event.type === "QUESTION_PUSHED") {
        sfx.lock();
        void refresh();
      } else if (event.type === "QUESTION_LOCKED") {
        setReveal((r) => ({ ...r, [event.qId]: event.correctOption }));
        sfx.lock();
        void refresh();
      } else if (event.type === "GAME_OVER") {
        setWinner(event.winnerText);
        sfx.win();
        haptics.win();
        try {
          awardPull();
        } catch {
          /* collection is best-effort */
        }
        void refresh();
      }
    },
    [refresh],
  );

  const live = useRealtime({
    channel: "play",
    gameId: code,
    onEvent: (e) => onEvent(e as PlayEvent),
    onSnapshot: () => void refresh(),
  });

  useEffect(() => {
    const token = loadToken(code);
    if (!token) {
      nav(`/join/${code}`);
      return;
    }
    tokenRef.current = token;
    void refresh();
  }, [code, nav, refresh]);

  const now = useNow(snap?.gameType === "LIVE_QUIZ" && snap.status === "ACTIVE");
  const remaining = snap?.activeQuestion ? Math.max(0, snap.activeQuestion.deadlineMs - now) : 0;
  const remainSec = Math.ceil(remaining / 1000);
  useEffect(() => {
    if (remainSec <= 5 && remainSec > 0 && remainSec !== lastTick) {
      setLastTick(remainSec);
      sfx.countTick();
    }
  }, [remainSec, lastTick]);

  async function answer(qId: string, option: OptionKey): Promise<void> {
    const token = tokenRef.current;
    if (!token || picked[qId]) return;
    setPicked((p) => ({ ...p, [qId]: option }));
    sfx.tap();
    haptics.tap();
    try {
      const res = isMockMode()
        ? mockApi.submit(code, token, qId, option)
        : await api.submit(code, token, qId, option);
      if (res.accepted) {
        setVerdicts((v) => ({ ...v, [qId]: { correct: res.correct, points: res.points, yourTotal: res.yourTotal } }));
        if (res.correct) {
          sfx.correct();
          haptics.correct();
        } else {
          sfx.wrong();
          haptics.wrong();
        }
      }
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Submit failed.");
    }
  }

  if (err && !snap) {
    return (
      <main className="wrap-player">
        <PageHeader code={code} mode="Play" />
        <h2>{code}</h2>
        <p role="alert">{err}</p>
        <DemoRecovery message={err} />
      </main>
    );
  }
  if (!snap) {
    return (
      <main className="wrap-player">
        <PageHeader code={code} mode="Play" />
        <h2>{code}</h2>
        <p>Loading…</p>
      </main>
    );
  }

  return (
    <main className="wrap-player">
      <PageHeader code={code} mode={snap.gameType === "TUG_OF_WAR" ? "Tug of War" : "Live Quiz"} />
      <DemoBar context="Can't reach the live backend for live updates" />
      <ScoreBug
        code={code}
        team={snap.team}
        score={snap.score}
        answered={snap.answeredCount}
        total={snap.questionCount}
        live={live}
      />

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
          <h2>Pull for your side</h2>
          <div className="card">
            <div className="kv">
              <span>
                Your side{" "}
                {snap.team !== "SOLO" && (
                  <span className={snap.team === "A" ? "team-a-tag" : "team-b-tag"}>
                    {snap.team === "A" ? "Heroes" : "Doom"}
                  </span>
                )}
              </span>
              <span>
                <strong>{snap.score}</strong> pts · {snap.answeredCount}/{snap.questionCount} answered
              </span>
            </div>
            <p className="muted">Every correct answer scores for your team. Watch the projector for the live rope.</p>
          </div>
          <p>Answer every question — each one is worth points for your side.</p>
          {(snap.bank ?? []).map((q, i) => {
            const key = snap.order[i] ?? q.qId;
            const shown = (snap.bank ?? []).find((x) => x.qId === key) ?? q;
            return (
              <QuestionCard
                key={q.qId}
                index={i}
                qId={shown.qId}
                text={shown.text}
                options={shown.options}
                picked={picked[shown.qId]}
                verdict={verdicts[shown.qId]}
                reveal={reveal[shown.qId]}
                onAnswer={(o) => void answer(shown.qId, o)}
              />
            );
          })}
        </section>
      )}

      {snap.gameType === "LIVE_QUIZ" && snap.status === "ACTIVE" && snap.activeQuestion && !winner && (
        <section className="card" style={{ marginTop: 12 }}>
          <h2>{snap.activeQuestion.text}</h2>
          <CountdownRing remainingMs={remaining} totalMs={snap.activeQuestion.timeLimitSec * 1000} />
          <QuestionCard
            index={snap.activeQuestion.index}
            qId={snap.activeQuestion.qId}
            text=""
            options={snap.activeQuestion.options}
            picked={picked[snap.activeQuestion.qId]}
            verdict={verdicts[snap.activeQuestion.qId]}
            reveal={reveal[snap.activeQuestion.qId]}
            onAnswer={(o) => void answer(snap.activeQuestion!.qId, o)}
          />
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
      {err && <DemoRecovery message={err} />}
      <div style={{ marginTop: 12 }}>
        <ShelfDrawer />
      </div>
    </main>
  );
}
