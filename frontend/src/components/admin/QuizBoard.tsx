import type { AdminSnapshot } from "../../../../shared/types";
import { Podium } from "./Podium";

interface Props {
  snap: AdminSnapshot;
  answered: number;
  total: number;
}

export function QuizBoard({ snap, answered, total }: Props) {
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h2>Board</h2>
      <div className="kv">
        <span>
          Answered {answered}/{total || snap.playerCount}
        </span>
        <span>
          Q{(snap.currentQuestionIndex ?? -1) + 1}/{snap.questionCount}
        </span>
      </div>
      {snap.currentQuestion && (
        <p>
          Now: <strong>{snap.currentQuestion.text}</strong> · key: {snap.currentQuestion.correctOption} (admin only)
        </p>
      )}
      <Podium board={snap.leaderboard} />
    </div>
  );
}
