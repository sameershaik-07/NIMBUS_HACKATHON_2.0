// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  installContentProtection,
  isBlockedShortcut,
  isEditableTarget,
} from "./contentProtection";

let cleanup: (() => void) | null = null;

function keydown(key: string, opts: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  document.body.innerHTML = `
    <p id="text">Secret question text</p>
    <img id="art" alt="" />
    <input id="answer" type="text" />
    <input id="check" type="checkbox" />
    <textarea id="notes"></textarea>
    <div id="edit" contenteditable="true">editable text</div>
    <button id="go" type="button">Go</button>
  `;
  cleanup = installContentProtection(document);
});

afterEach(() => {
  cleanup?.();
  cleanup = null;
});

describe("isEditableTarget", () => {
  it("accepts text inputs, textareas, and contenteditable elements", () => {
    expect(isEditableTarget(document.getElementById("answer"))).toBe(true);
    expect(isEditableTarget(document.getElementById("notes"))).toBe(true);
    expect(isEditableTarget(document.getElementById("edit"))).toBe(true);
  });

  it("rejects non-text inputs and ordinary page elements", () => {
    expect(isEditableTarget(document.getElementById("check"))).toBe(false);
    expect(isEditableTarget(document.getElementById("text"))).toBe(false);
    expect(isEditableTarget(document.getElementById("go"))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe("isBlockedShortcut", () => {
  it("blocks copy, cut, save, and print shortcuts", () => {
    for (const key of ["c", "x", "s", "p"]) {
      expect(isBlockedShortcut({ key, ctrlKey: true, metaKey: false, altKey: false }, false)).toBe(true);
      expect(isBlockedShortcut({ key: key.toUpperCase(), ctrlKey: false, metaKey: true, altKey: false }, true)).toBe(true);
    }
  });

  it("only blocks select-all outside editable fields", () => {
    expect(isBlockedShortcut({ key: "a", ctrlKey: true, metaKey: false, altKey: false }, false)).toBe(true);
    expect(isBlockedShortcut({ key: "a", ctrlKey: true, metaKey: false, altKey: false }, true)).toBe(false);
  });

  it("ignores unmodified keys, AltGr, and unrelated commands", () => {
    expect(isBlockedShortcut({ key: "c", ctrlKey: false, metaKey: false, altKey: false }, false)).toBe(false);
    expect(isBlockedShortcut({ key: "c", ctrlKey: true, metaKey: false, altKey: true }, false)).toBe(false);
    expect(isBlockedShortcut({ key: "v", ctrlKey: true, metaKey: false, altKey: false }, false)).toBe(false);
    expect(isBlockedShortcut({ key: "a", ctrlKey: false, metaKey: true, altKey: false }, true)).toBe(false);
  });
});

describe("installContentProtection", () => {
  it("blocks copy and cut events on both page text and form fields", () => {
    for (const id of ["text", "answer", "notes", "edit"]) {
      const copy = new Event("copy", { bubbles: true, cancelable: true });
      document.getElementById(id)!.dispatchEvent(copy);
      expect(copy.defaultPrevented, `copy on #${id}`).toBe(true);

      const cut = new Event("cut", { bubbles: true, cancelable: true });
      document.getElementById(id)!.dispatchEvent(cut);
      expect(cut.defaultPrevented, `cut on #${id}`).toBe(true);
    }
  });

  it("leaves paste available in form fields", () => {
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    document.getElementById("answer")!.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(false);
  });

  it("blocks the context menu on page content but allows it in editable fields", () => {
    const pageMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    document.getElementById("text")!.dispatchEvent(pageMenu);
    expect(pageMenu.defaultPrevented).toBe(true);

    for (const id of ["answer", "notes", "edit"]) {
      const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      document.getElementById(id)!.dispatchEvent(menu);
      expect(menu.defaultPrevented, `context menu on #${id}`).toBe(false);
    }
  });

  it("blocks dragging and text selection on non-editable content", () => {
    const drag = new Event("dragstart", { bubbles: true, cancelable: true });
    document.getElementById("art")!.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);

    const selectPage = new Event("selectstart", { bubbles: true, cancelable: true });
    document.getElementById("text")!.dispatchEvent(selectPage);
    expect(selectPage.defaultPrevented).toBe(true);

    const selectInput = new Event("selectstart", { bubbles: true, cancelable: true });
    document.getElementById("answer")!.dispatchEvent(selectInput);
    expect(selectInput.defaultPrevented).toBe(false);
  });

  it("blocks copy, cut, save, and print shortcuts everywhere and select-all only outside fields", () => {
    for (const key of ["c", "x", "s", "p"]) {
      expect(keydown(key, { ctrlKey: true }, document.getElementById("text")!).defaultPrevented).toBe(true);
      expect(keydown(key, { metaKey: true }, document.getElementById("answer")!).defaultPrevented).toBe(true);
    }

    expect(keydown("a", { ctrlKey: true }, document.body).defaultPrevented).toBe(true);
    expect(keydown("a", { ctrlKey: true }, document.getElementById("answer")!).defaultPrevented).toBe(false);
    expect(keydown("v", { ctrlKey: true }, document.getElementById("answer")!).defaultPrevented).toBe(false);
    expect(keydown("c").defaultPrevented).toBe(false);
  });

  it("removes every listener when uninstalled", () => {
    cleanup?.();
    cleanup = null;

    const copy = new Event("copy", { bubbles: true, cancelable: true });
    document.getElementById("text")!.dispatchEvent(copy);
    expect(copy.defaultPrevented).toBe(false);

    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    document.getElementById("text")!.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(false);

    expect(keydown("c", { ctrlKey: true }).defaultPrevented).toBe(false);
  });
});
