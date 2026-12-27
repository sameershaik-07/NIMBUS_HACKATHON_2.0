/**
 * NIMBUS Arena — shared contract (single source of truth).
 * Imported by BOTH backend (Lambda) and frontend (React).
 * Runtime validation via zod. Keep in sync — this file is the Hour-1 contract.
 */

import { z } from "zod";

// ---------------------------------------------------------------- constants
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
export const MAX_TEAM_SIZE = 5;
export const MIN_TEAM_SIZE = 1;
export const MAX_QUESTIONS = 200;
export const MAX_QUESTION_TEXT = 1000;
export const MAX_OPTION_TEXT = 300;
export const MAX_NICKNAME = 20;
export const TUG_POINTS_PER_CORRECT = 10;
export const QUIZ_BASE_POINTS = 500;
export const QUIZ_GRACE_MS = 500;
export const LEADERBOARD_EVENT_TOP_N = 50;
export const FULLSCREEN_WARNING_LIMIT = 3;

// ---------------------------------------------------------------- enums
export const GameTypeSchema = z.enum(["TUG_OF_WAR", "LIVE_QUIZ"]);
export type GameType = z.infer<typeof GameTypeSchema>;

export const GameStatusSchema = z.enum([
  "LOBBY",
  "ACTIVE",
  "QUESTION_RESULTS",
  "FINISHED",
]);
export type GameStatus = z.infer<typeof GameStatusSchema>;

export const TeamSchema = z.enum(["A", "B", "SOLO"]);
export type Team = z.infer<typeof TeamSchema>;

export const OptionKeySchema = z.enum(["A", "B", "C", "D"]);
export type OptionKey = z.infer<typeof OptionKeySchema>;

/** Host decision for Live Quiz players whose browser lacks the Fullscreen API. */
export const UnsupportedBrowserPolicySchema = z.enum(["ALLOW", "BLOCK"]);
export type UnsupportedBrowserPolicy = z.infer<typeof UnsupportedBrowserPolicySchema>;

// ---------------------------------------------------------------- questions
export const QuestionInputSchema = z.object({
  text: z.string().min(1).max(MAX_QUESTION_TEXT),
  options: z
    .object({
      A: z.string().min(1).max(MAX_OPTION_TEXT),
      B: z.string().min(1).max(MAX_OPTION_TEXT),
      C: z.string().min(1).max(MAX_OPTION_TEXT),
      D: z.string().min(1).max(MAX_OPTION_TEXT),
    })
    .strict(),
  correctOption: OptionKeySchema,
});
export type QuestionInput = z.infer<typeof QuestionInputSchema>;

export const QuestionBankSchema = z
  .array(QuestionInputSchema)
  .min(1)
  .max(MAX_QUESTIONS);
export type QuestionBank = z.infer<typeof QuestionBankSchema>;

/** Server-side stored question (has answer). NEVER send to players pre-lock. */
export interface ServerQuestion {
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
}

/** Sanitized question safe for player broadcast. */
export interface PublicQuestion {
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
}

export function toPublicQuestion(q: ServerQuestion): PublicQuestion {
  return { qId: q.qId, text: q.text, options: q.options };
}

// ---------------------------------------------------------------- REST: admin
export const CreateGameRequestSchema = z.object({
  gameType: GameTypeSchema,
  questions: QuestionBankSchema,
  timeLimitSec: z.number().int().min(10).max(600).optional(), // required for LIVE_QUIZ
  pointsPerQuestion: z.number().int().min(1).max(100).optional(), // default 10 for tug
  /** Live Quiz only: allow or block players whose browser cannot go fullscreen. */
  unsupportedBrowserPolicy: UnsupportedBrowserPolicySchema.optional(),
});
export type CreateGameRequest = z.infer<typeof CreateGameRequestSchema>;

export interface CreateGameResponse {
  gameId: string; // == room code
  roomCode: string;
  joinUrl: string; // e.g. https://<cdn>/join/ABC123
  gameType: GameType;
  questionCount: number;
}

// ---------------------------------------------------------------- REST: player
/** Header carrying the stable per-phone id for single-session enforcement. */
export const DEVICE_ID_HEADER = "x-device-id" as const;

export const JoinRequestSchema = z.object({
  roomCode: z
    .string()
    .trim()
    .toUpperCase()
    .length(ROOM_CODE_LENGTH)
    .regex(/^[A-Z2-9]+$/),
  nickname: z.string().trim().min(1).max(MAX_NICKNAME),
  team: z.enum(["A", "B"]).optional(), // required for TUG_OF_WAR
  deviceId: z.string().min(8).max(64),
  /** Reported by the join screen so BLOCK rooms can reject browsers without the Fullscreen API. */
  supportsFullscreen: z.boolean().optional(),
});
export type JoinRequest = z.infer<typeof JoinRequestSchema>;

