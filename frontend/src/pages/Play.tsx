import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Check, Clock3, Sparkles } from "lucide-react";
import type { OptionKey, PlayerSnapshot, PlayEvent } from "../../../shared/types";
import { ApiError, api, loadToken } from "../lib/api";
import { haptics } from "../lib/haptics";
import { sfx } from "../lib/sounds";
import { ShelfDrawer } from "../components/collection/ShelfDrawer";
import { PageHeader } from "../components/site/PageHeader";
import { useNow } from "../lib/useNow";
import { useRealtime } from "../lib/useRealtime";
import { CountdownRing } from "../components/player/CountdownRing";
import { FullscreenGuard, useQuizFullscreen } from "../components/player/FullscreenGuard";
import { QuestionCard } from "../components/player/QuestionCard";
import { ScoreBug } from "../components/player/ScoreBug";
import { Character, OWNER_QUIZ_WIN_SRC, TEAMS, isQuizWinner, ownerLossSrc, readStoredNickname } from "../components/art/Characters";
import { awardOnceForRoom, type Sticker } from "../game/collection";

interface Verdict {
  qId: string;
  correct: boolean;
  points: number;
  yourTotal: number;
}

interface QuizQuestion {
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
  index: number;
}

export function Play() {
  const { roomCode = "" } = useParams();
  const code = roomCode.toUpperCase();
  const nav = useNavigate();
  const [snap, setSnap] = useState<PlayerSnapshot | null>(null);
  const [err, setErr] = useState("");
  const [picked, setPicked] = useState<Record<string, OptionKey>>({});
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const [reveals, setReveals] = useState<Record<string, OptionKey>>({});
  const [winnerEvent, setWinnerEvent] = useState<{ text: string; team?: "A" | "B" } | null>(null);
  const [cursor, setCursor] = useState(0);
  const [cursorGame, setCursorGame] = useState("");
  const [lastQuestion, setLastQuestion] = useState<QuizQuestion | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [notice, setNotice] = useState("");
  const [sticker, setSticker] = useState<Sticker | null>(null);
  const [busy, setBusy] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const awardedRef = useRef(false);
  const quizExcludedRef = useRef(false);
  const lockRequested = useRef<Set<string>>(new Set());
  const lastTick = useRef(-1);
  // Latest snapshot for retry loops that must survive snap updates (reading
  // `snap` directly would re-trigger their effect and cancel the chain).
  const snapRef = useRef<PlayerSnapshot | null>(null);
  useEffect(() => {
    snapRef.current = snap;
  }, [snap]);
  // Snapshot polls overlap on slow links (mount refresh + realtime
  // onSnapshot + 2.5 s offline interval). Serialize them so concurrent
  // /state fetches can't exhaust the connection pool and all abort.
  const inflightRef = useRef(false);

  const refresh = useCallback(async () => {
    const token = tokenRef.current;
    if (!token || inflightRef.current) return;
    inflightRef.current = true;
    try {
      const next = await api.state(code, token);
      setSnap(next);
      setErr("");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setErr("This seat isn't valid on this phone. Rejoin from the phone that took the seat.");
      } else {
        setErr(error instanceof Error ? error.message : "Couldn't load the game state.");
      }
    } finally {
      inflightRef.current = false;
    }
  }, [code]);

  const onEvent = useCallback(
    (event: PlayEvent) => {
      if (event.type === "GAME_STARTED" || event.type === "QUESTION_PUSHED") {
        sfx.lock();
        void refresh();
      } else if (event.type === "QUESTION_LOCKED") {
        setReveals((current) => ({ ...current, [event.qId]: event.correctOption }));
        sfx.lock();
        void refresh();
      } else if (event.type === "GAME_OVER") {
        setWinnerEvent({ text: event.winnerText, ...(event.winningTeam ? { team: event.winningTeam } : {}) });
        if (!quizExcludedRef.current) {
          sfx.win();
          haptics.win();
        }
        void refresh();
      } else if (event.type === "ROPE_UPDATE") {
        // Scores ride the play channel for future use but never render on
        // phones — the live rope stays admin-only (nimbus-rules / FR-105).
        sfx.pull();
      }
    },
    [refresh],
  );

  const live = useRealtime({
    channel: "play",
    gameId: code,
    ...(snap ? { snapshotSeq: snap.seq } : {}),
    onEvent: (event) => onEvent(event as PlayEvent),
    onSnapshot: () => void refresh(),
  });
  const fullscreen = useQuizFullscreen({ snap, token: tokenRef.current, code });
  quizExcludedRef.current = Boolean(
    snap?.gameType === "LIVE_QUIZ" &&
      (snap.excludedFromResults || fullscreen.excluded),
  );

  useEffect(() => {
    const token = loadToken(code);
    if (!token) {
      nav(`/join/${code}`);
      return;
    }
    tokenRef.current = token;
    try {
      if (sessionStorage.getItem(`nimbus.resumed.${code}`)) {
        sessionStorage.removeItem(`nimbus.resumed.${code}`);
        setNotice("Seat restored — welcome back.");
      }
    } catch {
      /* the restored banner just won't show */
    }
    void refresh();
  }, [code, nav, refresh]);

  useEffect(() => {
    if (!snap) return;
    if (cursorGame !== snap.gameId) {
      setCursor(snap.answeredCount);
      setCursorGame(snap.gameId);
      return;
    }
    if (snap.gameType === "TUG_OF_WAR" && snap.answeredCount > cursor) {
      const currentQid = snap.order[cursor];
      const hasVerdict = currentQid ? verdicts[currentQid] : undefined;
      if (!hasVerdict) setCursor(Math.min(snap.answeredCount, snap.questionCount));
    }
  }, [snap, cursor, cursorGame, verdicts]);

  useEffect(() => {
    if (!snap || snap.gameType !== "LIVE_QUIZ" || snap.status !== "ACTIVE" || !snap.activeQuestion) return;
    setLastQuestion({
      qId: snap.activeQuestion.qId,
      text: snap.activeQuestion.text,
      options: snap.activeQuestion.options,
      index: snap.activeQuestion.index,
    });
  }, [snap]);

  const now = useNow(snap?.status === "ACTIVE", 250);
  const remaining = snap?.activeQuestion ? Math.max(0, snap.activeQuestion.deadlineMs - now) : 0;
  const remainSec = Math.ceil(remaining / 1000);

  useEffect(() => {
    if (snap?.gameType !== "LIVE_QUIZ" || snap.status !== "ACTIVE") {
      lastTick.current = -1;
      return;
    }
    if (remainSec <= 5 && remainSec > 0 && remainSec !== lastTick.current) {
      lastTick.current = remainSec;
      sfx.countTick();
    }
  }, [remainSec, snap?.gameType, snap?.status]);

  // The server scheduler locks at the deadline; this client fallback closes
  // the race when the scheduler is late. A phone clock running fast can hit
  // zero before the server deadline, so retry with backoff until the snapshot
  // shows the question locked. The loop reads snapRef (not snap) so snapshot
  // refreshes don't re-trigger this effect and cancel the chain.
  useEffect(() => {
    if (!snap || snap.gameType !== "LIVE_QUIZ" || snap.status !== "ACTIVE" || !snap.activeQuestion) return;
    if (remaining > 0) return;
    const { qId, index } = snap.activeQuestion;
    if (lockRequested.current.has(qId)) return;
    lockRequested.current.add(qId);
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, fn: () => void) => {
      const timer = setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(timer);
    };
    const poll = async (attempt: number): Promise<void> => {
      if (cancelled) return;
      try {
        await api.lockPublic(code, index);
      } catch {
        /* the server rejects pre-deadline calls; the next retry covers it */
      }
      await refresh();
      if (cancelled) return;
      const current = snapRef.current;
      const moved =
        !current || current.status !== "ACTIVE" || current.activeQuestion?.qId !== qId ||
        current.lastReveal?.qId === qId;
      if (!moved && attempt < 12) {
        later(Math.min(1500 * (attempt + 1), 5000), () => void poll(attempt + 1));
      }
    };
    void poll(0);
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
    // remaining + code only: snap updates flow through snapRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, code]);

  useEffect(() => {
    if (!snap || snap.status !== "FINISHED" || awardedRef.current) return;
    awardedRef.current = true;
    setSticker(awardOnceForRoom(code));
    if (!quizExcludedRef.current) {
      sfx.win();
      haptics.win();
    }
  }, [snap, code]);

  async function answer(qId: string, option: OptionKey): Promise<void> {
    const token = tokenRef.current;
    if (!token || picked[qId] || busy) return;
    setSubmitError("");
    setPicked((current) => ({ ...current, [qId]: option }));
    setBusy(true);
    sfx.tap();
    haptics.tap();
    try {
      const response = await api.submit(code, token, qId, option);
      if (!response.accepted) {
        setPicked((current) => {
          const next = { ...current };
          delete next[qId];
          return next;
        });
        setSubmitError("The question closed before that answer landed. Watch the projector for the next one.");
        return;
      }
      if (typeof response.correct === "boolean") {
        setVerdicts((current) => ({
          ...current,
          [qId]: {
            qId,
            correct: response.correct ?? false,
            points: response.points ?? 0,
            yourTotal: response.yourTotal ?? 0,
          },
        }));
        if (response.correct) {
          sfx.correct();
          haptics.correct();
        } else {
          sfx.wrong();
          haptics.wrong();
        }
      }
      await refresh();
    } catch (error) {
      setPicked((current) => {
        const next = { ...current };
        delete next[qId];
        return next;
      });
      if (error instanceof ApiError && error.status === 401) {
        setSubmitError("This seat isn't valid on this phone. Rejoin from the phone that took the seat.");
      } else {
        setSubmitError(error instanceof Error ? error.message : "Answer didn't send. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (err && !snap) {
    return (
      <main className="wrap-player flow-page">
        <PageHeader code={code} mode="Play" />
        <div className="state-card panel">
          <h1>The room isn&apos;t answering.</h1>
          <p>{err}</p>
          <p className="flow-footnote">
            Check this phone&apos;s connection, then try again — your seat is saved,
            or ask the host to reshare the join link.
          </p>
          <div className="row">
            <button className="btn" type="button" onClick={() => void refresh()}>
              Try again
            </button>
            <Link className="btn btn-secondary" to={`/join/${code}`}>
              Rejoin this room
            </Link>
            <Link className="btn btn-secondary" to="/">
              Home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!snap) {
    return (
      <main className="wrap-player flow-page">
        <PageHeader code={code} mode="Play" />
        <div className="state-card panel">
          <span className="loading-pulse" aria-hidden="true" />
          <h1>Taking your seat…</h1>
          <p>Fetching the room snapshot. This should only take a moment.</p>
        </div>
      </main>
    );
  }

  const finale = snap.finale ?? (winnerEvent ? { winnerText: winnerEvent.text, winningTeam: winnerEvent.team } : undefined);
  const winningTeam = finale?.winningTeam;
  const ownTeamWon = winningTeam && snap.team !== "SOLO" ? winningTeam === snap.team : null;
  const storedNickname = readStoredNickname(code);
  // Missing/empty winnerText (stale snapshot race, "Game over" empty board) can never
  // identify a loser — fall back to win art, same as a missing nickname.
  const showQuizWin =
    !finale?.winnerText || finale.winnerText === "Game over"
      ? true
      : storedNickname
        ? isQuizWinner(finale.winnerText, storedNickname)
        : true;

  const isQuiz = snap.gameType === "LIVE_QUIZ";
  const quizExcluded = isQuiz && (snap.excludedFromResults || fullscreen.excluded);
  const quizBlocked = isQuiz && fullscreen.needsFullscreen;
  const fullscreenPolicy = snap.unsupportedBrowserPolicy ?? "ALLOW";
  const order = snap.order.length ? snap.order : (snap.bank ?? []).map((q) => q.qId);
  const cursorQid = order[cursor];
  const cursorQuestion = (snap.bank ?? []).find((q) => q.qId === cursorQid);
  const cursorVerdict = cursorQid ? verdicts[cursorQid] : undefined;
  const cursorPicked = cursorQid ? picked[cursorQid] : undefined;
  const tugDone = snap.answeredCount >= snap.questionCount;

  const quizReveal =
    snap.lastReveal && lastQuestion && snap.lastReveal.qId === lastQuestion.qId
      ? snap.lastReveal.correctOption
      : snap.lastReveal
        ? (reveals[snap.lastReveal.qId] ?? snap.lastReveal.correctOption)
        : undefined;

  return (
    <main className="wrap-player flow-page play-page">
      <PageHeader
        code={code}
        mode={snap.gameType === "TUG_OF_WAR" ? "Tug of War" : "Live Quiz"}
        right={<Link className="nav-login" to="/">Home</Link>}
      />
      <ScoreBug
        code={code}
        team={snap.team}
        score={snap.score}
        answered={snap.answeredCount}
        total={snap.questionCount}
        status={live.status}
      />
      {notice && <p className="notice" role="status">{notice}</p>}

      {isQuiz && fullscreen.active && (
        <p
          className={`fullscreen-status ${quizExcluded ? "is-excluded" : ""}`}
          role="status"
        >
          {quizExcluded
            ? "Not listed in the results — all 3 fullscreen warnings used."
            : `Fullscreen warnings: ${fullscreen.warnings}/3`}
        </p>
      )}
      {isQuiz && !fullscreen.supported && (
        <p className="notice" role="status">
          {fullscreenPolicy === "BLOCK"
            ? "This room requires fullscreen, but this browser doesn't support it."
            : "Fullscreen enforcement isn't available in this browser. The host allowed it, so you remain eligible for results."}
        </p>
      )}

      {snap.status === "LOBBY" && !quizBlocked && (
        <section className="play-lobby">
          <div className="play-lobby-art">
            {snap.team === "SOLO" ? (
              <div className="play-lobby-duo">
                <Character team="A" pose="idle" className="play-lobby-mascot" eager />
                <Character team="B" pose="idle" className="play-lobby-mascot" eager />
              </div>
            ) : (
              <Character team={snap.team === "B" ? "B" : "A"} pose="idle" className="play-lobby-mascot" eager />
            )}
          </div>
          <div className="play-lobby-copy">
            <p className="eyebrow">You&apos;re in</p>
            <h1>Wait for the whistle.</h1>
            <p>
              Keep this screen open. The host starts the room from the projector; your first question
              lands here automatically.
            </p>
            {isQuiz && (
              <p>
                Stay in fullscreen until the results are shown — leaving fullscreen 3 times removes
                you from the results.
              </p>
            )}
            <div className="lobby-mini-stats">
              <span>
                <b>{snap.questionCount}</b> questions
              </span>
              <span>
                <b>{snap.team === "SOLO" ? "Solo" : `Team ${snap.team}`}</b>{" "}
                {snap.team === "SOLO" ? "seat" : TEAMS[snap.team].name}
              </span>
            </div>
            <p className="flow-footnote">Room {code} · refresh-safe seat saved on this phone.</p>
          </div>
        </section>
      )}

      {snap.status === "FINISHED" && quizExcluded && (
        <section className="finale-card is-excluded" aria-label="Final result">
          <div className="finale-copy">
            <p className="eyebrow">Final result</p>
            <h1>Not listed in the results.</h1>
            <p>
              You used all 3 fullscreen warnings, so your name and score are left out of the final
              standings. You finished with {snap.score} points across {snap.questionCount} questions.
            </p>
            <Link className="btn" to="/">
              Back to the home screen <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      {snap.status === "FINISHED" && !quizExcluded && (
        <section className="finale-card">
          <div className="finale-mascots" aria-hidden="true">
            {snap.gameType === "TUG_OF_WAR" && winningTeam ? (
              <>
                <Character
                  team={winningTeam}
                  pose="win"
                  className={`finale-mascot ${winningTeam === "A" ? "is-a" : "is-b"}`}
                />
                <img
                  src={ownerLossSrc(winningTeam === "A" ? "B" : "A")}
                  alt=""
                  aria-hidden="true"
                  loading="eager"
                  decoding="async"
                  draggable={false}
                  className="finale-mascot is-loser owner-loss"
                />
              </>
            ) : snap.gameType === "LIVE_QUIZ" ? (
              showQuizWin ? (
                <img
                  src={OWNER_QUIZ_WIN_SRC}
                  alt=""
                  aria-hidden="true"
                  loading="eager"
                  decoding="async"
                  draggable={false}
                  className="finale-mascot is-a"
                />
              ) : (
                <img
                  src={ownerLossSrc("B")}
                  alt=""
                  aria-hidden="true"
                  loading="eager"
                  decoding="async"
                  draggable={false}
                  className="finale-mascot is-loser owner-loss"
                />
              )
            ) : (
              <>
                <Character team="A" pose="idle" className="finale-mascot is-a" />
                <Character team="B" pose="idle" className="finale-mascot is-b" />
              </>
            )}
          </div>
          <div className="finale-copy">
            <p className="eyebrow">Final result</p>
            <h1>{finale?.winnerText ?? "That's the game."}</h1>
            <p>
              {snap.gameType === "LIVE_QUIZ"
                ? `You finished with ${snap.score} points across ${snap.questionCount} questions.`
                : ownTeamWon === null
                  ? `You finished with ${snap.score} points.`
                  : ownTeamWon
                    ? `Your side took the rope. You personally put up ${snap.score} points.`
                    : `Your side made them work for it. You put up ${snap.score} points.`}
            </p>
            {sticker && (
              <p className="finale-sticker">
                <Sparkles size={16} aria-hidden="true" /> New sticker: {sticker.name} · {sticker.title}
              </p>
            )}
            <Link className="btn" to="/">
              Back to the home screen <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      {snap.gameType === "TUG_OF_WAR" && snap.status === "ACTIVE" && (
        <section className="play-tug">
          <header className="play-section-head">
            <div>
              <p className="eyebrow">Pull for {snap.team === "SOLO" ? "yourself" : TEAMS[snap.team].name}</p>
              <h2>{tugDone ? "Your pull is in." : `Question ${Math.min(cursor + 1, snap.questionCount)} of ${snap.questionCount}`}</h2>
            </div>
            <div className="tug-progress" aria-label={`${snap.answeredCount} of ${snap.questionCount} answered`}>
              {Array.from({ length: snap.questionCount }, (_, index) => (
                <span key={index} className={index < snap.answeredCount ? "is-done" : index === cursor ? "is-now" : ""} />
              ))}
            </div>
          </header>

          {!tugDone && cursorQuestion && (
            <>
              <QuestionCard
                index={cursor}
                qId={cursorQuestion.qId}
                text={cursorQuestion.text}
                options={cursorQuestion.options}
                picked={cursorPicked}
                verdict={cursorVerdict}
                disabled={busy}
                onAnswer={(option) => void answer(cursorQuestion.qId, option)}
              />
              {cursorVerdict && (
                <div className="play-next">
                  <button
                    className="btn btn-lg"
                    type="button"
                    onClick={() => setCursor((value) => Math.min(value + 1, snap.questionCount))}
                  >
                    {cursor + 1 >= snap.questionCount ? "Finish my pull" : "Next pull"}
                    <ArrowRight size={18} aria-hidden="true" />
                  </button>
                </div>
              )}
              {submitError && <p className="form-error" role="alert">{submitError}</p>}
            </>
          )}

          {!tugDone && !cursorQuestion && (
            <div className="state-card panel">
              <p>The question bank is still syncing. The room will catch up in a moment.</p>
            </div>
          )}

          {tugDone && (
            <div className="state-card panel">
              <Check size={24} aria-hidden="true" />
              <h2>Every question answered.</h2>
              <p>
                Your side&apos;s rope is in the host&apos;s hands now. Stay here for the final result.
              </p>
            </div>
          )}
        </section>
      )}

      {snap.gameType === "LIVE_QUIZ" && snap.status === "ACTIVE" && snap.activeQuestion && !quizBlocked && (
        <section className="play-quiz">
          <header className="quiz-head">
            <div>
              <p className="eyebrow">
                Question {snap.activeQuestion.index + 1} of {snap.questionCount}
              </p>
              <h2>Pick one. Be quick.</h2>
            </div>
            <CountdownRing
              remainingMs={remaining}
              totalMs={snap.activeQuestion.timeLimitSec * 1000}
            />
          </header>
          <QuestionCard
            index={snap.activeQuestion.index}
            qId={snap.activeQuestion.qId}
            text={snap.activeQuestion.text}
            options={snap.activeQuestion.options}
            picked={picked[snap.activeQuestion.qId]}
            verdict={verdicts[snap.activeQuestion.qId]}
            disabled={busy}
            onAnswer={(option) => void answer(snap.activeQuestion!.qId, option)}
          />
          {submitError && <p className="form-error" role="alert">{submitError}</p>}
          <p className="quiz-footnote">
            <Clock3 size={14} aria-hidden="true" /> Speed counts. The deadline comes from the server, not this phone.
          </p>
        </section>
      )}

      {snap.gameType === "LIVE_QUIZ" && snap.status === "QUESTION_RESULTS" && !quizBlocked && (
        <section className="results-card">
          <p className="eyebrow">Answers locked</p>
          <h2>
            {snap.lastReveal
              ? `The answer was ${snap.lastReveal.correctOption}.`
              : "The answer is on the projector."}
          </h2>
          {lastQuestion && snap.lastReveal?.qId === lastQuestion.qId ? (
            <QuestionCard
              index={lastQuestion.index}
              qId={lastQuestion.qId}
              text={lastQuestion.text}
              options={lastQuestion.options}
              picked={picked[lastQuestion.qId]}
              reveal={quizReveal}
              disabled
              onAnswer={() => undefined}
            />
          ) : (
            <p>
              {picked[snap.lastReveal?.qId ?? ""]
                ? `You picked ${picked[snap.lastReveal?.qId ?? ""]}.`
                : "This phone missed the live question, but the result is in."}
            </p>
          )}
          <p className="results-wait">
            The host controls the next question. The board updates on the projector.
          </p>
        </section>
      )}

      {snap.status !== "LOBBY" && snap.status !== "FINISHED" && snap.status !== "ACTIVE" && snap.status !== "QUESTION_RESULTS" && (
        <section className="state-card panel">
          <h2>Waiting for the host.</h2>
          <p>The room is moving on. This screen will catch up automatically.</p>
        </section>
      )}

      {err && <p className="form-error" role="alert">{err}</p>}

      <div className="play-album">
        <ShelfDrawer />
      </div>

      <FullscreenGuard state={fullscreen} />
    </main>
  );
}
