import { FlaskConical } from "lucide-react";
import { isMockMode } from "../../lib/mock";
import { setDemoMode } from "../../lib/demo";

const NETWORK_RE = /failed to fetch|network ?error|load failed|fetch|abort|cors|timed out|timeout/i;

/**
 * Recovery action for error surfaces. Renders only when the message looks
 * like a connectivity problem and demo mode is not already on.
 */
export function DemoRecovery({ message }: { message: string }) {
  if (isMockMode() || !NETWORK_RE.test(message)) return null;
  return (
    <button
      type="button"
      className="btn btn-secondary"
      style={{ marginTop: 10 }}
      onClick={() => {
        setDemoMode(true);
        window.location.reload();
      }}
    >
      <FlaskConical size={16} aria-hidden="true" />
      Backend unreachable — use demo mode instead
    </button>
  );
}
