# Host QR on Mobile — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the host lobby QR render on phones and narrow windows (≥360 px) and stop the “Scan to join” icon from being scaled to QR size.

**Architecture:** One component change (name the QR SVG) plus two CSS rule changes in the existing responsive blocks: scope the 128 px sizing to the QR SVG only, and delete the `display: none` rule that hides the card at ≤440 px. No new dependencies, no API or data changes.

**Tech Stack:** React 18, Vite, `qrcode.react` 3.2, `lucide-react`, plain CSS in `frontend/src/styles/app.css`.

**Spec:** `docs/PRD.md` FR-02 (room creation yields a QR that scans to the join URL) and `frontend/AGENTS.md` §3 (360 px wide, no horizontal overflow, QR large enough to scan).

## Global Constraints

- Host QR is visible in the `LOBBY` state at every width ≥360 px.
- No horizontal overflow at 360 px.
- QR SVG is 188 px above 760 px and 128 px at ≤760 px.
- Caption icon stays 14 px at every width.
- No new dependencies; `npm run typecheck && npm run build` clean.
- Only `components/admin/` and `styles/app.css` change; player screens and payloads are untouched.

## Review Focus

- The 440/441 px boundary: both widths must show the QR.
- 360 px: no horizontal scroll and the copy button remains tappable.
- The caption icon must not inherit the QR size.
- Desktop projector ≥1280 px: QR stays 188 px and the lobby card is unchanged.
- Short landscape phone (844×390): card is not clipped (`.lobby-panel` has `overflow: hidden`).

---

### Task 1: Scope the QR size rule and unhide the card

**Files:**
- Modify: `frontend/src/components/admin/LobbyPanel.tsx:57-63`
- Modify: `frontend/src/styles/app.css:4849` (`.lobby-qr svg` inside `@media (max-width: 760px)`)
- Modify: `frontend/src/styles/app.css:5074` (`.lobby-qr { display: none; }` inside `@media (max-width: 440px)`)

**Interfaces:**
- Produces: `QRCodeSVG` with `className="lobby-qr-code"`; CSS rule `.lobby-qr-code { width: 128px; height: 128px; }` inside the ≤760 px block.

- [ ] **Step 1: Reproduce the regression in a browser**

Run the frontend (`cd frontend && npm run dev`) and open the demo console, then create a room. In a 390×844 viewport assert:

```js
const qr = document.querySelector('.lobby-qr');
getComputedStyle(qr).display; // "none"
qr.getBoundingClientRect().height; // 0
```

Resize to 441×844 and assert `display: "flex"`, then assert both SVGs inside `.lobby-qr` are 128 px wide (the QR and the caption icon). This proves the hide rule and the over-broad selector.

- [ ] **Step 2: Name the QR SVG**

In `LobbyPanel.tsx`, add `className="lobby-qr-code"` to `QRCodeSVG` (keep `value`, `size`, `bgColor`, `fgColor`, and `aria-label` unchanged).

- [ ] **Step 3: Scope the responsive size rule**

In `app.css` inside `@media (max-width: 760px)`, replace `.lobby-qr svg` with `.lobby-qr-code` so the 128 px rule stops matching the `lucide` caption icon.

- [ ] **Step 4: Remove the hide rule**

Delete the `.lobby-qr { display: none; }` block from `@media (max-width: 440px)` at `app.css:5074-5076`. Leave the ≤760 px `align-self`/`margin-top` rule intact.

- [ ] **Step 5: Verify the width matrix**

At 360, 390, 440, 441, 520, 760, and 1280 px assert:

```js
const qr = document.querySelector('.lobby-qr');
getComputedStyle(qr).display; // "flex"
qr.querySelector('.lobby-qr-code').getBoundingClientRect().width; // 128 (≤760) or 188 (>760)
qr.querySelector('.lobby-qr-caption svg').getBoundingClientRect().width; // 14
document.documentElement.scrollWidth === innerWidth; // true
```

At 844×390 assert the card is fully rendered and the page has no horizontal scroll. Scan the 390 px QR once with a phone camera; it must open `<origin>/join/<CODE>`.

- [ ] **Step 6: Run the frontend gates**

Run: `cd frontend && npm run typecheck && npm run build`
Expected: both commands exit 0.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/admin/LobbyPanel.tsx frontend/src/styles/app.css
git commit -m "fix: show host join QR on mobile and scope its sizing"
```

### Task 2: Record the fix in the tracker

**Files:**
- Modify: `Status.md` (verification log)

- [ ] **Step 1: Add the verification row**

Add a row dated `2026-12-13` naming the two root causes (`display: none` at ≤440 px and `.lobby-qr svg` matching the caption icon), the widths checked, the phone scan result, and the typecheck/build result.

- [ ] **Step 2: Commit**

```bash
git add Status.md
git commit -m "docs: record mobile host QR fix"
```

---

## Pre-flight notes

- Branch is based on `origin/main` at `72e1a20`; local `main` was fast-forwarded to the same commit.
- This branch also fixes the failing `deploy-frontend` workflow: the invalidation step now reads the stack's `SiteDistributionId` output instead of the `SiteCDN` domain.
- The primary working tree has unrelated deleted/untracked art assets; this clean worktree contains only the changes listed in each task.
