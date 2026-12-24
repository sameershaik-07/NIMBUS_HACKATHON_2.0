export interface RecordingFormat {
  mimeType: string;
  extension: "webm" | "mp4";
}

const RECORDING_FORMATS: readonly RecordingFormat[] = [
  { mimeType: "video/webm;codecs=vp9", extension: "webm" },
  { mimeType: "video/webm;codecs=vp8", extension: "webm" },
  { mimeType: "video/webm", extension: "webm" },
  { mimeType: "video/mp4", extension: "mp4" },
];

export function pickRecordingFormat(isTypeSupported?: (type: string) => boolean): RecordingFormat | null {
  if (!isTypeSupported) return null;
  for (const format of RECORDING_FORMATS) {
    try {
      if (isTypeSupported(format.mimeType)) return format;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

export function formatCaptureStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
}

export function captureFilename(
  roomCode: string,
  kind: "snapshot" | "recording",
  extension: string,
  date: Date = new Date(),
): string {
  const safeRoom = roomCode.replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "ROOM";
  return `nimbus-${safeRoom}-${kind}-${formatCaptureStamp(date)}.${extension}`;
}

export function captureErrorMessage(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
  switch (name) {
    case "NotAllowedError":
    case "AbortError":
      return "Screen selection was cancelled.";
    case "NotSupportedError":
      return "Screen capture is not supported in this browser.";
    case "NotFoundError":
      return "No screen or tab was available to capture.";
    case "FrameUnavailableError":
      return "No screen frame was available. Try again.";
    default:
      return "Could not capture the screen. Try again.";
  }
}

export function displayCaptureSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getDisplayMedia === "function"
  );
}

export async function requestDisplayStream(): Promise<MediaStream> {
  if (!displayCaptureSupported()) {
    throw Object.assign(new Error("display capture unavailable"), { name: "NotSupportedError" });
  }
  return navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 30 } },
    audio: false,
  });
}

function frameUnavailable(): Error {
  return Object.assign(new Error("no video frame"), { name: "FrameUnavailableError" });
}

/**
 * Grabs one frame from the browser-selected capture stream. The caller owns
 * the stream and must stop its tracks afterwards.
 */
export async function captureStreamFrame(stream: MediaStream, doc: Document = document): Promise<Blob> {
  const video = doc.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.srcObject = stream;
  video.style.position = "fixed";
  video.style.width = "1px";
  video.style.height = "1px";
  video.style.opacity = "0";
  video.style.pointerEvents = "none";
  doc.body.appendChild(video);

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(frameUnavailable());
      }, 8_000);
      const cleanup = () => {
        window.clearTimeout(timer);
        video.onloadeddata = null;
        video.onerror = null;
      };
      const ready = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      video.onloadeddata = ready;
      video.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(frameUnavailable());
      };
      if (video.readyState >= 2) {
        ready();
      } else {
        void video.play().catch(() => undefined);
      }
    });

    const withFrameCallback = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (callback: () => void) => number;
    };
    if (typeof withFrameCallback.requestVideoFrameCallback === "function") {
      await new Promise<void>((resolve) => {
        const fallback = window.setTimeout(resolve, 500);
        withFrameCallback.requestVideoFrameCallback?.(() => {
          window.clearTimeout(fallback);
          resolve();
        });
      });
    }

    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw frameUnavailable();

    const canvas = doc.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw frameUnavailable();
    context.drawImage(video, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(frameUnavailable());
      }, "image/png");
    });
  } finally {
    video.pause();
    video.srcObject = null;
    video.remove();
  }
}

export function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}

export function downloadBlob(blob: Blob, filename: string, doc: Document = document): void {
  const url = URL.createObjectURL(blob);
  const anchor = doc.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  doc.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
