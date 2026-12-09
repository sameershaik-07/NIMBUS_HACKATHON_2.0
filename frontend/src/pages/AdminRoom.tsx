import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import type { AdminEvent } from "../../../shared/types";
import { api, loadAdminJwt } from "../lib/api";
import { sfx } from "../lib/sounds";
import { haptics } from "../lib/haptics";
import { isMockMode, useAdminSnapshot } from "../lib/useAdminSnapshot";
import { useRealtime } from "../lib/useRealtime";
import { mockApi } from "../lib/mock";
import { fighterById } from "../game/characters";
import { TugArena } from "../components/arena/TugArena";
import { PageHeader } from "../components/site/PageHeader";
import { LobbyPanel } from "../components/admin/LobbyPanel";
import { QuizBoard } from "../components/admin/QuizBoard";
import { ControlsBar } from "../components/admin/ControlsBar";
import { DemoBar } from "../components/site/DemoBar";
import { DemoRecovery } from "../components/site/DemoRecovery";
import { GoldenDraw } from "../components/admin/GoldenDraw";
import { WinnerOverlay } from "../components/common/WinnerOverlay";

type Tab = "arena" | "lobby" | "board";

export function AdminRoom() {
  const { roomCode = "" } = useParams();
  const code = roomCode.toUpperCase();
  const { snap, err, refresh } = useAdminSnapshot(code);
  const [tab, setTab] = useState<Tab>("arena");
  const [busy, setBusy] = useState("");
  const [actErr, setActErr] = useState("");
  const [rope, setRope] = useState({ a: 0, b: 0, offset: 0, scorer: "" });
  const [progress, setProgress] = useState({ answered: 0, total: 0 });
  const [winnerText, setWinnerText] = useState("");
  const [showWinner, setShowWinner] = useState(true);
  const [golden, setGolden] = useState<string | null>(null);

  // Backfill rope/scores from the polled snapshot so a (re)mount or a missed
  // event never shows a stale 0 — live ROPE_UPDATE events still refine this.
  useEffect(() => {
    if (!snap) return;
    setRope((prev) => ({
      a: snap.teamA.score,
      b: snap.teamB.score,
      offset: snap.ropeOffset ?? 0,
      scorer: prev.scorer,
    }));
  }, [snap]);

  const onEvent = useCallback(
    (e: AdminEvent) => {
      if (e.type === "ROPE_UPDATE") {
        setRope({ a: e.teamAScore, b: e.teamBScore, offset: e.ropeOffset, scorer: e.lastScorerName });
        sfx.pull();
        haptics.teamScore();
      } else if (e.type === "ANSWER_PROGRESS") {
        setProgress({ answered: e.answered, total: e.total });
      } else if (e.type === "GAME_OVER") {
        setWinnerText(e.winnerText);
        setShowWinner(true);
        sfx.win();
        haptics.win();
      }
      void refresh();
    },
    [refresh],
  );

  useRealtime({
    channel: "admin",
    gameId: code,
    ...(isMockMode() ? {} : { jwt: loadAdminJwt() ?? undefined }),
    onEvent: (e) => onEvent(e as AdminEvent),
    onSnapshot: () => void refresh(),
  });

  async function act(label: "start" | "next" | "lock" | "finish"): Promise<void> {
    setBusy(label);
    setActErr("");
    sfx.tap();
    try {
      if (isMockMode()) {
        if (label === "start") mockApi.start(code);
        else if (label === "lock") mockApi.lock(code);
        else if (label === "next") mockApi.next(code);
        else mockApi.finish(code);
      } else {
        const jwt = loadAdminJwt() ?? "";
        if (label === "start") await api.start(code, jwt);
        else if (label === "lock") await api.lock(code, snap?.currentQuestionIndex ?? 0, jwt);
        else if (label === "next") await api.next(code, jwt);
        else await api.finish(code, jwt);
      }
      await refresh();
    } catch (e) {
      setActErr(e instanceof Error ? e.message : `${label} failed.`);
    } finally {
      setBusy("");
    }
  }

  const joinUrl = `${window.location.origin}/join/${code}`;
  const unbalanced =
    !!snap && snap.gameType === "TUG_OF_WAR" && Math.abs(snap.teamA.count - snap.teamB.count) >= 2;
  const finished = snap?.status === "FINISHED" || winnerText !== "";
  const goldenName = golden ? fighterName(golden) : null;

  return (
    <main className="wrap-admin">
      <PageHeader code={code} mode="Host" />
      <p className="section-kicker">Live console</p>
      <h1>Room {code}</h1>
      <DemoBar context="Can't reach the live backend for live updates" />
      {snap && (
        <p>
          {snap.gameType === "TUG_OF_WAR" ? "Tug of War" : "Live Quiz"} · {snap.status} · {snap.playerCount} players
        </p>
      )}

      <div className="tabbar" role="tablist" aria-label="Arena views">
        {(["arena", "lobby", "board"] as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            type="button"
            className={`tab ${tab === t ? "tab-on" : ""}`}
            onClick={() => setTab(t)}
          >
            {t === "arena" ? "Arena" : t === "lobby" ? "Lobby" : "Board"}
          </button>
        ))}
      </div>

      {tab === "arena" && snap?.gameType === "TUG_OF_WAR" && (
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

      {tab === "arena" && snap?.gameType === "LIVE_QUIZ" && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Arena</h2>
          <p>Quiz runs on the players&apos; phones — watch the Board tab for the live standings.</p>
        </div>
      )}

      {tab === "lobby" && (
        <div style={{ marginTop: 12 }}>
          <LobbyPanel
            code={code}
            joinUrl={joinUrl}
            playerCount={snap?.playerCount ?? 0}
            teamA={snap?.teamA.count ?? 0}
            teamB={snap?.teamB.count ?? 0}
            unbalanced={!!unbalanced}
            status={snap?.status ?? "…"}
          />
        </div>
      )}

      {tab === "board" && snap && (
        snap.gameType === "LIVE_QUIZ" ? (
          <QuizBoard snap={snap} answered={progress.answered} total={progress.total} />
        ) : (
          <div className="card" style={{ marginTop: 12 }}>
            <h2>Board</h2>
            <div className="kv">
              <span>
                <span className="team-a-tag">Heroes {rope.a}</span>
              </span>
              <span>
                <span className="team-b-tag">Doom {rope.b}</span>
              </span>
            </div>
          </div>
        )
      )}

      <div style={{ marginTop: 12 }}>
        <ControlsBar
          busy={busy}
          onStart={() => void act("start")}
          onNext={() => void act("next")}
          onLock={() => void act("lock")}
          onFinish={() => void act("finish")}
        />
      </div>

      {finished && (
        <GoldenDraw
          onDraw={(id) => {
            setGolden(id);
            sfx.win();
          }}
        />
      )}

      {(err || actErr) && <p role="alert">{err || actErr}</p>}
      {(err || actErr) && <DemoRecovery message={err || actErr} />}
      {finished && winnerText && showWinner && (
        <WinnerOverlay text={winnerText} golden={goldenName} onClose={() => setShowWinner(false)} />
      )}
    </main>
  );
}

function fighterName(id: string | null): string | null {
  if (!id) return null;
  const f = fighterById(id);
  return `${f.name}, ${f.title}`;
}
