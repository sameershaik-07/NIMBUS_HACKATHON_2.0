import { describe, expect, it } from "vitest";
import {
  captureErrorMessage,
  captureFilename,
  formatCaptureStamp,
  pickRecordingFormat,
} from "./hostCapture";

describe("pickRecordingFormat", () => {
  it("prefers VP9 WebM when supported", () => {
    expect(pickRecordingFormat(() => true)).toEqual({ mimeType: "video/webm;codecs=vp9", extension: "webm" });
  });

  it("falls back to VP8/generic WebM before MP4", () => {
    const supported = new Set(["video/webm;codecs=vp8", "video/webm", "video/mp4"]);
    expect(pickRecordingFormat((type) => supported.has(type))).toEqual({
      mimeType: "video/webm;codecs=vp8",
      extension: "webm",
    });
    expect(pickRecordingFormat((type) => type === "video/mp4")).toEqual({
      mimeType: "video/mp4",
      extension: "mp4",
    });
  });

  it("returns null when recording is unsupported", () => {
    expect(pickRecordingFormat(() => false)).toBeNull();
    expect(pickRecordingFormat(undefined)).toBeNull();
  });
});

describe("captureFilename", () => {
  const date = new Date(2026, 0, 2, 3, 4, 5);

  it("formats a sortable local timestamp", () => {
    expect(formatCaptureStamp(date)).toBe("20260102-030405");
  });

  it("builds a sanitized room-scoped filename", () => {
    expect(captureFilename("ab c/234", "snapshot", "png", date)).toBe(
      "nimbus-ABC234-snapshot-20260102-030405.png",
    );
    expect(captureFilename("abc234", "recording", "webm", date)).toBe(
      "nimbus-ABC234-recording-20260102-030405.webm",
    );
  });

  it("falls back to ROOM when the code has no safe characters", () => {
    expect(captureFilename("!!!", "snapshot", "png", date)).toBe(
      "nimbus-ROOM-snapshot-20260102-030405.png",
    );
  });
});

describe("captureErrorMessage", () => {
  it("maps browser cancellation and support errors to plain language", () => {
    expect(captureErrorMessage({ name: "NotAllowedError" })).toBe("Screen selection was cancelled.");
    expect(captureErrorMessage({ name: "AbortError" })).toBe("Screen selection was cancelled.");
    expect(captureErrorMessage({ name: "NotSupportedError" })).toBe(
      "Screen capture is not supported in this browser.",
    );
    expect(captureErrorMessage({ name: "NotFoundError" })).toBe(
      "No screen or tab was available to capture.",
    );
    expect(captureErrorMessage({ name: "FrameUnavailableError" })).toBe(
      "No screen frame was available. Try again.",
    );
  });

  it("uses a generic fallback for unknown failures", () => {
    expect(captureErrorMessage(new Error("boom"))).toBe("Could not capture the screen. Try again.");
    expect(captureErrorMessage(null)).toBe("Could not capture the screen. Try again.");
  });
});
