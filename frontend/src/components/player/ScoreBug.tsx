import type { Team } from "../../../../shared/types";

interface Props {
  code: string;
  team: Team;
  score: number;
  answered: number;
  total: number;
  live: boolean;
}

export function ScoreBug({ code, team, score, answered, total, live }: Props) {
  return (
    <div>
      <div className="kv">
        <span>
          {code}
          {team !== "SOLO" && (
            <>
              {" · "}
              <span className={team === "A" ? "team-a-tag" : "team-b-tag"}>
                {team === "A" ? "Heroes" : "Doom"}
              </span>
            </>
          )}
        </span>
        <span>{live ? "live" : "connecting…"}</span>
      </div>
      <div className="kv">
        <span>Score {score}</span>
        <span>
          {answered}/{total} answered
        </span>
      </div>
    </div>
  );
}
