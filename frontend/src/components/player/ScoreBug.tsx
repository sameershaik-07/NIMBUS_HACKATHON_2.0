import type { Team } from "../../../../shared/types";
import { TEAMS, TeamAvatar, TeamTag } from "../art/Characters";
import type { LiveStatus } from "../../lib/events";

interface Props {
  code: string;
  team: Team;
  score: number;
  answered: number;
  total: number;
  status: LiveStatus;
}

const STATUS_COPY: Record<LiveStatus, string> = {
  connecting: "Connecting",
  live: "Live",
  reconnecting: "Reconnecting",
  offline: "Updating",
};

export function ScoreBug({ code, team, score, answered, total, status }: Props) {
  return (
    <section className="score-bug" aria-label="Your score">
      <div className="score-bug-team">
        {team === "SOLO" ? (
          <span className="score-bug-solo">Solo seat</span>
        ) : (
          <>
            <TeamAvatar team={team} size={48} />
            <div>
              <span className="score-bug-label">Your side</span>
              <TeamTag team={team}>{TEAMS[team].name}</TeamTag>
            </div>
          </>
        )}
      </div>
      <div className="score-bug-stats">
        <div>
          <strong>{score}</strong>
          <span>points</span>
        </div>
        <div>
          <strong>
            {answered}/{total}
          </strong>
          <span>answered</span>
        </div>
      </div>
      <span className={`live-pill live-${status}`} title={`Room ${code}`}>
        <span className="live-dot" aria-hidden="true" />
        {STATUS_COPY[status]}
      </span>
    </section>
  );
}
