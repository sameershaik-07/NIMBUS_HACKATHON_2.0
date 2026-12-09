import { Flag, Lock, Play, SkipForward } from "lucide-react";
import type { GameStatus, GameType } from "../../../../shared/types";

interface Props {
  gameType: GameType;
  status: GameStatus;
  busy: string;
  canStart: boolean;
  onStart: () => void;
  onNext: () => void;
  onLock: () => void;
  onFinish: () => void;
}

export function ControlsBar({
  gameType,
  status,
  busy,
  canStart,
  onStart,
  onNext,
  onLock,
  onFinish,
}: Props) {
  const quiz = gameType === "LIVE_QUIZ";
  const started = status !== "LOBBY";
  const finished = status === "FINISHED";
  const lastQuestion = status === "QUESTION_RESULTS";

  return (
    <div className="control-dock">
      <div className="control-dock-copy">
        <span className="control-dock-kicker">Host controls</span>
        <strong>
          {finished
            ? "Game finished"
            : status === "LOBBY"
              ? "Start when the room is ready"
              : status === "QUESTION_RESULTS"
                ? "Answers are locked — advance when you are ready"
                : quiz
                  ? "Question live — reveal when the timer ends"
                  : "Pull is live — finish to crown the winner"}
        </strong>
      </div>
      <div className="control-dock-actions">
        {status === "LOBBY" && (
          <button className="btn btn-lg" type="button" disabled={!!busy || !canStart} onClick={onStart}>
            <Play size={18} aria-hidden="true" />
            {busy === "start" ? "Starting…" : "Start game"}
          </button>
        )}
        {quiz && status === "ACTIVE" && (
          <button className="btn btn-lg" type="button" disabled={!!busy} onClick={onLock}>
            <Lock size={18} aria-hidden="true" />
            {busy === "lock" ? "Locking…" : "Lock & reveal"}
          </button>
        )}
        {quiz && started && !finished && (
          <button
            className={`btn ${status === "QUESTION_RESULTS" ? "btn-lg" : "btn-secondary"}`}
            type="button"
            disabled={!!busy || !lastQuestion}
            onClick={onNext}
          >
            <SkipForward size={18} aria-hidden="true" />
            {busy === "next" ? "Advancing…" : "Next question"}
          </button>
        )}
        {started && !finished && (
          <button className="btn btn-secondary" type="button" disabled={!!busy} onClick={onFinish}>
            <Flag size={18} aria-hidden="true" />
            {busy === "finish" ? "Finishing…" : "Finish now"}
          </button>
        )}
        {finished && <span className="control-done">Final result is on the board.</span>}
      </div>
    </div>
  );
}