export interface JoinResponse {
  playerId: string;
  playerToken: string; // base64url(gameId.playerId.secret)
  gameId: string;
  gameType: GameType;
  team: Team;
  snapshot: PlayerSnapshot;
  resumed?: boolean;
}

export const SubmitRequestSchema = z.object({
  qId: z.string().min(1).max(64),
  option: OptionKeySchema,
});
export type SubmitRequest = z.infer<typeof SubmitRequestSchema>;

export const LockRequestSchema = z.object({
  index: z.number().int().nonnegative(),
}).strict();
export type LockRequest = z.infer<typeof LockRequestSchema>;

export const FullscreenWarningRequestSchema = z.object({
  eventId: z.string().min(8).max(64),
}).strict();
export type FullscreenWarningRequest = z.infer<typeof FullscreenWarningRequestSchema>;

export interface FullscreenWarningResponse {
  warnings: number;
  remainingWarnings: number;
  excludedFromResults: boolean;
}

export interface SubmitResponse {
  accepted: boolean;
  duplicate?: boolean;
  correct?: boolean;
  points?: number;
  yourTotal?: number;
  seq: number;
}

export interface StartResponse {
  started: boolean;
  seq: number;
  index?: number;
  bank?: PublicQuestion[];
}

export interface NextResponse {
  index?: number;
  seq?: number;
  finished?: boolean;
}

export interface LockResponse {
  locked: boolean;
  already?: boolean;
  seq?: number;
  leaderboard?: LeaderboardEntry[];
}

export interface FinishResponse {
  finished: boolean;
  already?: boolean;
  raceLost?: boolean;
}

// ---------------------------------------------------------------- snapshots
export interface PlayerSnapshot {
  gameId: string;
  gameType: GameType;
  status: GameStatus;
  team: Team;
  score: number;
  totalTimeMs: number;
  answeredCount: number;
  questionCount: number;
  /** Tug: this player's shuffled order. Quiz: server order. */
  order: string[];
  /** Quiz only: currently active question (sanitized) + ms remaining. */
  activeQuestion?: PublicQuestion & {
    index: number;
    deadlineMs: number;
    remainingMs: number;
    timeLimitSec: number;
  };
  /** Tug of War only: full sanitized bank once the game is ACTIVE. */
  bank?: PublicQuestion[];
  /** Quiz only: the key for the question that just locked (safe post-lock). */
  lastReveal?: { qId: string; index: number; correctOption: OptionKey };
  /** Present once FINISHED so a polling client still gets the result. */
  finale?: { winnerText: string; winningTeam?: "A" | "B" };
  /** Live Quiz fullscreen enforcement state for this player. */
  fullscreenWarnings: number;
  excludedFromResults: boolean;
  /** Room-level policy for browsers that cannot enter fullscreen. */
  unsupportedBrowserPolicy: UnsupportedBrowserPolicy;
  seq: number;
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  name: string;
  score: number;
  totalTimeMs: number;
}

/**
 * Public pre-join room card. Deliberately contains no question text, answer
 * key, admin identity or player names — only what the join screen needs.
 */
export interface RoomInfo {
  gameId: string;
  gameType: GameType;
  status: GameStatus;
  questionCount: number;
  playerCount: number;
  teamACount: number;
  teamBCount: number;
  teamCap: number;
  /** True while the room still accepts players. */
  joinable: boolean;
  /** Live Quiz only: host choice for browsers without the Fullscreen API. */
  unsupportedBrowserPolicy: UnsupportedBrowserPolicy;
}

export interface AdminSnapshot {
  gameId: string;
  gameType: GameType;
  status: GameStatus;
  questionCount: number;
  currentQuestionIndex: number;
  timeLimitSec?: number;
  playerCount: number;
  playersFinished?: number;
  answeredThisQuestion?: number;
  teamA: { count: number; score: number; totalTimeMs: number };
  teamB: { count: number; score: number; totalTimeMs: number };
  ropeOffset?: number;
  leaderboard: LeaderboardEntry[];
  /** Live Quiz players excluded from results after 3 fullscreen warnings. */
  excludedPlayers: { playerId: string; name: string }[];
  unsupportedBrowserPolicy: UnsupportedBrowserPolicy;
  seq: number;
  /** Server deadline for the active quiz question (admin countdown). */
  questionDeadlineAt?: number;
  /** Current question for the admin header — includes the answer key (admin-only). */
  currentQuestion?: PublicQuestion & { correctOption: OptionKey };
}

// ---------------------------------------------------------------- events (server -> client, monotonic seq)
export interface EventEnvelope<T> {
  seq: number;
  ts: number;
  event: T;
}

