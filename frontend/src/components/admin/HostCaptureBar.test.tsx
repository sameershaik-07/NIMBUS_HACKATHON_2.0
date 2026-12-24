// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostCaptureBar } from "./HostCaptureBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.includes(text),
  );
  if (!button) throw new Error(`No button containing "${text}"`);
  return button;
}

function setDisplayCapture(getDisplayMedia: (() => Promise<MediaStream>) | undefined) {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: getDisplayMedia ? { getDisplayMedia } : undefined,
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  setDisplayCapture(undefined);
  vi.stubGlobal("MediaRecorder", undefined);
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => "blob:nimbus-test"),
    revokeObjectURL: vi.fn(),
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  delete (navigator as { mediaDevices?: unknown }).mediaDevices;
});

describe("HostCaptureBar", () => {
  it("shows disabled controls with a support hint when screen capture is unavailable", () => {
    act(() => root.render(<HostCaptureBar roomCode="ABC234" />));

    expect(buttonByText("Capture PNG").disabled).toBe(true);
    expect(buttonByText("Record screen").disabled).toBe(true);
    expect(container.textContent).toContain("not supported in this browser");
  });

  it("enables Capture PNG when display capture exists but disables Record without MediaRecorder", () => {
    setDisplayCapture(vi.fn(async () => ({}) as MediaStream));
    act(() => root.render(<HostCaptureBar roomCode="ABC234" />));

    expect(buttonByText("Capture PNG").disabled).toBe(false);
    expect(buttonByText("Record screen").disabled).toBe(true);
  });

  it("reports a cancelled screen picker without throwing", async () => {
    const getDisplayMedia = vi.fn(async () => {
      throw Object.assign(new Error("cancelled"), { name: "NotAllowedError" });
    });
    setDisplayCapture(getDisplayMedia);
    act(() => root.render(<HostCaptureBar roomCode="ABC234" />));

    await act(async () => {
      buttonByText("Capture PNG").click();
    });

    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Screen selection was cancelled.");
    expect(buttonByText("Capture PNG").disabled).toBe(false);
  });

  it("records a selected stream, stops on click, downloads the file, and stops tracks", async () => {
    const track = {
      addEventListener: vi.fn(),
      stop: vi.fn(),
    };
    const stream = {
      getVideoTracks: () => [track],
      getTracks: () => [track],
    } as unknown as MediaStream;
    setDisplayCapture(vi.fn(async () => stream));

    class FakeMediaRecorder {
      static isTypeSupported = (type: string) => type === "video/webm;codecs=vp9";
      state: RecordingState = "inactive";
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public stream: MediaStream, public options: MediaRecorderOptions) {}
      start(): void {
        this.state = "recording";
      }
      stop(): void {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["video"], { type: "video/webm" }) } as BlobEvent);
        this.onstop?.();
      }
    }
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);

    const clickedDownloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push(this.download);
    });

    act(() => root.render(<HostCaptureBar roomCode="ABC234" />));

    await act(async () => {
      buttonByText("Record screen").click();
    });

    expect(container.textContent).toContain("Stop recording");
    expect(track.addEventListener).toHaveBeenCalledWith("ended", expect.any(Function), { once: true });

    await act(async () => {
      buttonByText("Stop recording").click();
    });

    expect(track.stop).toHaveBeenCalled();
    expect(clickedDownloads).toHaveLength(1);
    expect(clickedDownloads[0]).toMatch(/^nimbus-ABC234-recording-\d{8}-\d{6}\.webm$/);
    expect(container.textContent).toContain("Record screen");
    expect(container.textContent).not.toContain("Stop recording");
  });
});
