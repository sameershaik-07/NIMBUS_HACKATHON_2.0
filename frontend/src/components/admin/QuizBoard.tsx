import type { AdminSnapshot } from "../../../../shared/types";
import { TEAMS, TeamAvatar } from "../art/Characters";

interface Props {
  snap: AdminSnapshot;
  answered: number;
  total: number;
}

export function QuizBoard({ snap, answered, total }: Props) {
  const pinned = snap.leaderboard.slice(0, 12);
  const rest = snap.leaderboard.slice(12);
  return (
    <section className="board-panel">
      <header className="board-head">
        <div>
          <p className="eyebrow">Live standings</p>
          <h2 className="board-title">The board</h2>
        </div>
        <div className="board-progress">
          <strong>
            {answered}/{total || snap.playerCount}
          </strong>
          <span>answered</span>
        </div>
      </header>

      {snap.currentQuestion && (
        <div className="board-question">
          <span className="board-qnum">
            Q{snap.currentQuestionIndex + 1}
            <small>/{snap.questionCount}</small>
          </span>
          <div>
            <strong>{snap.currentQuestion.text}</strong>
            <span className="board-key">
              Answer key <b>{snap.currentQuestion.correctOption}</b> — host screen only
            </span>
          </div>
        </div>
      )}

      <ol className="board-list">
        {pinned.map((entry) => (
          <li key={entry.playerId} className={entry.rank <= 3 ? "is-podium" : ""}>
            <span className="board-rank">{entry.rank}</span>
            <span className="board-name">{entry.name}</span>
            <span className="board-score">{entry.score}</span>
            <span className="board-time">{(entry.totalTimeMs / 1000).toFixed(1)}s</span>
          </li>
        ))}
        {pinned.length === 0 && <li className="board-empty">The board fills as players join.</li>}
      </ol>
      {rest.length > 0 && (
        <details className="board-more">
          <summary>Show all {snap.leaderboard.length} players</summary>
          <ol className="board-list board-rest">
            {rest.map((entry) => (
              <li key={entry.playerId}>
                <span className="board-rank">{entry.rank}</span>
                <span className="board-name">{entry.name}</span>
                <span className="board-score">{entry.score}</span>
                <span className="board-time">{(entry.totalTimeMs / 1000).toFixed(1)}s</span>
              </li>
            ))}
          </ol>
        </details>
      )}

      {snap.excludedPlayers.length > 0 && (
        <p className="board-excluded" role="status">
          <strong>{snap.excludedPlayers.length} not listed</strong>{" "}
          (left fullscreen 3 times):{" "}
          {snap.excludedPlayers
            .slice(0, 12)
            .map((player) => player.name)
            .join(", ")}
          {snap.excludedPlayers.length > 12
            ? ` and ${snap.excludedPlayers.length - 12} more`
            : ""}
        </p>
      )}

      <footer className="board-foot">
        <TeamAvatar team="A" size={30} />
        <span>{TEAMS.A.name} vs {TEAMS.B.name} — no scores shown on player phones.</span>
        <TeamAvatar team="B" size={30} />
      </footer>
    </section>
  );
}
