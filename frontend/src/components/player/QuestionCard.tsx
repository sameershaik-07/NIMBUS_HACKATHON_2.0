import type { OptionKey } from "../../../../shared/types";

interface Props {
  index: number;
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
  picked?: OptionKey;
  verdict?: { correct?: boolean; points?: number; yourTotal?: number };
  reveal?: OptionKey;
  disabled?: boolean;
  onAnswer: (o: OptionKey) => void;
}

const LETTERS: OptionKey[] = ["A", "B", "C", "D"];

export function QuestionCard({
  index,
  text,
  options,
  picked,
  verdict,
  reveal,
  disabled = false,
  onAnswer,
}: Props) {
  const locked = !!picked || disabled;
  return (
    <div className="question-card">
      {text && <h2 className="question-text">{text}</h2>}
      <div className="answer-grid" role="group" aria-label={`Question ${index + 1} answers`}>
        {LETTERS.map((option) => {
          const isPicked = picked === option;
          const isReveal = reveal === option;
          const state = isReveal
            ? "is-correct"
            : isPicked && verdict
              ? verdict.correct
                ? "is-correct"
                : "is-wrong"
              : isPicked
                ? "is-picked"
                : "";
          return (
            <button
              key={option}
              type="button"
              className={`answer ${state}`.trim()}
              disabled={locked || disabled}
              aria-pressed={isPicked}
              onClick={() => onAnswer(option)}
            >
              <span className="answer-letter" aria-hidden="true">
                {option}
              </span>
              <span className="answer-copy">{options[option]}</span>
              {isReveal && <span className="answer-flag">Answer</span>}
              {isPicked && !isReveal && <span className="answer-flag">Your pick</span>}
            </button>
          );
        })}
      </div>
      {verdict && (
        <p className={`answer-verdict ${verdict.correct ? "is-good" : "is-bad"}`} role="status">
          {verdict.correct
            ? `Pulled it off — +${verdict.points ?? 0} points`
            : "Not this time — no points, but the next one is yours."}
          {typeof verdict.yourTotal === "number" ? ` Total: ${verdict.yourTotal}.` : ""}
        </p>
      )}
    </div>
  );
}
