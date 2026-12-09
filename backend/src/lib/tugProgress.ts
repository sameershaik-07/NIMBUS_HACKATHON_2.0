/**
 * Pure Tug-of-War progress rules.
 *
 * Tug has no per-question clock, so a player's total answer time is the sum of
 * the gaps between their accepted answers. The first gap must start when the
 * room becomes active — not when the player joined, otherwise lobby waiting
 * time silently decides the tie-breaker.
 */
export function tugElapsedMs(args: {
  now: number;
  startedAt: number | undefined;
  createdAt: number;
  lastStepAt: number;
  answeredCount: number;
}): number {
  const since = args.answeredCount === 0 ? (args.startedAt ?? args.createdAt) : args.lastStepAt;
  return Math.max(0, args.now - since);
}

/** A Tug player is finished only when every question has an accepted answer. */
export function tugPlayerFinished(answeredCount: number, questionCount: number): boolean {
  return questionCount > 0 && answeredCount >= questionCount;
}
