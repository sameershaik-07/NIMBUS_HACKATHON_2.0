/**
 * Publish server->client broadcasts to AppSync Events over HTTPS (SigV4, IAM).
 * The Event API has NO handlers: Lambda is the only publisher (IAM-only publish).
 */
import { SignatureV4 } from "@smithy/signature-v4";
import { Sha256 } from "@aws-crypto/sha256-js";
import { defaultProvider } from "@aws-sdk/credential-provider-node";
import type { AdminEvent, PlayEvent } from "../../../shared/types.js";

const HTTP_DOMAIN = process.env.EVENT_HTTP_DOMAIN ?? ""; // e.g. xxx.appsync-api.ap-south-1.amazonaws.com
const REGION = process.env.AWS_REGION ?? "ap-south-1";

const signer = new SignatureV4({
  service: "appsync",
  region: REGION,
  credentials: defaultProvider(),
  sha256: Sha256,
});

async function postEvent(channel: string, events: string[]): Promise<void> {
  if (!HTTP_DOMAIN) {
    // Log only routing metadata. Event payloads can contain the post-lock
    // answer key (QUESTION_LOCKED); never print them, even on a misconfigured
    // deploy where publishing is skipped.
    if (process.env.NODE_ENV !== "test") {
      const type = events.length > 0 ? (JSON.parse(events[0]) as { event?: { type?: string } }).event?.type : undefined;
      console.log(`[events:skip] ${channel}${type ? ` ${type}` : ""}`);
    }
    return;
  }
  const url = new URL(`https://${HTTP_DOMAIN}/event`);
  const body = JSON.stringify({ channel, events });
  const req = await signer.sign({
    method: "POST",
    hostname: url.hostname,
    path: "/event",
    protocol: "https:",
    headers: { "content-type": "application/json", host: url.hostname },
    body,
  });
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = String(v);
  // A hung /event call must not consume the whole Lambda timeout after the
  // answer has already been committed. Publishing is best-effort by design.
  const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(1500) });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`AppSync publish failed ${res.status} ${text}`);
  }
}

export const playChannel = (gameId: string) => `/play/${gameId}`;
export const adminChannel = (gameId: string) => `/admin/${gameId}`;

/** Every broadcast event is wrapped with monotonic seq + ts. */
export async function publishPlay(gameId: string, seq: number, event: PlayEvent): Promise<void> {
  await postEvent(playChannel(gameId), [JSON.stringify({ seq, ts: Date.now(), event })]);
}

export async function publishAdmin(gameId: string, seq: number, event: AdminEvent): Promise<void> {
  await postEvent(adminChannel(gameId), [JSON.stringify({ seq, ts: Date.now(), event })]);
}
