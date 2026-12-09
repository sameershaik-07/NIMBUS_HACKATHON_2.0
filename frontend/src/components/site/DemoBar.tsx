import { useEffect, useState } from "react";
import { FlaskConical, WifiOff } from "lucide-react";
import { isMockMode } from "../../lib/mock";
import { probeBackend, type BackendStatus } from "../../lib/backend";
import { setDemoMode } from "../../lib/demo";

interface Props {
  context: string;
}

/** Turns the offline arena on and reloads into the same route. */
export function startDemo(): void {
  setDemoMode(true);
  const url = new URL(window.location.href);
  url.searchParams.set("mock", "1");
  window.location.href = url.toString();
}

export function stopDemo(): void {
  setDemoMode(false);
  const url = new URL(window.location.href);
  url.searchParams.delete("mock");
  window.location.href = url.toString();
}

/** Non-blocking connectivity banner. Hidden while the live API answers. */
export function DemoBar({ context }: Props) {
  const [status, setStatus] = useState<BackendStatus>("unknown");

  useEffect(() => {
    if (isMockMode()) return;
    let live = true;
    void probeBackend().then((value) => {
      if (live) setStatus(value);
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
        <strong>{status === "unconfigured" ? "Live arena not configured" : "Live arena offline"}</strong>
        {` — ${context}. You can run the same game offline.`}
      </span>
      <button type="button" className="btn btn-sm demo-bar-btn" onClick={startDemo}>
        <FlaskConical size={15} aria-hidden="true" />
        Open demo
      </button>
    </div>
  );
}

/** Explicit demo entry used on the host sign-in screen. */
export function DemoButton({ label = "Open the offline demo" }: { label?: string }) {
  return (
    <button type="button" className="btn btn-secondary btn-block" onClick={startDemo}>
      <FlaskConical size={17} aria-hidden="true" />
      {label}
    </button>
  );
}

/** Small DEMO chip for page headers, with an exit-demo action. */
export function ModeChip() {
  if (!isMockMode()) return null;
  return (
    <button
      type="button"
      className="mode-chip"
      title="Demo mode is on — admin and player tabs share an offline arena. Click to exit."
      onClick={stopDemo}
    >
      <FlaskConical size={13} aria-hidden="true" />
      Demo · exit
    </button>
  );
}
