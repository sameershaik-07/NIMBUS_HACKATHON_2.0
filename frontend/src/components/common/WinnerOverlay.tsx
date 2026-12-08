import { useEffect } from "react";
import { sfx } from "../../lib/sounds";
import { haptics } from "../../lib/haptics";

/** Full-screen winner reveal — same beat on projector and phones. */
export function WinnerOverlay({ text, golden }: { text: string; golden?: string | null }) {
  useEffect(() => {
    sfx.win();
    haptics.win();
  }, []);

  return (
    <div className="winner-overlay" role="alert">
      <div className="winner-card">
        <p className="doom-kicker">Final result</p>
        <h2>{text}</h2>
        {golden && (
          <p className="winner-golden">
            Golden figure pulled: <strong>{golden}</strong>
          </p>
        )}
      </div>
    </div>
  );
}
