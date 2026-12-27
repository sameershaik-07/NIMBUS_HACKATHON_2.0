import { useCallback, useEffect, useRef, useState } from "react";
import {
  FULLSCREEN_WARNING_LIMIT,
  type PlayerSnapshot,
} from "../../../../shared/types";
import { api } from "../../lib/api";
import {
  enterFullscreen,
  fullscreenSupported,
  isFullscreenActive,
  leaveFullscreen,
  newFullscreenEventId,
  shouldEnforceFullscreen,
} from "../../lib/fullscreen";

export interface FullscreenDialog {
  warnings: number;
  excluded: boolean;
}

export interface QuizFullscreenState {
  active: boolean;
  supported: boolean;
  isFullscreen: boolean;
  warnings: number;
  excluded: boolean;
  needsFullscreen: boolean;
  dialog: FullscreenDialog | null;
  entering: boolean;
  enter: () => Promise<void>;
  dismiss: () => void;
}

interface Options {
  snap: PlayerSnapshot | null;
  token: string | null;
  code: string;
}

/**
 * Live Quiz fullscreen enforcement.
 * - A refresh/rejoin starts unarmed: the gate blocks the quiz until the student
 *   taps "Enter fullscreen", without consuming a warning.
 * - Once fullscreen is active, an explicit exit (or hiding the tab/app) consumes
 *   one server-persisted warning. Coalesces the paired fullscreenchange +
 *   visibilitychange events into one warning.
 * - Third warning marks the player excluded from results; FINISHED releases.
 */
export function useQuizFullscreen({ snap, token, code }: Options): QuizFullscreenState {
  const supported = fullscreenSupported();
  const active = shouldEnforceFullscreen(snap, supported);
  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const activeRef = useRef(active);
  // Keep the ref current during render: a FINISHED snapshot disarms handlers
  // immediately, before effect cleanup has a chance to remove them.
  activeRef.current = active;
  const wasQuizRef = useRef(false);
  if (snap?.gameType === "LIVE_QUIZ") wasQuizRef.current = true;
  const mountedRef = useRef(true);
  const warningsRef = useRef(snap?.fullscreenWarnings ?? 0);
  const outCountedRef = useRef(false);
  const hiddenWarnRef = useRef(false);
  // Warnings only count after fullscreen has been held once in this session.
  // Sitting at the refresh/rejoin gate (not fullscreen yet) must stay lenient
  // even if the student switches apps before tapping "Enter fullscreen".
  const armedRef = useRef(false);
  // Browsers fire pagehide/beforeunload then visibilitychange(hidden) during a
  // refresh or navigation. That teardown is a refresh/rejoin, not an exit.
  const leavingRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  const [warnings, setWarnings] = useState(snap?.fullscreenWarnings ?? 0);
  const [isFullscreen, setIsFullscreen] = useState(() => isFullscreenActive());
  const [dialog, setDialog] = useState<FullscreenDialog | null>(null);
  const [entering, setEntering] = useState(false);

  const applyWarnings = useCallback((next: number) => {
    if (next <= warningsRef.current) return;
    warningsRef.current = next;
    setWarnings(next);
  }, []);

  useEffect(() => {
    applyWarnings(snap?.fullscreenWarnings ?? 0);
  }, [snap?.fullscreenWarnings, applyWarnings]);

  const reportWarning = useCallback(
    (eventId: string, attempt: number) => {
      const currentToken = tokenRef.current;
      if (!currentToken) {
        if (attempt < 4) {
          const timer = window.setTimeout(
            () => reportWarning(eventId, attempt + 1),
            600 * (attempt + 1),
          );
          timersRef.current.push(timer);
        }
        return;
      }
      void api
        .reportFullscreenWarning(code, currentToken, eventId)
        .then((response) => {
          if (!mountedRef.current) return;
          applyWarnings(response.warnings);
          setDialog((current) =>
            current
              ? {
                  warnings: Math.max(current.warnings, response.warnings),
                  excluded: current.excluded || response.excludedFromResults,
                }
              : current,
          );
        })
        .catch(() => {
          if (!mountedRef.current || attempt >= 4) return;
          const timer = window.setTimeout(
            () => reportWarning(eventId, attempt + 1),
            800 * (attempt + 1),
          );
          timersRef.current.push(timer);
        });
    },
    [applyWarnings, code],
  );

  const triggerWarning = useCallback(() => {
    if (!activeRef.current) return;
    const current = warningsRef.current;
    if (current >= FULLSCREEN_WARNING_LIMIT) {
      setDialog({ warnings: FULLSCREEN_WARNING_LIMIT, excluded: true });
      return;
    }
    const next = Math.min(FULLSCREEN_WARNING_LIMIT, current + 1);
    applyWarnings(next);
    setDialog({ warnings: next, excluded: next >= FULLSCREEN_WARNING_LIMIT });
    reportWarning(newFullscreenEventId(), 0);
  }, [applyWarnings, reportWarning]);

  useEffect(() => {
    activeRef.current = active;
    if (!active) {
      setDialog(null);
      outCountedRef.current = false;
      hiddenWarnRef.current = false;
      armedRef.current = false;
      leavingRef.current = false;
      return;
    }

    const initialFullscreen = isFullscreenActive();
    setIsFullscreen(initialFullscreen);
    outCountedRef.current = false;
    hiddenWarnRef.current = false;
    armedRef.current = initialFullscreen;
    leavingRef.current = false;

    const onLeaving = () => {
      leavingRef.current = true;
    };
    const onPageShow = () => {
      if (activeRef.current) leavingRef.current = false;
    };

    const onFullscreenChange = () => {
      const nowFullscreen = isFullscreenActive();
      setIsFullscreen(nowFullscreen);
      if (!activeRef.current || leavingRef.current) return;
      if (nowFullscreen) {
        armedRef.current = true;
        outCountedRef.current = false;
        hiddenWarnRef.current = false;
      } else if (armedRef.current && !outCountedRef.current) {
        outCountedRef.current = true;
        triggerWarning();
      }
    };

    const onVisibilityChange = () => {
      if (!activeRef.current || leavingRef.current) return;
      if (document.visibilityState === "hidden") {
        if (armedRef.current && !outCountedRef.current) {
          outCountedRef.current = true;
          hiddenWarnRef.current = true;
          triggerWarning();
        }
      } else if (document.visibilityState === "visible") {
        // Tab/app switch on a browser that kept fullscreen: the interruption was
        // already counted, so re-arm for the next explicit exit.
        if (isFullscreenActive() && hiddenWarnRef.current) {
          outCountedRef.current = false;
          hiddenWarnRef.current = false;
        }
      }
    };

    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onLeaving);
    window.addEventListener("pagehide", onLeaving);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onLeaving);
      window.removeEventListener("pagehide", onLeaving);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [active, triggerWarning]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Leaving the Play screen releases fullscreen for quiz rooms. Mark the
      // guard inactive first so this browser-initiated exit is never counted.
      activeRef.current = false;
      if (wasQuizRef.current && isFullscreenActive()) void leaveFullscreen();
      for (const timer of timersRef.current) window.clearTimeout(timer);
      timersRef.current = [];
    };
  }, []);

  const enter = useCallback(async () => {
    setEntering(true);
    try {
      const entered = await enterFullscreen();
      if (entered) {
        setIsFullscreen(true);
        armedRef.current = true;
        outCountedRef.current = false;
        hiddenWarnRef.current = false;
        setDialog(null);
      }
    } finally {
      setEntering(false);
    }
  }, []);

  const dismiss = useCallback(() => setDialog(null), []);

  // Once FINISHED the server snapshot is the only source of truth: a late exit
  // racing the finish may have incremented the local counter optimistically
  // while the server correctly ignored it.
  const excluded =
    snap?.status === "FINISHED"
      ? Boolean(snap.excludedFromResults)
      : Boolean(snap?.excludedFromResults) || warnings >= FULLSCREEN_WARNING_LIMIT;
  return {
    active,
    supported,
    isFullscreen,
    warnings,
    excluded,
    needsFullscreen: active && !isFullscreen,
    dialog,
    entering,
    enter,
    dismiss,
  };
}

