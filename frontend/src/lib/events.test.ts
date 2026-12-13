import { beforeEach, describe, expect, it, vi } from "vitest";

const config = vi.hoisted(() => ({
  EVENT_API_KEY: "da2-testkey",
  EVENT_HTTP: "example.appsync-api.ap-south-1.amazonaws.com",
  EVENT_REALTIME: "example.appsync-realtime-api.ap-south-1.amazonaws.com",
  isRealtimeConfigured: () => true,
}));
vi.mock("./config", () => config);

class FakeSocket {
  static instances: FakeSocket[] = [];
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (m: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  readyState = 1;

  constructor(public url: string, public protocols: string[]) {
    FakeSocket.instances.push(this);
  }
  send(msg: string): void {
    this.sent.push(msg);
  }
  close(): void {
    this.onclose?.();
  }
  emit(msg: unknown): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  messages(): Record<string, unknown>[] {
    return this.sent.map((s) => JSON.parse(s) as Record<string, unknown>);
  }
}
vi.stubGlobal("WebSocket", FakeSocket);

import { subscribe, type ChannelEvent } from "./events";

const GAME = "ABC234";

function setup() {
  const onEvent = vi.fn<(e: ChannelEvent) => void>();
  const onStatus = vi.fn<(s: string) => void>();
  const onGap = vi.fn<() => void>();
  const stop = subscribe({ channel: "play", gameId: GAME, fromSeq: 0, onEvent, onStatus, onGap });
  const sock = FakeSocket.instances[FakeSocket.instances.length - 1];
  return { onEvent, onStatus, onGap, stop, sock };
}

function envelope(seq: number) {
  return JSON.stringify({ seq, ts: 1000 + seq, event: { type: "QUESTION_LOCKED", qId: `q${seq}`, index: seq, correctOption: "A" } });
}

describe("AppSync Events subscribe client", () => {
  beforeEach(() => {
    FakeSocket.instances = [];
    vi.useFakeTimers();
  });

  it("waits for connection_ack before sending subscribe", () => {
    const { sock } = setup();
    sock.onopen?.();
    expect(sock.messages().map((m) => m.type)).toEqual(["connection_init"]);
    sock.emit({ type: "connection_ack", connectionTimeoutMs: 300000 });
    expect(sock.messages().map((m) => m.type)).toEqual(["connection_init", "subscribe"]);
  });

  it("delivers every stringified envelope in a data frame, in order", () => {
    const { sock, onEvent, onStatus } = setup();
    sock.onopen?.();
    sock.emit({ type: "connection_ack", connectionTimeoutMs: 300000 });
    const id = sock.messages()[1].id;
    sock.emit({ type: "subscribe_success", id });
    expect(onStatus).toHaveBeenCalledWith("live");
    sock.emit({ type: "data", id, event: [envelope(1), envelope(2)] });
    expect(onEvent.mock.calls.map(([e]) => [e.seq, (e.event as { qId?: string }).qId])).toEqual([[1, "q1"], [2, "q2"]]);
  });

  it("drops duplicate seqs and repairs a gap", () => {
    const { sock, onEvent, onGap } = setup();
    sock.onopen?.();
    sock.emit({ type: "connection_ack", connectionTimeoutMs: 300000 });
    const id = sock.messages()[1].id;
    sock.emit({ type: "data", id, event: [envelope(1)] });
    sock.emit({ type: "data", id, event: [envelope(1)] });
    expect(onEvent).toHaveBeenCalledTimes(1);
    sock.emit({ type: "data", id, event: [envelope(3)] });
    expect(onGap).toHaveBeenCalled();
    expect(onEvent).toHaveBeenCalledTimes(2);
  });

  it("treats subscribe_error/403 as fatal so polling takes over", () => {
    const { sock, onStatus } = setup();
    sock.onopen?.();
    sock.emit({ type: "connection_ack", connectionTimeoutMs: 300000 });
    const id = sock.messages()[1].id;
    sock.emit({ type: "subscribe_error", id, errors: [{ errorType: "UnauthorizedException", errorCode: 403 }] });
    expect(onStatus).toHaveBeenCalledWith("offline");
  });

  it("never sends a publish message", () => {
    const { sock } = setup();
    sock.onopen?.();
    sock.emit({ type: "connection_ack", connectionTimeoutMs: 300000 });
    expect(sock.messages().some((m) => m.type === "publish")).toBe(false);
  });
});
