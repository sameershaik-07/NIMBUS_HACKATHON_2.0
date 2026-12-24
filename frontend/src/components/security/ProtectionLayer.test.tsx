// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProtectionLayer } from "./ProtectionLayer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let visibility: DocumentVisibilityState = "visible";

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function mount(pathname: string) {
  act(() => {
    root.render(
      <MemoryRouter initialEntries={[pathname]}>
        <ProtectionLayer />
      </MemoryRouter>,
    );
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  sessionStorage.clear();
});

describe("ProtectionLayer", () => {
  it("renders a repeated aria-hidden watermark with the player's room and nickname", () => {
    localStorage.setItem("nimbus.ABC234.nickname", "Ravi");
    mount("/play/ABC234");

    const watermark = container.querySelector(".nimbus-watermark");
    expect(watermark).not.toBeNull();
    expect(watermark?.getAttribute("aria-hidden")).toBe("true");
    const cells = watermark?.querySelectorAll("span") ?? [];
    expect(cells.length).toBe(12);
    expect(cells[0]?.textContent).toContain("PLAYER · ABC234 · Ravi");
    expect(document.documentElement.classList.contains("nimbus-no-print")).toBe(true);
  });

  it("keeps host routes free of watermark, privacy shield, and print blocking", () => {
    localStorage.setItem("nimbus.nickname", "Ravi");
    mount("/admin/room/ABC234");

    expect(container.querySelector(".nimbus-watermark")).toBeNull();
    expect(document.documentElement.classList.contains("nimbus-no-print")).toBe(false);

    setVisibility("hidden");
    expect(container.querySelector(".nimbus-privacy-shield")).toBeNull();
    setVisibility("visible");
  });

  it("shows the privacy shield when a player tab becomes hidden and removes it on return", () => {
    mount("/join/ABC234");
    expect(container.querySelector(".nimbus-privacy-shield")).toBeNull();

    setVisibility("hidden");
    const shield = container.querySelector(".nimbus-privacy-shield");
    expect(shield).not.toBeNull();
    expect(shield?.textContent).toContain("Session hidden");

    setVisibility("visible");
    expect(container.querySelector(".nimbus-privacy-shield")).toBeNull();
  });

  it("installs copy/context-menu guards while mounted and removes them on unmount", () => {
    mount("/");
    const secret = document.createElement("p");
    secret.textContent = "Secret";
    document.body.appendChild(secret);

    const copy = new Event("copy", { bubbles: true, cancelable: true });
    secret.dispatchEvent(copy);
    expect(copy.defaultPrevented).toBe(true);

    act(() => root.unmount());
    const afterUnmount = new Event("copy", { bubbles: true, cancelable: true });
    secret.dispatchEvent(afterUnmount);
    expect(afterUnmount.defaultPrevented).toBe(false);
    secret.remove();

    // Re-create a root so afterEach cleanup can unmount harmlessly.
    root = createRoot(container);
  });
});
