import type { LeaderboardEntry } from "../../../../shared/types";

const MEDAL = ["1st", "2nd", "3rd"];

/** Quiz podium — top 3 with medals, rest as ranked list. */
export function Podium({ board }: { board: LeaderboardEntry[] }) {
  const top = board.slice(0, 3);
  const rest = board.slice(3, 10);
  return (
    <div>
      <div className="podium">
        {top.map((l, i) => (
          <div key={l.playerId} className={`podium-step podium-${i + 1}`}>
            <span className="podium-medal">{MEDAL[i]}</span>
            <span className="podium-name">{l.name}</span>
            <span className="podium-score">{l.score}</span>
          </div>
        ))}
        {top.length === 0 && <p>No scores yet.</p>}
      </div>
      {rest.length > 0 && (
        <ol className="board-list">
          {rest.map((l) => (
            <li key={l.playerId}>
              {l.rank}. {l.name} — {l.score} pts
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
