/**
 * Best-effort clipboard/selection friction for the whole app.
 *
 * This is a UI deterrent, not a security boundary: browser menus, DevTools,
 * cached HTML, and OS capture tools are outside the page's control. Keep it
 * lightweight and leave typing, selection for editing, and paste in inputs
 * untouched so forms remain usable.
 */

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

const ALWAYS_BLOCKED_SHORTCUTS = new Set(["c", "x", "s", "p"]);

export interface ShortcutLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const candidate = target as {
    tagName?: unknown;
    type?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
  };
  if (candidate.isContentEditable === true) return true;
  const contentEditable = candidate.getAttribute?.("contenteditable");
  if (contentEditable !== null && contentEditable !== undefined && contentEditable.toLowerCase() !== "false") {
    return true;
  }

  const tag = typeof candidate.tagName === "string" ? candidate.tagName.toUpperCase() : "";
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;

  const type = typeof candidate.type === "string" ? candidate.type.toLowerCase() : "text";
  return !NON_TEXT_INPUT_TYPES.has(type);
}

export function isBlockedShortcut(event: ShortcutLike, editable: boolean): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  const key = event.key.toLowerCase();
  if (ALWAYS_BLOCKED_SHORTCUTS.has(key)) return true;
  // Select-all stays available while editing an input so replacing text works;
  // copying the selected text is still blocked by the copy handler.
  return key === "a" && !editable;
}

export function installContentProtection(doc: Document = document): () => void {
  const stopClipboard = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const blockContextMenu = (event: Event): void => {
    // Inputs keep their native context menu so paste and spellcheck still work.
    // Copy/cut from those menus are blocked by the copy/cut listeners above.
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const blockPageSelection = (event: Event): void => {
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
  };

  const blockDrag = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const blockShortcut = (event: KeyboardEvent): void => {
    if (!isBlockedShortcut(event, isEditableTarget(event.target))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  doc.addEventListener("copy", stopClipboard, true);
  doc.addEventListener("cut", stopClipboard, true);
  doc.addEventListener("contextmenu", blockContextMenu, true);
  doc.addEventListener("selectstart", blockPageSelection, true);
  doc.addEventListener("dragstart", blockDrag, true);
  doc.addEventListener("keydown", blockShortcut, true);

  return () => {
    doc.removeEventListener("copy", stopClipboard, true);
    doc.removeEventListener("cut", stopClipboard, true);
    doc.removeEventListener("contextmenu", blockContextMenu, true);
    doc.removeEventListener("selectstart", blockPageSelection, true);
    doc.removeEventListener("dragstart", blockDrag, true);
    doc.removeEventListener("keydown", blockShortcut, true);
  };
}
