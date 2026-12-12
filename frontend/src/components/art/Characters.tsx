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
    <img
      src="/arena/rope.webp"
      alt={alt}
      className={`rope-art ${className}`.trim()}
      draggable={false}
      aria-hidden={alt ? undefined : true}
    />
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
