import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, LockKeyhole, RotateCcw } from "lucide-react";
import type { RoomInfo } from "../../../shared/types";
import { PageHeader } from "../components/site/PageHeader";
import { Character, TEAMS, TeamAvatar, TeamPickerCard } from "../components/art/Characters";
import { ApiError, api, loadToken, saveToken } from "../lib/api";
import { enterFullscreen, fullscreenSupported, leaveFullscreen } from "../lib/fullscreen";
import { haptics } from "../lib/haptics";
import { sfx } from "../lib/sounds";

type TeamChoice = "A" | "B";

export function Join() {
  const { roomCode = "" } = useParams();
  const code = roomCode.toUpperCase();
  const nav = useNavigate();
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem("nimbus.nickname") ?? "";
    } catch {
      return "";
    }
  });
  const [team, setTeam] = useState<TeamChoice>("A");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [roomError, setRoomError] = useState("");
  const [previewUnavailable, setPreviewUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const existingToken = loadToken(code);

  useEffect(() => {
    let alive = true;
    async function loadRoom(): Promise<void> {
      try {
        const info = await api.roomInfo(code);
        if (alive) {
          setRoom(info);
          if (!info.joinable) setRoomError("");
        }
      } catch (error) {
        if (!alive) return;
        const message = error instanceof Error ? error.message : "";
        if (message.toLowerCase().includes("room not found")) {
          setRoomError("That code doesn't match a live room. Check the projector and try again.");
        } else {
          // A stack deployed before the room-preview route still accepts joins.
          setPreviewUnavailable(true);
        }
      }
    }
    void loadRoom();
    // Live counts while the lobby is open so a side filling up is visible.
    const timer = setInterval(() => {
      void (async () => {
        try {
          const info = await api.roomInfo(code);
          if (alive) setRoom(info);
        } catch {
          /* keep the last good preview; join surfaces the error */
        }
      })();
    }, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [code]);

  async function join(): Promise<void> {
    const nickname = name.trim();
    if (!nickname) {
      setErr("Pick a nickname first.");
      return;
    }
    if (room && !room.joinable) {
      setErr("This room has already started. Ask the host for the next one.");
      return;
    }
    const isQuiz = room?.gameType === "LIVE_QUIZ";
    const supported = fullscreenSupported();
    const policy = room?.unsupportedBrowserPolicy ?? "ALLOW";
    if (isQuiz && !supported && policy === "BLOCK") {
      setErr("This Live Quiz requires a browser with fullscreen support. Open it in Chrome, Edge or Firefox.");
      return;
    }
    setBusy(true);
    setErr("");
    sfx.tap();
    haptics.tap();
    // Request fullscreen synchronously inside the submit gesture — awaiting the
    // join POST first would lose the browser's user-activation grant.
    const fullscreenRequest = isQuiz && supported ? enterFullscreen() : null;
    try {
      if (fullscreenRequest) {
        const entered = await fullscreenRequest;
        if (!entered) {
          setErr("Fullscreen is required for Live Quiz. Allow fullscreen for this site and tap Join again.");
          setBusy(false);
          return;
        }
      }
      const response = await api.join(code, nickname, team, supported);
      try {
        localStorage.setItem("nimbus.nickname", nickname);
        localStorage.setItem(`nimbus.${code}.nickname`, nickname);
      } catch {
        /* nickname just won't prefill */
      }
      saveToken(code, response.playerToken);
      if (response.resumed) {
        try {
          sessionStorage.setItem(`nimbus.resumed.${code}`, "1");
        } catch {
          /* the Play screen just won't show the restored banner */
        }
      }
      nav(`/play/${code}`);
    } catch (error) {
      if (fullscreenRequest) void leaveFullscreen();
      if (error instanceof ApiError && error.status === 409) {
        const message = error.message.toLowerCase();
        if (message.includes("name is taken")) {
          setErr("That name is taken in this room. Pick another nickname.");
        } else if (message.includes("is full")) {
          setErr("That side is full (max 5). Pick the other side.");
        } else if (message.includes("fullscreen")) {
          setErr("This Live Quiz requires a browser with fullscreen support. Open it in Chrome, Edge or Firefox.");
        } else if (message.includes("busy")) {
          setErr("The room is busy — try again in a moment.");
        } else {
          setErr("That room already started. Ask the host to open a new round.");
        }
      } else {
        setErr(error instanceof Error ? error.message : "Couldn't join. Try again.");
      }
      setBusy(false);
    }
  }

  const gameType = room?.gameType ?? null;
  const supported = fullscreenSupported();
  const quizPolicy = room?.unsupportedBrowserPolicy ?? "ALLOW";
  const unsupportedBlocked = gameType === "LIVE_QUIZ" && !supported && quizPolicy === "BLOCK";
  const showsTeams = gameType !== "LIVE_QUIZ";
  const closed = room ? !room.joinable : false;
  const cap = room?.teamCap ?? 5;
  const fullA = (room?.teamACount ?? 0) >= cap;
  const fullB = (room?.teamBCount ?? 0) >= cap;

  return (
    <main className="wrap-player flow-page">
      <PageHeader
        code={code}
        mode="Join"
        right={
          <Link className="nav-login" to="/">
            Home
          </Link>
        }
      />

      <section className="flow-intro">
        <p className="eyebrow">Room {code}</p>
        <h1>{gameType === "LIVE_QUIZ" ? "Take your seat." : "Choose your side."}</h1>
        <p className="lede">
          {gameType === "LIVE_QUIZ"
            ? "Everyone plays solo in the quiz. Live Quiz runs in fullscreen — leaving it 3 times removes you from the results."
            : "Pick a nickname, then join Rally in red or Scout in blue. You can switch before the host starts."}
        </p>
      </section>

      {gameType === "LIVE_QUIZ" && room && (
        unsupportedBlocked ? (
          <div className="notice notice-error" role="alert">
            <LockKeyhole size={18} aria-hidden="true" />
            <span>
              This room&apos;s host blocked browsers that can&apos;t go fullscreen (including
              iPhone Safari). Open this link in Chrome, Edge or Firefox to join.
            </span>
          </div>
        ) : !supported ? (
          <div className="notice" role="status">
            <span>
              Fullscreen isn&apos;t available in this browser, and the host chose to allow it.
              You can play, but fullscreen warnings won&apos;t be enforced for your seat.
            </span>
          </div>
        ) : (
          <div className="notice" role="status">
            <LockKeyhole size={18} aria-hidden="true" />
            <span>
              Joining opens fullscreen and keeps the quiz there until the results. Exit 3 times
              and you won&apos;t be listed in the results.
            </span>
          </div>
        )
      )}

      {room && (
        <section className={`room-banner room-${room.gameType.toLowerCase()}`} aria-label="Room details">
          <div className="room-banner-main">
            <span className="room-mode">{room.gameType === "TUG_OF_WAR" ? "Tug of War" : "Live Quiz"}</span>
            <strong>{room.questionCount} questions</strong>
            <span>{room.playerCount} already in the room</span>
          </div>
          <span className={`room-state ${room.joinable ? "is-open" : "is-closed"}`}>
            {room.joinable ? "Lobby open" : "Started"}
          </span>
        </section>
      )}

      {roomError && (
        <div className="notice notice-error" role="alert">
          <LockKeyhole size={18} aria-hidden="true" />
          <span>{roomError}</span>
        </div>
      )}
      {previewUnavailable && !roomError && (
        <div className="notice" role="status">
          Room preview isn&apos;t available right now. You can still join if the lobby is open.
        </div>
      )}

      {existingToken && (
        <div className="resume-banner">
          <RotateCcw size={18} aria-hidden="true" />
          <span>You already have a seat saved on this phone.</span>
          <Link className="text-link" to={`/play/${code}`}>
            Resume your seat <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      )}

      <form
        className="join-card panel"
        onSubmit={(event) => {
          event.preventDefault();
          void join();
        }}
      >
        <div className="field">
          <label htmlFor="nickname">Nickname</label>
          <input
            id="nickname"
            value={name}
            onChange={(event) => setName(event.target.value.slice(0, 20))}
            placeholder="What should the room call you?"
            autoComplete="nickname"
            maxLength={20}
            disabled={closed}
          />
          <span className="field-hint">Up to 20 characters. Keep it clean enough for the projector.</span>
        </div>

        {showsTeams && (
          <fieldset className="team-field" disabled={closed}>
            <legend>Your side</legend>
            <div className="team-picker">
              <TeamPickerCard
                team="A"
                selected={team === "A"}
                count={room?.teamACount}
                disabled={closed || fullA}
                onPick={() => setTeam("A")}
              />
              <TeamPickerCard
                team="B"
                selected={team === "B"}
                count={room?.teamBCount}
                disabled={closed || fullB}
                onPick={() => setTeam("B")}
              />
            </div>
            <p className="field-hint">
              Each side holds up to {room?.teamCap ?? 5}. Pick the one that needs you.
            </p>
          </fieldset>
        )}

        {gameType === "LIVE_QUIZ" ? (
          <div className="join-card-side join-card-solo">
            <span className="join-card-solo-avatars" aria-hidden="true">
              <TeamAvatar team="A" size={48} />
              <TeamAvatar team="B" size={48} />
            </span>
            <div>
              <span className="join-card-side-label">Your seat</span>
              <strong>Solo quiz</strong>
              <span>Every answer is yours alone.</span>
            </div>
            <Character team="B" pose="idle" className="join-card-mascot" />
          </div>
        ) : (
          <div className="join-card-side">
            <TeamAvatar team={team} size={62} />
            <div>
              <span className="join-card-side-label">Your mascot</span>
              <strong>{TEAMS[team].mascot}</strong>
              <span>{TEAMS[team].name}</span>
            </div>
            <Character team={team} pose="idle" className="join-card-mascot" />
          </div>
        )}

        <button className="btn btn-lg btn-block" type="submit" disabled={busy || closed || unsupportedBlocked}>
          {busy
            ? "Taking your seat…"
            : closed
              ? "Room already started"
              : unsupportedBlocked
                ? "Fullscreen browser required"
                : "Join the room"}
          {!busy && !closed && !unsupportedBlocked && <ArrowRight size={18} aria-hidden="true" />}
        </button>
        {closed && (
          <Link className="text-link join-back" to="/">
            Back to the home screen
          </Link>
        )}
        {err && <p className="form-error" role="alert">{err}</p>}
      </form>

      <p className="flow-footnote">
        No account, no install. Your seat is saved on this phone so a refresh won&apos;t lose your score.
      </p>
    </main>
  );
}
