import type { ReactNode } from "react";

export type TeamSide = "A" | "B";
export type CharacterPose = "idle" | "pull" | "win" | "lose";

export const TEAMS = {
  A: {
    side: "A" as const,
    name: "Red Team",
    short: "Red",
    mascot: "Rally",
    color: "var(--red)",
    deep: "var(--red-deep)",
    wash: "var(--red-wash)",
    className: "team-a",
  },
  B: {
    side: "B" as const,
    name: "Blue Team",
    short: "Blue",
    mascot: "Scout",
    color: "var(--blue)",
    deep: "var(--blue-deep)",
    wash: "var(--blue-wash)",
    className: "team-b",
  },
} as const;

const FILE: Record<CharacterPose, string> = {
  idle: "ready",
  pull: "pull",
  win: "win",
  lose: "slip",
};

/** Red art belongs to Team A (Rally), blue art to Team B (Scout). */
const ART_DIR: Record<TeamSide, string> = { A: "red", B: "blue" };

export function characterSrc(team: TeamSide, pose: CharacterPose = "idle"): string {
  return `/arena/${ART_DIR[team]}/${FILE[pose]}.webp`;
}

export function avatarSrc(team: TeamSide): string {
  return `/arena/${ART_DIR[team]}/avatar.webp`;
}

/** Owner-supplied finale art — quiz winner + team loss PNGs (design 2026-12-13). */
/* NOTE: the owner's upload names are swapped — the teamA file holds the blue (B) mascot. */
export const OWNER_QUIZ_WIN_SRC = "/teamA_6_win_card.webp";

export function ownerLossSrc(team: TeamSide): string {
  return team === "A" ? "/teamA_loss.png" : "/teamB_loss.png";
}

/** Quiz player winnerText is `${name} Wins! (${score} pts)` — extract the name (case-insensitive). */
export function parseQuizWinnerName(winnerText: string): string {
  return (winnerText.split(/\s+wins!\s*/i)[0] ?? "").trim();
}

/** Read the stored join nickname without ever throwing (private-mode storage may block). */
export function readStoredNickname(roomCode?: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    if (roomCode) {
      const perRoom = window.localStorage.getItem(`nimbus.${roomCode.toUpperCase()}.nickname`);
      if (perRoom) return perRoom;
    }
    return window.localStorage.getItem("nimbus.nickname");
  } catch {
    return null;
  }
}

/** Frontend-only personal-outcome check vs stored nickname; false when either side is empty. */
export function isQuizWinner(winnerText: string | undefined, nickname: string | null): boolean {
  const winner = parseQuizWinnerName(winnerText ?? "");
  const name = (nickname ?? "").trim();
  if (!winner || !name) return false;
  return winner.toLowerCase() === name.toLowerCase();
}

export function Character({
  team,
  pose = "idle",
  className = "",
  alt = "",
  eager = false,
}: {
  team: TeamSide;
  pose?: CharacterPose;
  className?: string;
  alt?: string;
  eager?: boolean;
}) {
  return (
    <img
      src={characterSrc(team, pose)}
      alt={alt}
      className={`character character-${team.toLowerCase()} ${className}`.trim()}
      draggable={false}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
    />
  );
}

export function TeamAvatar({
  team,
  size = 44,
  className = "",
}: {
  team: TeamSide;
  size?: number;
  className?: string;
}) {
  return (
    <img
      src={avatarSrc(team)}
      alt={`${TEAMS[team].name} mascot`}
      className={`team-avatar ${className}`.trim()}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      draggable={false}
    />
  );
}

export function TeamTag({ team, children }: { team: TeamSide; children?: ReactNode }) {
  return <span className={`team-tag team-tag-${team.toLowerCase()}`}>{children ?? TEAMS[team].name}</span>;
}

export function Rope({ className = "", alt = "" }: { className?: string; alt?: string }) {
  return (
    <svg
      viewBox="0 0 200 20"
      preserveAspectRatio="none"
      className={`rope-art ${className}`.trim()}
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
    >
      <line x1="2" y1="10" x2="198" y2="10" stroke="#3a2410" strokeWidth="9" strokeLinecap="round" opacity="0.9" />
      <line x1="2" y1="10" x2="198" y2="10" stroke="#7a5227" strokeWidth="6" strokeLinecap="round" />
      <line
        x1="2"
        y1="10"
        x2="198"
        y2="10"
        stroke="#caa25a"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray="9 5"
      />
      <line x1="2" y1="8.5" x2="198" y2="8.5" stroke="#f0d49a" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

export function TeamPickerCard({
  team,
  selected,
  count,
  disabled,
  onPick,
}: {
  team: TeamSide;
  selected: boolean;
  count?: number;
  disabled?: boolean;
  onPick: () => void;
}) {
  const meta = TEAMS[team];
  return (
    <button
      type="button"
      className={`team-pick ${meta.className} ${selected ? "is-picked" : ""}`}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onPick}
    >
      <span className="team-pick-avatar">
        <TeamAvatar team={team} size={52} />
      </span>
      <span className="team-pick-copy">
        <strong>{meta.name}</strong>
        <small>
          {meta.mascot}
          {typeof count === "number" ? ` · ${count} joined` : ""}
        </small>
      </span>
      <span className="team-pick-check" aria-hidden="true" />
    </button>
  );
}
