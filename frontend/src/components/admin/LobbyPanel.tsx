import { QRCodeSVG } from "qrcode.react";

interface Props {
  code: string;
  joinUrl: string;
  playerCount: number;
  teamA: number;
  teamB: number;
  unbalanced: boolean;
  status: string;
}

export function LobbyPanel({ code, joinUrl, playerCount, teamA, teamB, unbalanced, status }: Props) {
  return (
    <div className="card">
      <h2>Lobby · {code}</h2>
      <div className="lobby-grid">
        <div>
          <QRCodeSVG value={joinUrl} size={180} />
          <p className="join-url">{joinUrl}</p>
        </div>
        <div>
          <div className="kv">
            <span>Players</span>
            <span>{playerCount}</span>
          </div>
          <div className="kv">
            <span>
              <span className="team-a-tag">Heroes</span>
            </span>
            <span>{teamA}</span>
          </div>
          <div className="kv">
            <span>
              <span className="team-b-tag">Doom</span>
            </span>
            <span>{teamB}</span>
          </div>
          <div className="kv">
            <span>Status</span>
            <span>{status}</span>
          </div>
          {unbalanced && (
            <p role="alert">
              Teams look unbalanced — ask players to even out before Start.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