export type PlayEvent =
  | { type: "GAME_STARTED"; gameType: GameType; questionCount: number }
  | {
      type: "QUESTION_PUSHED";
      qId: string;
      index: number;
      text: string;
      options: Record<OptionKey, string>;
      timeLimitSec: number;
      deadlineMs: number;
    }
  | { type: "QUESTION_LOCKED"; qId: string; index: number; correctOption: OptionKey }
  | {
      type: "GAME_OVER";
      winnerText: string;
      // tug only (team scores stay on the admin channel):
      winningTeam?: "A" | "B";
      ropeOffset?: number;
    }
  | {
      // Tug score sync for player phones. The live rope is rendered
      // admin-only (nimbus-rules / FR-105). Scores only — never answers.
      type: "ROPE_UPDATE";
      teamAScore: number;
      teamBScore: number;
      ropeOffset: number;
      lastScorerName: string;
    };

export type AdminEvent =
  | { type: "PLAYER_JOINED"; playerId: string; name: string; team: Team; playerCount: number; teamA: number; teamB: number; ip?: string }
  | {
      type: "ROPE_UPDATE";
      teamAScore: number;
      teamBScore: number;
      ropeOffset: number;
      lastScorerName: string;
      lastScorerTeam: "A" | "B";
    }
  | { type: "ANSWER_PROGRESS"; answered: number; total: number; qId?: string; index?: number }
  | { type: "LEADERBOARD_UPDATE"; leaderboard: LeaderboardEntry[]; qId?: string; index?: number }
  | {
      type: "GAME_OVER";
      winnerText: string;
      winningTeam?: "A" | "B";
      teamAScore?: number;
      teamBScore?: number;
      leaderboard?: LeaderboardEntry[];
    };

// ---------------------------------------------------------------- pure game math (unit-tested, no I/O)
/** Quiz speed scoring. elapsedMs measured from server arrival timestamp. */
export function quizPointsForAnswer(args: {
  correct: boolean;
  elapsedMs: number;
  timeLimitSec: number;
}): number {
  const { correct, elapsedMs, timeLimitSec } = args;
  if (!correct) return 0;
  if (elapsedMs > timeLimitSec * 1000 + QUIZ_GRACE_MS) return 0;
  const elapsedSec = elapsedMs / 1000;
  return QUIZ_BASE_POINTS + Math.max(0, Math.round(timeLimitSec - elapsedSec));
}

/** Rope offset in [-100, 100]. Positive = Team B pulling, negative = Team A.
 * Normalized by points per question so 1 correct answer always pulls 4 units. */
export function ropeOffset(teamAScore: number, teamBScore: number, pointsPerQuestion = 10): number {
  const perQ = pointsPerQuestion > 0 ? pointsPerQuestion : 10;
  const diff = teamBScore - teamAScore;
  const offset = (diff * 4) / perQ;
  return Math.max(-100, Math.min(100, offset));
}

/** Fisher-Yates shuffle with injectable RNG (crypto in prod, seeded in tests). */
export function shuffled<T>(arr: readonly T[], rand: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function rankPlayers(
  players: { playerId: string; name: string; score: number; totalTimeMs: number }[],
): LeaderboardEntry[] {
  return [...players]
    .sort((a, b) => b.score - a.score || a.totalTimeMs - b.totalTimeMs)
    .map((p, i) => ({ rank: i + 1, ...p }));
}

/** Quiz questions presented for a room state: ACTIVE shows up to the current
 *  index, QUESTION_RESULTS/FINISHED include the just-locked question. */
export function quizQuestionsPresented(status: GameStatus, currentQuestionIndex: number): number {
  if (currentQuestionIndex < 0) return 0;
  return status === "ACTIVE" ? currentQuestionIndex : currentQuestionIndex + 1;
}

export function isExcludedFromResults(fullscreenWarnings: number | undefined): boolean {
  return (fullscreenWarnings ?? 0) >= FULLSCREEN_WARNING_LIMIT;
}

/** Include timeout time for every presented quiz question a player missed.
 *  Players who used all fullscreen warnings are left out of the ranking. */
export function rankQuizPlayers<T extends {
  playerId: string;
  name: string;
  score: number;
  totalTimeMs: number;
  answeredCount: number;
  fullscreenWarnings?: number;
}>(players: readonly T[], questionsPresented: number, timeLimitSec: number): LeaderboardEntry[] {
  const timeoutMs = Math.max(0, timeLimitSec) * 1000;
  return rankPlayers(
    players
      .filter((player) => !isExcludedFromResults(player.fullscreenWarnings))
      .map((player) => ({
        playerId: player.playerId,
        name: player.name,
        score: player.score,
        totalTimeMs: player.totalTimeMs + Math.max(0, questionsPresented - player.answeredCount) * timeoutMs,
      })),
  );
}
