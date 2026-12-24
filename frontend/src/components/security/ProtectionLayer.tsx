import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { installContentProtection } from "../../lib/contentProtection";
import {
  getSessionCode,
  getTraceClock,
  makeTraceLabel,
  readNickname,
  routeProtection,
} from "../../lib/protection";

const WATERMARK_CELLS = Array.from({ length: 12 }, (_, index) => index);

/**
 * App-wide copy/selection friction plus traceability overlays.
 * Trace watermark, print block, and privacy shield apply only on protected
 * player/public surfaces — host routes keep clean capture frames.
 * Visual-only deterrence: it does not block OS screenshots or DevTools.
 */
export function ProtectionLayer() {
  const location = useLocation();
  const route = useMemo(() => routeProtection(location.pathname), [location.pathname]);
  const sessionCode = useMemo(() => getSessionCode(), []);
  const [clock, setClock] = useState(() => getTraceClock(new Date()));
  const [pageHidden, setPageHidden] = useState(false);

  useEffect(() => installContentProtection(document), []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("nimbus-no-print", route.shield);
    return () => root.classList.remove("nimbus-no-print");
  }, [route.shield]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(getTraceClock(new Date())), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!route.shield) {
      setPageHidden(false);
      return;
    }
    const updateVisibility = () => setPageHidden(document.visibilityState === "hidden");
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, [route.shield]);

  const nickname = route.role === "PLAYER" ? readNickname(route.roomCode) : null;
  const label = makeTraceLabel({
    role: route.role,
    roomCode: route.roomCode,
    nickname,
    sessionCode,
    time: clock,
  });

  return (
    <>
      {route.shield && (
        <div className="nimbus-watermark" aria-hidden="true">
          {WATERMARK_CELLS.map((cell) => (
            <span key={cell}>{label}</span>
          ))}
        </div>
      )}
      {route.shield && pageHidden && (
        <div className="nimbus-privacy-shield" role="status" aria-live="polite">
          <span className="nimbus-shield-mark" aria-hidden="true">
            NIMBUS
          </span>
          <strong>Session hidden</strong>
          <span>Your game is paused while this tab is in the background.</span>
        </div>
      )}
    </>
  );
}
