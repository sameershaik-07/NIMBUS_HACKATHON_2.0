import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Circle, Square } from "lucide-react";
import {
  captureErrorMessage,
  captureFilename,
  captureStreamFrame,
  displayCaptureSupported,
  downloadBlob,
  pickRecordingFormat,
  requestDisplayStream,
  stopMediaStream,
} from "../../lib/hostCapture";

interface Props {
  roomCode: string;
}

/**
 * Host-only convenience capture. This is an application feature, not an
 * OS-level capture restriction: the browser picker and system tools remain
 * available outside this control.
 */
export function HostCaptureBar({ roomCode }: Props) {
  const [busy, setBusy] = useState<"" | "snapshot" | "starting">("");
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const canCapture = displayCaptureSupported();
  const recordingFormat = useMemo(() => {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return null;
    }
    return pickRecordingFormat((type) => MediaRecorder.isTypeSupported(type));
  }, []);

  const clearElapsedTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch {
            /* already stopped */
          }
        }
      }
      stopMediaStream(streamRef.current);
      recorderRef.current = null;
      streamRef.current = null;
    };
  }, []);

  async function captureSnapshot(): Promise<void> {
    if (busy || recording) return;
    setError("");
    setBusy("snapshot");
    let stream: MediaStream | null = null;
    try {
      stream = await requestDisplayStream();
      const blob = await captureStreamFrame(stream);
      downloadBlob(blob, captureFilename(roomCode, "snapshot", "png"));
    } catch (caught) {
      setError(captureErrorMessage(caught));
    } finally {
      stopMediaStream(stream);
      setBusy("");
    }
  }

  async function startRecording(): Promise<void> {
    if (busy || recording) return;
    const format = recordingFormat;
    if (!format) {
      setError(captureErrorMessage({ name: "NotSupportedError" }));
      return;
    }
    setError("");
    setBusy("starting");
    let stream: MediaStream | null = null;
    try {
      stream = await requestDisplayStream();
      const capturedStream = stream;
      const recorder = new MediaRecorder(capturedStream, { mimeType: format.mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: format.mimeType });
        chunksRef.current = [];
        if (blob.size > 0) {
          downloadBlob(blob, captureFilename(roomCode, "recording", format.extension));
        }
        stopMediaStream(capturedStream);
        if (streamRef.current === capturedStream) streamRef.current = null;
        if (recorderRef.current === recorder) recorderRef.current = null;
        clearElapsedTimer();
        setRecording(false);
        setElapsed(0);
      };
      recorder.onerror = () => {
        stopMediaStream(capturedStream);
        if (streamRef.current === capturedStream) streamRef.current = null;
        if (recorderRef.current === recorder) recorderRef.current = null;
        clearElapsedTimer();
        setRecording(false);
        setElapsed(0);
        setError("Recording failed. Try again.");
      };

      recorderRef.current = recorder;
      streamRef.current = capturedStream;
      capturedStream.getVideoTracks()[0]?.addEventListener(
        "ended",
        () => {
          if (recorder.state !== "inactive") recorder.stop();
        },
        { once: true },
      );
      recorder.start(1_000);
      setRecording(true);
      setElapsed(0);
      clearElapsedTimer();
      timerRef.current = window.setInterval(() => setElapsed((seconds) => seconds + 1), 1_000);
    } catch (caught) {
      stopMediaStream(stream);
      if (streamRef.current === stream) streamRef.current = null;
      recorderRef.current = null;
      setError(captureErrorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  function stopRecording(): void {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
      recorderRef.current = null;
      clearElapsedTimer();
      setRecording(false);
      setElapsed(0);
      return;
    }
    try {
      recorder.stop();
    } catch {
      stopMediaStream(streamRef.current);
      streamRef.current = null;
      recorderRef.current = null;
      clearElapsedTimer();
      setRecording(false);
      setElapsed(0);
    }
  }

  const hint = !canCapture
    ? "Screen capture is not supported in this browser. Use your device recorder instead."
    : recording
      ? "Recording this screen. Stop here or from the browser sharing bar."
      : recordingFormat
        ? "Browser picker opens — choose This tab for the cleanest frame."
        : "PNG capture works here. Recording is not supported in this browser.";
  const elapsedLabel = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;

  return (
    <section className="host-capture-bar" aria-label="Host capture controls">
      <div className="host-capture-copy">
        <span className="host-capture-kicker">
          <Camera size={14} aria-hidden="true" /> Host capture
        </span>
        <span className="host-capture-hint">{hint}</span>
      </div>
      <div className="host-capture-actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm host-capture-button"
          disabled={!canCapture || !!busy || recording}
          onClick={() => void captureSnapshot()}
        >
          <Camera size={15} aria-hidden="true" />
          {busy === "snapshot" ? "Capturing…" : "Capture PNG"}
        </button>
        {recording ? (
          <button
            type="button"
            className="btn btn-sm host-capture-button is-recording"
            onClick={stopRecording}
          >
            <Square size={14} aria-hidden="true" />
            Stop recording · {elapsedLabel}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm host-capture-button"
            disabled={!canCapture || !recordingFormat || !!busy}
            onClick={() => void startRecording()}
          >
            <Circle size={14} aria-hidden="true" />
            Record screen
          </button>
        )}
      </div>
      {error && (
        <p className="host-capture-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
