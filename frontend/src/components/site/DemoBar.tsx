import { useEffect, useState } from "react";
import { FlaskConical, WifiOff } from "lucide-react";
import { isMockMode } from "../../lib/mock";
import { probeBackend, type BackendStatus } from "../../lib/backend";
import { setDemoMode } from "../../lib/demo";

interface Props {
  context: string;
}

/**
 * Non-blocking connectivity banner. Appears only when the backend cannot be
 * reached (or was never configured) and demo mode is off. One click enables
 * the offline demo room — every button on the site works in demo mode.
 */
export function DemoBar({ context }: Props) {
  const [status, setStatus] = useState<BackendStatus>("unknown");

  useEffect(() => {
    if (isMockMode()) return;
    let live = true;
    void probeBackend().then((s) => {
      if (live) setStatus(s);
    });
    return () => {
      live = false;
    };
  }, []);

  if (isMockMode() || status === "unknown" || status === "reachable") return null;

  return (
    <div className="demo-bar" role="status">
      <span className="demo-bar-icon" aria-hidden="true">
        <WifiOff size={18} />
      </span>
      <span className="demo-bar-text">
        <strong>Backend {status === "unconfigured" ? "not configured" : "unreachable"}</strong>
        {` — ${context} — or keep playing offline.`}
      </span>
      <button
        type="button"
        className="demo-bar-btn"
        onClick={() => {
          setDemoMode(true);
          window.location.reload();
        }}
      >
        <FlaskConical size={15} aria-hidden="true" />
        Play the demo
      </button>
    </div>
  );
}

/** Small LIVE / DEMO chip for page headers, with an exit-demo action. */
export function ModeChip() {
  const demo = isMockMode();
  if (!demo) return null;
  return (
    <button
      type="button"
      className="mode-chip"
      title="Demo mode is on — everything runs offline. Click to turn it off."
      onClick={() => {
        setDemoMode(false);
        const url = new URL(window.location.href);
        url.searchParams.delete("mock");
        window.location.href = url.toString();
      }}
    >
      <FlaskConical size={13} aria-hidden="true" />
      Demo · exit
    </button>
  );
}
