import type { OptionKey } from "../../../../shared/types";

interface Props {
  index: number;
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
  picked?: OptionKey;
  verdict?: { correct?: boolean; points?: number; yourTotal?: number };
  reveal?: OptionKey;
  onAnswer: (o: OptionKey) => void;
}

export function QuestionCard({ index, text, options, picked, verdict, reveal, onAnswer }: Props) {
  return (
    <div className="card" style={{ marginTop: 10 }}>
      {text && (
        <p>
          <strong>
            Q{index + 1}. {text}
          </strong>
        </p>
      )}
      <div className="opt-grid">
        {(Object.keys(options) as OptionKey[]).map((o) => (
          <button
            key={o}
            type="button"
            className={`opt ${picked === o ? "opt-picked" : ""} ${
              verdict && picked === o ? (verdict.correct ? "opt-correct" : "opt-wrong") : ""
            } ${reveal ? (o === reveal ? "opt-correct" : picked === o ? "opt-wrong" : "") : ""}`}
            disabled={!!picked}
            onClick={() => onAnswer(o)}
          >
            {o}. {options[o]}
          </button>
        ))}
      </div>
      {verdict && (
        <p>
          {verdict.correct ? `Correct +${verdict.points ?? 0}` : "Wrong — no pull"} · total {verdict.yourTotal ?? 0}
        </p>
      )}
    </div>
  );
}
