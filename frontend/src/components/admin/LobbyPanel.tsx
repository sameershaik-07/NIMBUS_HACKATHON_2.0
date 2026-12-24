import { QRCodeSVG } from "qrcode.react";
import { QrCode, Users } from "lucide-react";
import type { GameType } from "../../../../shared/types";
import { TEAMS, Character, TeamAvatar } from "../art/Characters";

interface Props {
  code: string;
  gameType: GameType;
  joinUrl: string;
  playerCount: number;
  teamA: number;
  teamB: number;
  unbalanced: boolean;
  status: string;
  players?: string[];
}

export function LobbyPanel({
  code,
  gameType,
  joinUrl,
  playerCount,
  teamA,
  teamB,
  unbalanced,
  status,
  players = [],
}: Props) {
  return (
    <section className="lobby-panel">
      <div className="lobby-main">
        <div className="lobby-code-block">
          <p className="eyebrow">Room code</p>
          <div className="lobby-code" aria-label={`Room code ${code}`}>
            {code}
          </div>
          <p className="lobby-url">{joinUrl}</p>
        </div>
        <div className="lobby-qr">
          <QRCodeSVG
            className="lobby-qr-code"
            value={joinUrl}
            size={188}
            bgColor="transparent"
            fgColor="var(--ink)"
            aria-label={`QR code to join room ${code}`}
          />
          <span className="lobby-qr-caption">
            <QrCode size={14} aria-hidden="true" /> Scan to join
          </span>
        </div>
      </div>

      {gameType === "TUG_OF_WAR" ? (
        <div className="lobby-teams">
          <article className="lobby-team is-a">
            <header>
              <TeamAvatar team="A" size={44} />
              <div>
                <strong>{TEAMS.A.name}</strong>
                <span>{TEAMS.A.mascot} is ready</span>
              </div>
              <b>{teamA}</b>
            </header>
            <Character team="A" pose="idle" className="lobby-mascot" />
            <footer>{Math.max(0, 5 - teamA)} seats open</footer>
          </article>
          <article className="lobby-team is-b">
            <header>
              <TeamAvatar team="B" size={44} />
              <div>
                <strong>{TEAMS.B.name}</strong>
                <span>{TEAMS.B.mascot} is ready</span>
              </div>
              <b>{teamB}</b>
            </header>
            <Character team="B" pose="idle" className="lobby-mascot" />
            <footer>{Math.max(0, 5 - teamB)} seats open</footer>
          </article>
        </div>
      ) : (
        <div className="lobby-solo">
          <span className="lobby-solo-avatars" aria-hidden="true">
            <TeamAvatar team="A" size={48} />
            <TeamAvatar team="B" size={48} />
          </span>
          <div>
            <strong>Solo quiz</strong>
            <span>Everyone answers alone. Speed decides the board.</span>
          </div>
          <span className="lobby-solo-count">
            <Users size={14} aria-hidden="true" />
            {playerCount} seated
          </span>
          <Character team="A" pose="idle" className="lobby-solo-mascot" />
        </div>
      )}

      <div className="lobby-status">
        <div>
          <span className="lobby-status-label">Status</span>
          <strong>{status === "LOBBY" ? "Waiting for players" : status.replaceAll("_", " ").toLowerCase()}</strong>
        </div>
        <div>
          <span className="lobby-status-label">In the room</span>
          <strong>{playerCount}</strong>
        </div>
        <div>
          <span className="lobby-status-label">Players</span>
          <span className="lobby-names">{players.length ? players.join(" · ") : "Nobody yet — share the code."}</span>
        </div>
      </div>

      {unbalanced && (
        <p className="notice notice-gold" role="status">
          One side has at least two more players. Ask a friend to switch before you start.
        </p>
      )}
    </section>
  );
}
