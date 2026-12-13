/** Runtime configuration shared by the API, realtime and health probes. */

const rawHttp = (import.meta.env.VITE_HTTP_API as string | undefined)?.trim() ?? "";
const rawEventHttp = (import.meta.env.VITE_EVENT_HTTP as string | undefined)?.trim() ?? "";
const rawRealtime = (import.meta.env.VITE_EVENT_REALTIME as string | undefined)?.trim() ?? "";
const rawKey = (import.meta.env.VITE_EVENT_API_KEY as string | undefined)?.trim() ?? "";

/**
 * In dev the SPA talks to `/api`, which Vite proxies to the stack in `.env`.
 * That keeps localhost working without widening the deployed CORS allow-list
 * (the stack also permits localhost explicitly after the integration deploy).
 */
export const HTTP_BASE = import.meta.env.DEV ? "/api" : rawHttp.replace(/\/$/, "");

export const EVENT_HTTP = rawEventHttp.replace(/^https?:\/\//, "").replace(/\/$/, "");
export const EVENT_REALTIME = rawRealtime.replace(/^wss?:\/\//, "").replace(/\/$/, "");
export const EVENT_API_KEY = rawKey;
export const COGNITO_REGION = (import.meta.env.VITE_COGNITO_REGION as string | undefined) ?? "ap-south-1";
export const COGNITO_CLIENT_ID = (import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined) ?? "";

export function isHttpConfigured(): boolean {
  return HTTP_BASE.length > 0;
}

/**
 * Endpoints only. Authorisation is per channel: the API key subscribes to
 * /play/*, a Cognito JWT subscribes to /admin/*. Requiring the *player* key
 * here would disable the admin socket whenever it is rotated or absent.
 */
export function isRealtimeConfigured(): boolean {
  return EVENT_HTTP.length > 0 && EVENT_REALTIME.length > 0;
}

export function isCognitoConfigured(): boolean {
  return COGNITO_CLIENT_ID.length > 0;
}
