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
  idle: "idle",
  pull: "pull",
  win: "win",
  lose: "lose",
};

export function characterSrc(team: TeamSide, pose: CharacterPose = "idle"): string {
  const prefix = team === "A" ? "teamA" : "teamB";
  return `/tug_of_war_characters/png/${prefix}_${FILE[pose]}.png`;
}

export function avatarSrc(team: TeamSide): string {
  return `/tug_of_war_characters/png/${team === "A" ? "teamA" : "teamB"}_avatar.png`;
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
      src="/tug_of_war_characters/svg/rope.svg"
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
