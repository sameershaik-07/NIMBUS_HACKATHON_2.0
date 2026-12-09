import { useEffect } from "react";
import { sfx } from "../../lib/sounds";
import { haptics } from "../../lib/haptics";

interface Props {
  text: string;
  golden?: string | null;
  actionLabel?: string;
  onClose?: () => void;
}

/** Full-screen winner reveal. Dismissible so controls underneath stay reachable. */
export function WinnerOverlay({ text, golden, actionLabel = "Continue", onClose }: Props) {
  useEffect(() => {
    sfx.win();
    haptics.win();
  }, []);

  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
        {onClose && (
          <div style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-auto" onClick={onClose}>
              {actionLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