export function FullscreenGuard({ state }: { state: QuizFullscreenState }) {
  if (!state.active) return null;
  const dialog = state.dialog;
  if (!dialog && !state.needsFullscreen) return null;

  const excluded = dialog?.excluded ?? state.excluded;
  const warnings = dialog?.warnings ?? state.warnings;
  const remaining = Math.max(0, FULLSCREEN_WARNING_LIMIT - warnings);
  const stillFullscreen = state.isFullscreen;

  const limit = FULLSCREEN_WARNING_LIMIT;
  const title = dialog
    ? excluded
      ? "Not listed in the results"
      : `Fullscreen warning ${warnings} of ${limit}`
    : "Enter fullscreen to continue";
  const body = dialog
    ? excluded
      ? `You've used all ${limit} fullscreen warnings. Your name and score will not appear in the results.`
      : `You left fullscreen. ${remaining} warning${remaining === 1 ? "" : "s"} left before you're removed from the results.`
    : excluded
      ? `You've used all ${limit} fullscreen warnings and won't be listed in the results. Re-enter fullscreen to continue watching.`
      : warnings > 0
        ? `You've used ${warnings} of ${limit} fullscreen warnings. Re-enter fullscreen to see the quiz — refreshing does not add a warning.`
        : "This Live Quiz runs in fullscreen. The quiz stays hidden until you enter fullscreen.";

  const buttonLabel = state.entering
    ? "Opening fullscreen…"
    : stillFullscreen
      ? "Continue"
      : dialog
        ? "Return to fullscreen"
        : "Enter fullscreen";

  return (
    <div
      className="fullscreen-guard-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fullscreen-guard-title"
      aria-describedby="fullscreen-guard-copy"
    >
      <div className="fullscreen-guard-card">
        <p className="eyebrow">Live Quiz · Fullscreen</p>
        <h2 id="fullscreen-guard-title">{title}</h2>
        <p id="fullscreen-guard-copy">{body}</p>
        {dialog && !excluded && (
          <div className="fullscreen-warning-dots" aria-label={`${warnings} of ${FULLSCREEN_WARNING_LIMIT} warnings used`}>
            {Array.from({ length: FULLSCREEN_WARNING_LIMIT }, (_, index) => (
              <span key={index} className={index < warnings ? "is-used" : ""} aria-hidden="true" />
            ))}
          </div>
        )}
        <button
          className="btn btn-lg"
          type="button"
          disabled={state.entering}
          onClick={() => {
            if (stillFullscreen) state.dismiss();
            else void state.enter();
          }}
        >
          {buttonLabel}
        </button>
        {(dialog?.excluded || (excluded && !dialog)) && (
          <p className="fullscreen-guard-footnote">
            You can still watch the room, but only students who stayed in fullscreen are ranked.
          </p>
        )}
      </div>
    </div>
  );
}
