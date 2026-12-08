import { TugArena } from "./TugArena";

/** Player-side mini arena: same rope, read-only, fewer pixels. */
export function ArenaScene(props: { offset: number; scoreA: number; scoreB: number; winner: "A" | "B" | null; lastScorer: string }) {
  return (
    <div className="arena-mini">
      <TugArena {...props} />
    </div>
  );
}
