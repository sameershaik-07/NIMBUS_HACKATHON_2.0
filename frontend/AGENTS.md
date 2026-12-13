# Frontend — Agent Instructions

Scope: `frontend/` (React 18 + Vite SPA, hand-written CSS tokens). Root rules in `AGENTS.md` still apply.

## 1. Screens & state machines

| Route | Screen | States |
|---|---|---|
| `/` | Home | static landing → links to `/admin` + join-by-code box |
| `/join/:roomCode` | Join | `editing → joining → lobby` (tug: nickname + Team A/B picker with live counts) |
| `/play/:roomCode` | Player game | tug: `lobby → answering(i/n) → done`; quiz: `lobby → question(active, countdown) → locked(reveal) → … → final` |
| `/admin` | Admin home | `login → rooms → room lobby (QR + counts + unbalanced warning)` |
| `/admin/room/:id` | Admin arena | tug: rope + counters + winner animation; quiz: countdown + `Answered n/total` + leaderboard + Next/Reveal/Skip/Finish |

Player screens never import admin visuals. Rope/leaderboard-full components live under `components/admin/` and are
never referenced by `pages/Play*`.

## 2. Realtime client rules (`lib/events.ts`)

- Subscribe-only WebSocket (AppSync Events protocol): `connection_init → subscribe(/play/{id} or /admin/{id}) → data`.
- Flow: `GET /state` snapshot first → subscribe → apply only events with `seq > snapshot.seq` → re-`GET /state` on gap/reconnect.
- Countdown uses `deadlineMs − Date.now()` from the server event, never a client-side duration.
- Reconnect: exponential backoff + jitter; token from `localStorage` (`nimbus.<gameId>.token`); playable in < 2 s.
- API key (`VITE_EVENT_API_KEY`) subscribes to `/play/*` only. Admin JWT subscribes to `/admin/*`. Neither is ever used to publish.

## 3. Mobile & UI rules

- Mobile-first hand-written CSS; 360 px wide with no horizontal overflow; option buttons ≥48 px; one-handed play.
- Optimistic UI allowed for taps, but the server `SubmitResponse` is authoritative (render `correct/points/yourTotal` from it).
- Double-tap safe by construction (server idempotency) — still disable the button after the first tap per question.
- Admin projector layout targets 1280 px+; QR large enough to scan from 3 m; show join URL as fallback text.

## 4. Secrets & data hygiene

- Nothing secret in the bundle: only the subscribe-only API key + Cognito client id. Player token lives in `localStorage`, never in URLs after join.
- Never store or render `correctOption` from any pre-lock payload (types make it unrepresentable — keep it that way).
- Sanitize nicknames/bank text on render (React escapes by default; use no `dangerouslySetInnerHTML`).

## 5. Dev & mock

- `VITE_HTTP_API`, `VITE_EVENT_HTTP`, `VITE_EVENT_REALTIME`, `VITE_EVENT_API_KEY`, `VITE_COGNITO_*` come from SAM outputs (see `.env.example`).
- Local dev runs against the deployed stack: copy `.env.example` to `.env`, fill the values from `sam deploy` outputs, then `npm run dev` (the dev server proxies `/api` to `VITE_HTTP_API`). Host sign-in needs a real Cognito admin account; there is no offline or demo mode.
- CSV/JSON uploader parses + validates client-side with the shared `zod` schemas; files with any invalid row are rejected whole (no partial bank) and show field-level errors before upload.

## 6. Before every PR

- `npm run typecheck && npm run build` clean; no new `any`; no player import of `components/admin/*`.
- Walk the refresh-mid-question path on a real phone-sized viewport; confirm resume < 2 s with score intact.
