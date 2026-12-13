import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check, Copy, Crown, ExternalLink, Users } from "lucide-react";
import type { AdminEvent } from "../../../shared/types";
import { PageHeader } from "../components/site/PageHeader";
import { Character, OWNER_QUIZ_WIN_SRC, TEAMS, TeamAvatar, ownerLossSrc } from "../components/art/Characters";
import { LobbyPanel } from "../components/admin/LobbyPanel";
import { QuizBoard } from "../components/admin/QuizBoard";
import { ControlsBar } from "../components/admin/ControlsBar";
import { TugArena } from "../components/admin/TugArena";
import { GoldenDraw } from "../components/admin/GoldenDraw";
import { api, loadAdminJwt } from "../lib/api";
import { listRecentRooms } from "../lib/rooms";
import { getValidAdminJwt } from "../lib/auth";
import { sfx } from "../lib/sounds";
import { haptics } from "../lib/haptics";
import { useAdminSnapshot } from "../lib/useAdminSnapshot";
import { useRealtime } from "../lib/useRealtime";
import { useNow } from "../lib/useNow";

export function AdminRoom() {
  const { roomCode = "" } = useParams();
  const code = roomCode.toUpperCase();
  const nav = useNavigate();
  const [jwt, setJwt] = useState(() => loadAdminJwt() ?? "");
  const { snap, err, refresh } = useAdminSnapshot(code);
  const [busy, setBusy] = useState("");
  const [actErr, setActErr] = useState("");
  const [rope, setRope] = useState({ a: 0, b: 0, offset: 0, scorer: "", scorerTeam: undefined as "A" | "B" | undefined });
  const [winnerEvent, setWinnerEvent] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const token = await getValidAdminJwt();
      if (!active) return;
      if (!token) nav("/admin", { replace: true });
      else setJwt(token);
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [nav]);

  useEffect(() => {
    const onSessionChange = (event: Event) => {
      const token = (event as CustomEvent<string | null>).detail;
      if (!token) nav("/admin", { replace: true });
      else setJwt(token);
    };
    window.addEventListener("nimbus:admin-session", onSessionChange);
    return () => window.removeEventListener("nimbus:admin-session", onSessionChange);
  }, [nav]);

  useEffect(() => {
    if (!snap) return;
    setRope((current) => ({
      a: snap.teamA.score,
      b: snap.teamB.score,
      offset: snap.ropeOffset ?? 0,
      scorer: current.scorer,
      scorerTeam: current.scorerTeam,
    }));
  }, [snap]);

  const onEvent = useCallback(
    (event: AdminEvent) => {
      if (event.type === "ROPE_UPDATE") {
        setRope({
          a: event.teamAScore,
          b: event.teamBScore,
          offset: event.ropeOffset,
          scorer: event.lastScorerName,
          scorerTeam: event.lastScorerTeam,
        });
        sfx.pull();
        haptics.teamScore();
      } else if (event.type === "GAME_OVER") {
        setWinnerEvent(event.winnerText);
        setRope((current) => ({
          ...current,
          ...(typeof event.teamAScore === "number" ? { a: event.teamAScore } : {}),
          ...(typeof event.teamBScore === "number" ? { b: event.teamBScore } : {}),
        }));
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
    jwt,
    ...(snap ? { snapshotSeq: snap.seq } : {}),
    onEvent: (event) => onEvent(event as AdminEvent),
    onSnapshot: () => void refresh(),
  });

  const now = useNow(snap?.status === "ACTIVE", 250);
  const remaining = snap?.questionDeadlineAt ? Math.max(0, snap.questionDeadlineAt - now) : null;
  const remainSec = remaining === null ? null : Math.ceil(remaining / 1000);

  async function act(label: "start" | "next" | "lock" | "finish"): Promise<void> {
    setBusy(label);
    setActErr("");
    sfx.tap();
    try {
      if (!jwt) throw new Error("Sign in again to control this room.");
      if (label === "start") await api.start(code, jwt);
      else if (label === "lock") await api.lock(code, snap?.currentQuestionIndex ?? 0, jwt);
      else if (label === "next") await api.next(code, jwt);
      else await api.finish(code, jwt);
      await refresh();
    } catch (error) {
      setActErr(error instanceof Error ? error.message : `${label} failed.`);
    } finally {
      setBusy("");
    }
  }

  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  async function copyLink(joinUrl: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      /* the URL is shown below */
    }
  }

  if (!snap) {
    return (
      <main className="wrap-admin admin-arena-page">
        <PageHeader code={code} mode="Host" right={<Link className="nav-login" to="/admin">Console</Link>} />
        <section className="admin-arena-loading">
          <span className="loading-pulse" aria-hidden="true" />
          <h1>Opening room {code}…</h1>
          {err ? (
            <>
              <p>{err}</p>
              <Link className="btn" to="/admin">Back to host sign in</Link>
            </>
          ) : (
            <p>Fetching the host snapshot.</p>
          )}
        </section>
      </main>
    );
  }

  // Prefer the server-issued join link (built on FRONTEND_BASE_URL, always a
  // phone-reachable https URL). window.location.origin is only the fallback —
  // when the host runs `npm run dev`, the origin is a localhost URL that no
  // player phone can open, which used to surface as "room isn't answering".
  const storedJoinUrl = listRecentRooms().find((room) => room.code === code)?.joinUrl;
  const joinUrl =
    storedJoinUrl && /^https?:\/\//.test(storedJoinUrl)
      ? storedJoinUrl
      : `${window.location.origin}/join/${code}`;
  const quiz = snap.gameType === "LIVE_QUIZ";
  const finished = snap.status === "FINISHED";
  const unbalanced = snap.gameType === "TUG_OF_WAR" && Math.abs(snap.teamA.count - snap.teamB.count) >= 2;
  const canStart = snap.playerCount > 0 && (!snap.gameType || snap.gameType === "LIVE_QUIZ" || (snap.teamA.count > 0 && snap.teamB.count > 0));
  const tugWinner: "A" | "B" | null = finished && snap.gameType === "TUG_OF_WAR"
    ? rope.a !== rope.b
      ? rope.a > rope.b
        ? "A"
        : "B"
      : snap.teamA.totalTimeMs <= snap.teamB.totalTimeMs
        ? "A"
        : "B"
    : null;
  const winnerText =
    winnerEvent ??
    (finished
      ? snap.gameType === "TUG_OF_WAR"
        ? `Team ${tugWinner} takes the rope`
        : snap.leaderboard[0]
          ? `${snap.leaderboard[0].name} takes the crown`
          : "Game over"
      : "");
  const players = snap.leaderboard.map((entry) => entry.name);
  const activeProgress = snap.answeredThisQuestion ?? 0;
  const playerWord = snap.playerCount === 1 ? "player" : "players";

  return (
    <main className="wrap-admin admin-arena-page">
      <PageHeader
        code={code}
        mode={quiz ? "Live Quiz" : "Tug of War"}
        right={<Link className="nav-login" to="/admin">Console</Link>}
      />

      <header className="arena-head">
        <div className="arena-title">
          <p className="eyebrow">Host projector</p>
          <h1>
            Room <span>{code}</span>
          </h1>
          <div className="arena-meta">
            <span className={`status-pill status-${snap.status.toLowerCase()}`}>
              {snap.status === "LOBBY"
                ? "Lobby"
                : snap.status === "ACTIVE"
                  ? "Live"
                  : snap.status === "QUESTION_RESULTS"
                    ? "Answers in"
                    : "Finished"}
            </span>
            <span>
              <Users size={14} aria-hidden="true" /> {snap.playerCount} {playerWord}
            </span>
            <span>
              {snap.questionCount} question{snap.questionCount === 1 ? "" : "s"}
            </span>
            {quiz && snap.timeLimitSec && <span>{snap.timeLimitSec}s per question</span>}
          </div>
        </div>
        <div className="arena-head-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyLink(joinUrl)}>
            {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {copied ? "Copied" : "Copy join link"}
          </button>
          <a className="btn btn-sm" href={joinUrl} target="_blank" rel="noreferrer">
            Open player view <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>
      </header>

      {(err || actErr) && (
        <div className="notice notice-error" role="alert">
          <span>{err || actErr}</span>
        </div>
      )}

      <div className="arena-layout">
        <div className="arena-main">
          {snap.status === "LOBBY" && (
            <>
              <LobbyPanel
                code={code}
                gameType={snap.gameType}
                joinUrl={joinUrl}
                playerCount={snap.playerCount}
                teamA={snap.teamA.count}
                teamB={snap.teamB.count}
                unbalanced={unbalanced}
                status={snap.status}
                players={players}
              />
            </>
          )}

          {snap.gameType === "TUG_OF_WAR" && snap.status !== "LOBBY" && (
            <section className="arena-tug-panel">
              <TugArena
                offset={rope.offset}
                scoreA={rope.a}
                scoreB={rope.b}
                winner={tugWinner}
                teamACount={snap.teamA.count}
                teamBCount={snap.teamB.count}
                phase={finished ? "final" : "live"}
                lastScorer={rope.scorer}
                {...(rope.scorerTeam ? { lastScorerTeam: rope.scorerTeam } : {})}
              />
              <div className="tug-admin-stats">
                <article className="team-score team-score-a">
                  <TeamAvatar team="A" size={42} />
                  <div>
                    <span>Team A · {TEAMS.A.name}</span>
                    <strong>{rope.a}</strong>
                  </div>
                  <small>{snap.teamA.count} {snap.teamA.count === 1 ? "player" : "players"}</small>
                </article>
                <div className="tug-vs">vs</div>
                <article className="team-score team-score-b">
                  <TeamAvatar team="B" size={42} />
                  <div>
                    <span>Team B · {TEAMS.B.name}</span>
                    <strong>{rope.b}</strong>
                  </div>
                  <small>{snap.teamB.count} {snap.teamB.count === 1 ? "player" : "players"}</small>
                </article>
              </div>
              <div className="arena-progress-row">
                {finished ? (
                  <span>Final result is on the board</span>
                ) : (
                  <>
                    <span>
                      Finished <b>{snap.playersFinished ?? 0}</b> of <b>{snap.playerCount}</b> {playerWord}
                    </span>
                    <span>
                      {rope.scorer ? `${rope.scorer} pulled last` : "Answers locked when every pull is in"}
                    </span>
                  </>
                )}
              </div>
            </section>
          )}

          {quiz && snap.status !== "LOBBY" && (
            <section className="arena-quiz-panel">
              <div className="arena-quiz-head">
                <div>
                  <p className="eyebrow">
                    {snap.status === "QUESTION_RESULTS"
                      ? "Answers locked"
                      : snap.status === "FINISHED"
                        ? "Final board"
                        : "Question live"}
                  </p>
                  <h2>
                    {snap.currentQuestion
                      ? snap.currentQuestion.text
                      : snap.status === "FINISHED"
                        ? winnerText
                        : "Waiting for the next question."}
                  </h2>
                </div>
                {snap.status === "ACTIVE" && remainSec !== null && (
                  <div className={`arena-clock ${remainSec <= 5 ? "is-urgent" : ""}`} role="timer">
                    <strong>{remainSec}</strong>
                    <span>seconds</span>
                  </div>
                )}
              </div>

              {snap.currentQuestion && snap.status !== "FINISHED" && (
                <div className="arena-answer-key">
                  {(["A", "B", "C", "D"] as const).map((option) => (
                    <span
                      key={option}
                      className={`arena-key-option ${snap.currentQuestion?.correctOption === option ? "is-correct" : ""}`}
                    >
                      <b>{option}</b>
                      {snap.currentQuestion?.options[option]}
                    </span>
                  ))}
                  <small>Answer key visible on the host screen only.</small>
                </div>
              )}

              {snap.status === "ACTIVE" && (
                <div className="arena-answered-bar">
                  <span>
                    Answered <b>{activeProgress}</b> / {snap.playerCount}
                  </span>
                  <span className="arena-answered-track" aria-hidden="true">
                    <i style={{ width: `${snap.playerCount ? (activeProgress / snap.playerCount) * 100 : 0}%` }} />
                  </span>
                </div>
              )}

              {snap.status === "QUESTION_RESULTS" && (
                <p className="arena-results-note">
                  The correct answer is highlighted. Advance with “Next question” when the room is ready.
                </p>
              )}
            </section>
          )}

          {finished && (
            <section className={`arena-winner ${tugWinner ? `winner-${tugWinner.toLowerCase()}` : ""}`}>
              <div className="arena-winner-art" aria-hidden="true">
                {tugWinner ? (
                  <>
                    <Character team={tugWinner} pose="win" className="winner-mascot" />
                    <img
                      src={ownerLossSrc(tugWinner === "A" ? "B" : "A")}
                      alt=""
                      aria-hidden="true"
                      loading="eager"
                      decoding="async"
                      draggable={false}
                      className="winner-mascot is-losers owner-loss"
                    />
                  </>
                ) : (
                  <>
                    <img
                      src={OWNER_QUIZ_WIN_SRC}
                      alt=""
                      aria-hidden="true"
                      loading="eager"
                      decoding="async"
                      draggable={false}
                      className="winner-mascot"
                    />
                    <img
                      src={ownerLossSrc("B")}
                      alt=""
                      aria-hidden="true"
                      loading="eager"
                      decoding="async"
                      draggable={false}
                      className="winner-mascot is-losers owner-loss"
                    />
                  </>
                )}
              </div>
              <div className="arena-winner-copy">
                <span className="winner-crown">
                  <Crown size={18} aria-hidden="true" /> Final result
                </span>
                <h2>{winnerText}</h2>
                <p>
                  {quiz
                    ? snap.leaderboard[0]
                      ? `${snap.leaderboard[0].name} finished on ${snap.leaderboard[0].score} points. The full board is on the rail.`
                      : "No answers were recorded."
                    : `Team A ${rope.a} · Team B ${rope.b}. Ties are broken by team answer time.`}
                </p>
              </div>
            </section>
          )}

          {finished && (
            <GoldenDraw
              onDraw={() => {
                sfx.win();
              }}
            />
          )}

          <ControlsBar
            gameType={snap.gameType}
            status={snap.status}
            busy={busy}
            canStart={canStart}
            onStart={() => void act("start")}
            onNext={() => void act("next")}
            onLock={() => void act("lock")}
            onFinish={() => void act("finish")}
          />
        </div>

        <aside className="arena-rail">
          <section className="arena-rail-card">
            <div className="arena-rail-head">
              <h2>Board</h2>
              <span>{snap.playerCount} {playerWord}</span>
            </div>
            {quiz ? (
              <QuizBoard snap={snap} answered={activeProgress} total={snap.playerCount} />
            ) : (
              <ol className="arena-tug-board">
                {snap.leaderboard.slice(0, 10).map((entry) => (
                  <li key={entry.playerId}>
                    <span>{entry.rank}</span>
                    <b>{entry.name}</b>
                    <em>{entry.score} pts</em>
                  </li>
                ))}
                {snap.leaderboard.length === 0 && <li className="arena-board-empty">No players yet.</li>}
              </ol>
            )}
          </section>

          <section className="arena-rail-card arena-rail-status">
            <h2>Room status</h2>
            <dl>
              <div>
                <dt>Mode</dt>
                <dd>{quiz ? "Live Quiz" : "Tug of War"}</dd>
              </div>
              <div>
                <dt>Players</dt>
                <dd>{snap.playerCount}</dd>
              </div>
              {!quiz && (
                <div>
                  <dt>Teams</dt>
                  <dd>
                    <span className="mini-team-tag is-a">A {snap.teamA.count}</span>
                    <span className="mini-team-tag is-b">B {snap.teamB.count}</span>
                  </dd>
                </div>
              )}
              <div>
                <dt>Question</dt>
                <dd>
                  {snap.currentQuestionIndex >= 0 ? snap.currentQuestionIndex + 1 : 0}/{snap.questionCount}
                </dd>
              </div>
              {quiz && snap.status === "ACTIVE" && remainSec !== null && (
                <div>
                  <dt>Clock</dt>
                  <dd className={remainSec <= 5 ? "is-urgent" : ""}>{remainSec}s</dd>
                </div>
              )}
              <div>
                <dt>Updates</dt>
                <dd className="arena-fallback-note">Live socket + 2s snapshot fallback</dd>
              </div>
            </dl>
          </section>

          {snap.status === "LOBBY" && unbalanced && (
            <p className="notice notice-gold">
              Teams are uneven. Start still works, but a 5–1 pull is not a classic.
            </p>
          )}
        </aside>
      </div>

      <p className="arena-footer-note">
        Players never see this rope or the full board. They only get their own score, the question, and the result after lock.
      </p>
    </main>
  );
}
