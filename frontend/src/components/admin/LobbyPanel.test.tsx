import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LobbyPanel } from "./LobbyPanel";

describe("LobbyPanel", () => {
  it("keeps the QR code and visible join URL but offers no copy button", () => {
    const html = renderToStaticMarkup(
      <LobbyPanel
        code="ABC234"
        gameType="LIVE_QUIZ"
        joinUrl="https://play.example.test/join/ABC234"
        playerCount={1}
        teamA={0}
        teamB={0}
        unbalanced={false}
        status="LOBBY"
      />,
    );

    expect(html).toContain("https://play.example.test/join/ABC234");
    expect(html).toContain("Scan to join");
    expect(html).not.toContain("Copy join link");
    expect(html).not.toContain("<button");
  });
});
