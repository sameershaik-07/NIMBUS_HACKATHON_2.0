import type {
  AdminEvent,
  AdminSnapshot,
  CreateGameResponse,
  GameType,
  JoinResponse,
  OptionKey,
  PlayEvent,
  PlayerSnapshot,
  SubmitResponse,
} from "../../../shared/types";
import {
  MAX_TEAM_SIZE,
  quizPointsForAnswer,
  rankPlayers,
  rankQuizPlayers,
  ropeOffset,
} from "../../../shared/types";

/**
 * Cross-tab offline arena used by Demo mode.
 *
 * State lives in localStorage (shared by every tab on the origin) and live
 * deltas travel over BroadcastChannel. That makes the same admin/player split
 * work on one laptop, which the previous in-memory mock could not do.
 * Game rules mirror shared/types.ts; production always uses the AWS API.
 */

type MockStatus = "LOBBY" | "ACTIVE" | "QUESTION_RESULTS" | "FINISHED";

interface MockQuestion {
  qId: string;
  text: string;
  options: Record<OptionKey, string>;
  correctOption: OptionKey;
}

interface MockPlayer {
  playerId: string;
  name: string;
  team: "A" | "B" | "SOLO";
  score: number;
  totalTimeMs: number;
  order: string[];
  answers: Record<string, { option: OptionKey; correct: boolean; points: number }>;
  lastStepAt: number;
}

interface MockRoom {
  gameId: string;
  gameType: GameType;
  questions: MockQuestion[];
  timeLimitSec: number;
  pointsPerQuestion: number;
  status: MockStatus;
  index: number;
  startedAt: number;
  questionStartedAt: number;
  deadlineMs: number;
  players: MockPlayer[];
  seq: number;
  createdAt: number;
}

type MockState = Record<string, MockRoom>;
type Channel = "play" | "admin";

const STORE_KEY = "nimbus.demo.rooms.v2";
const CHANNEL_KEY = "nimbus.demo.events.v2";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const bus = new Map<string, Set<(seq: number, e: PlayEvent | AdminEvent) => void>>();
const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL_KEY) : null;

interface WireEvent {
  channel: string;
  seq: number;
  event: PlayEvent | AdminEvent;
}

function isWireEvent(value: unknown): value is WireEvent {
  if (typeof value !== "object" || value === null) return false;
  const w = value as { channel?: unknown; seq?: unknown; event?: unknown };
  return typeof w.channel === "string" && typeof w.seq === "number" && typeof w.event === "object" && w.event !== null;
}

if (bc) {
  bc.onmessage = (message: MessageEvent<unknown>) => {
    const data = message.data;
    if (!isWireEvent(data)) return;
    bus.get(data.channel)?.forEach((h) => h(data.seq, data.event));
  };
}

function readState(): MockState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const state = parsed as MockState;
    const now = Date.now();
    let changed = false;
    for (const code of Object.keys(state)) {
      if (!state[code] || now - state[code].createdAt > MAX_AGE_MS) {
        delete state[code];
        changed = true;
      }
    }
    if (changed) writeState(state);
    return state;
  } catch {
    return {};
  }
}

function writeState(state: MockState): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* Demo is best-effort if storage is unavailable. */
  }
}

function saveRoom(room: MockRoom): void {
  const state = readState();
  state[room.gameId] = room;
  writeState(state);
}

function getRoom(code: string): MockRoom {
  const gameId = code.toUpperCase();
  const room = readState()[gameId];
  if (!room) throw new Error("Room not found — check the six-character code.");
  return room;
}

function channelName(channel: Channel, room: MockRoom): string {
  return `/${channel}/${room.gameId}`;
}

function publish(room: MockRoom, events: { channel: Channel; event: PlayEvent | AdminEvent }[]): number {
  room.seq += 1;
  saveRoom(room);
  for (const item of events) {
    const channel = channelName(item.channel, room);
    const wire: WireEvent = { channel, seq: room.seq, event: item.event };
    bc?.postMessage(wire);
    bus.get(channel)?.forEach((handler) => handler(room.seq, item.event));
  }
  return room.seq;
}

function roomCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

function playerId(): string {
  return `p-${Math.random().toString(36).slice(2, 10)}`;
}

function qIdFor(index: number): string {
  return `q${index + 1}`;
}

function publicQuestion(question: MockQuestion): Omit<MockQuestion, "correctOption"> {
  return { qId: question.qId, text: question.text, options: question.options };
}

function teamScores(room: MockRoom): { a: number; b: number; aTime: number; bTime: number } {
  const aPlayers = room.players.filter((p) => p.team === "A");
  const bPlayers = room.players.filter((p) => p.team === "B");
  return {
    a: aPlayers.reduce((sum, p) => sum + p.score, 0),
    b: bPlayers.reduce((sum, p) => sum + p.score, 0),
    aTime: aPlayers.reduce((sum, p) => sum + p.totalTimeMs, 0),
    bTime: bPlayers.reduce((sum, p) => sum + p.totalTimeMs, 0),
  };
}

function leaderboard(room: MockRoom) {
  const rows = room.players.map((p) => ({
    playerId: p.playerId,
    name: p.name,
    score: p.score,
    totalTimeMs: p.totalTimeMs,
    answeredCount: Object.keys(p.answers).length,
  }));
  if (room.gameType === "TUG_OF_WAR") return rankPlayers(rows);
  const presented =
    room.status === "LOBBY"
      ? 0
      : room.status === "FINISHED"
        ? room.questions.length
        : room.index + 1;
  return rankQuizPlayers(rows, presented, room.timeLimitSec);
}

function finaleFor(room: MockRoom): PlayerSnapshot["finale"] {
  if (room.status !== "FINISHED") return undefined;
  if (room.gameType === "TUG_OF_WAR") {
    const scores = teamScores(room);
    const winningTeam: "A" | "B" =
      scores.a !== scores.b
        ? scores.a > scores.b
          ? "A"
          : "B"
        : scores.aTime <= scores.bTime
          ? "A"
          : "B";
    return {
      winnerText: `Team ${winningTeam} Wins! (${winningTeam === "A" ? scores.a : scores.b} pts)`,
      winningTeam,
    };
  }
  const top = leaderboard(room)[0];
  return { winnerText: top ? `${top.name} Wins! (${top.score} pts)` : "Game over" };
}

function snapshotFor(room: MockRoom, player: MockPlayer): PlayerSnapshot {
  const activeQuestion =
    room.gameType === "LIVE_QUIZ" && room.status === "ACTIVE" && room.index >= 0
      ? room.questions[room.index]
      : undefined;
  const lockedQuestion =
    room.gameType === "LIVE_QUIZ" && room.status === "QUESTION_RESULTS" && room.index >= 0
      ? room.questions[room.index]
      : undefined;
  const finale = finaleFor(room);
  return {
    gameId: room.gameId,
    gameType: room.gameType,
    status: room.status,
    team: player.team,
    score: player.score,
    totalTimeMs: player.totalTimeMs,
    answeredCount: Object.keys(player.answers).length,
    questionCount: room.questions.length,
    order: room.gameType === "TUG_OF_WAR" && room.status === "LOBBY" ? [] : player.order,
    ...(activeQuestion
      ? {
          activeQuestion: {
            ...publicQuestion(activeQuestion),
            index: room.index,
            deadlineMs: room.deadlineMs,
            remainingMs: Math.max(0, room.deadlineMs - Date.now()),
            timeLimitSec: room.timeLimitSec,
          },
        }
      : {}),
    ...(lockedQuestion
      ? {
          lastReveal: {
            qId: lockedQuestion.qId,
            index: room.index,
            correctOption: lockedQuestion.correctOption,
          },
        }
      : {}),
    ...(room.gameType === "TUG_OF_WAR" && room.status !== "LOBBY"
      ? { bank: room.questions.map(publicQuestion) }
      : {}),
    ...(finale ? { finale } : {}),
    seq: room.seq,
  };
}

function emitProgress(room: MockRoom): void {
  if (room.gameType !== "LIVE_QUIZ" || room.index < 0) return;
  const q = room.questions[room.index];
  if (!q) return;
  const answered = room.players.filter((p) => p.answers[q.qId]).length;
  publish(room, [
    {
      channel: "admin",
      event: { type: "ANSWER_PROGRESS", answered, total: room.players.length, qId: q.qId, index: room.index },
    },
  ]);
}

function finish(room: MockRoom): void {
  if (room.status === "FINISHED") return;
  room.status = "FINISHED";
  saveRoom(room);
  const board = leaderboard(room);
  if (room.gameType === "TUG_OF_WAR") {
    const scores = teamScores(room);
    const winningTeam: "A" | "B" = scores.a === scores.b ? (scores.aTime <= scores.bTime ? "A" : "B") : scores.a > scores.b ? "A" : "B";
    const winnerText = `Team ${winningTeam} Wins! (${winningTeam === "A" ? scores.a : scores.b} pts)`;
    publish(room, [
      {
        channel: "play",
        event: {
          type: "GAME_OVER",
          winnerText,
          winningTeam,
          ropeOffset: ropeOffset(scores.a, scores.b, room.pointsPerQuestion),
        },
      },
      {
        channel: "admin",
        event: {
          type: "GAME_OVER",
          winnerText,
          winningTeam,
          teamAScore: scores.a,
          teamBScore: scores.b,
          leaderboard: board,
        },
      },
    ]);
    return;
  }

  const top = board[0];
  const winnerText = top ? `${top.name} takes the crown with ${top.score} points!` : "Quiz complete!";
  publish(room, [
    { channel: "play", event: { type: "GAME_OVER", winnerText } },
    { channel: "admin", event: { type: "GAME_OVER", winnerText, leaderboard: board } },
  ]);
}

function maybeAutoFinishTug(room: MockRoom): void {
  if (room.gameType !== "TUG_OF_WAR" || room.status !== "ACTIVE") return;
  const allDone = room.players.every((p) => Object.keys(p.answers).length >= room.questions.length);
  if (allDone && room.players.length > 0) finish(room);
}

function lockQuestion(room: MockRoom, index: number): boolean {
  if (room.gameType !== "LIVE_QUIZ" || room.status !== "ACTIVE" || index !== room.index) return false;
  const q = room.questions[index];
  if (!q) return false;
  room.status = "QUESTION_RESULTS";
  const board = leaderboard(room);
  publish(room, [
    {
      channel: "play",
      event: { type: "QUESTION_LOCKED", qId: q.qId, index, correctOption: q.correctOption },
    },
    {
      channel: "admin",
      event: { type: "LEADERBOARD_UPDATE", leaderboard: board, qId: q.qId, index },
    },
  ]);
  return true;
}

export function mockSubscribe(
  channel: Channel,
  gameId: string,
  fromSeq: number,
  onEvent: (seq: number, e: PlayEvent | AdminEvent) => void,
): () => void {
  void fromSeq;
  const name = `/${channel}/${gameId.toUpperCase()}`;
  if (!bus.has(name)) bus.set(name, new Set());
  bus.get(name)!.add(onEvent);
  return () => {
    bus.get(name)?.delete(onEvent);
  };
}

export const mockApi = {
  createRoom(args: {
    gameType: GameType;
    questions: { text: string; options: Record<OptionKey, string>; correctOption: OptionKey }[];
    timeLimitSec?: number;
    pointsPerQuestion?: number;
  }): CreateGameResponse {
    if (args.questions.length === 0) throw new Error("Add at least one question.");
    const code = roomCode();
    const room: MockRoom = {
      gameId: code,
      gameType: args.gameType,
      questions: args.questions.map((q, index) => ({ ...q, qId: qIdFor(index) })),
      timeLimitSec: args.timeLimitSec ?? 60,
      pointsPerQuestion: args.pointsPerQuestion ?? 10,
      status: "LOBBY",
      index: -1,
      startedAt: 0,
      questionStartedAt: 0,
      deadlineMs: 0,
      players: [],
      seq: 0,
      createdAt: Date.now(),
    };
    saveRoom(room);
    return {
      gameId: code,
      roomCode: code,
      joinUrl: `${window.location.origin}/join/${code}`,
      gameType: room.gameType,
      questionCount: room.questions.length,
    };
  },

  roomInfo(code: string) {
    const room = getRoom(code);
    return {
      gameId: room.gameId,
      gameType: room.gameType,
      status: room.status,
      questionCount: room.questions.length,
      playerCount: room.players.length,
      teamACount: room.players.filter((p) => p.team === "A").length,
      teamBCount: room.players.filter((p) => p.team === "B").length,
      teamCap: MAX_TEAM_SIZE,
      joinable: room.status === "LOBBY",
    };
  },

  /** Demo-only: fill the room so one laptop can run a complete game. */
  addBots(code: string): void {
    const room = getRoom(code);
    if (room.status !== "LOBBY") throw new Error("The room has already started.");
    const botNames = ["Maya", "Ishaan", "Zoya", "Kabir", "Anika", "Rohan"];
    const wanted = room.gameType === "TUG_OF_WAR" ? 4 : 3;
    for (let i = 0; i < wanted; i++) {
      const team = room.gameType === "TUG_OF_WAR" ? (i % 2 === 0 ? "A" : "B") : "SOLO";
      const name = botNames[i % botNames.length];
      room.players.push({
        playerId: `bot-${room.gameId}-${i}`,
        name,
        team,
        score: 0,
        totalTimeMs: 0,
        order: [...room.questions.map((q) => q.qId)].sort(() => Math.random() - 0.5),
        answers: {},
        lastStepAt: Date.now(),
      });
    }
    publish(room, [
      {
        channel: "admin",
        event: {
          type: "PLAYER_JOINED",
          playerId: `bot-${room.gameId}-0`,
          name: "Demo players",
          team: room.gameType === "TUG_OF_WAR" ? "A" : "SOLO",
          playerCount: room.players.length,
          teamA: room.players.filter((p) => p.team === "A").length,
          teamB: room.players.filter((p) => p.team === "B").length,
        },
      },
    ]);
  },

  join(code: string, nickname: string, team?: "A" | "B"): JoinResponse {
    const room = getRoom(code);
    if (room.status !== "LOBBY") throw new Error("This room has already started.");
    const playerTeam: "A" | "B" | "SOLO" = room.gameType === "TUG_OF_WAR" ? (team ?? "A") : "SOLO";
    if (room.gameType === "TUG_OF_WAR") {
      const count = room.players.filter((p) => p.team === playerTeam).length;
      if (count >= MAX_TEAM_SIZE) throw new Error(`Team ${playerTeam} is full (max ${MAX_TEAM_SIZE}).`);
    }
    const order =
      room.gameType === "LIVE_QUIZ"
        ? room.questions.map((q) => q.qId)
        : [...room.questions.map((q) => q.qId)].sort(() => Math.random() - 0.5);
    const player: MockPlayer = {
      playerId: playerId(),
      name: nickname,
      team: playerTeam,
      score: 0,
      totalTimeMs: 0,
      order,
      answers: {},
      lastStepAt: Date.now(),
    };
    room.players.push(player);
    publish(room, [
      {
        channel: "admin",
        event: {
          type: "PLAYER_JOINED",
          playerId: player.playerId,
          name: player.name,
          team: player.team,
          playerCount: room.players.length,
          teamA: room.players.filter((p) => p.team === "A").length,
          teamB: room.players.filter((p) => p.team === "B").length,
        },
      },
    ]);
    return {
      playerId: player.playerId,
      playerToken: `MOCK.${room.gameId}.${player.playerId}`,
      gameId: room.gameId,
      gameType: room.gameType,
      team: playerTeam,
      snapshot: snapshotFor(room, player),
    };
  },

  state(code: string, token: string): PlayerSnapshot {
    const parts = token.split(".");
    const room = getRoom(code);
    const player = room.players.find((p) => p.playerId === parts[2]);
    if (parts[0] !== "MOCK" || !player) throw new Error("Session expired — join again.");
    return snapshotFor(room, player);
  },

  start(code: string): void {
    const room = getRoom(code);
    if (room.status !== "LOBBY") throw new Error("Game already started.");
    if (room.players.length < 1) throw new Error("Wait for at least one player to join.");
    if (room.gameType === "TUG_OF_WAR") {
      const a = room.players.filter((p) => p.team === "A").length;
      const b = room.players.filter((p) => p.team === "B").length;
      if (a < 1 || b < 1) throw new Error("Tug of War needs at least one player on each team.");
    }
    room.status = "ACTIVE";
    room.startedAt = Date.now();
    room.index = 0;
    room.questionStartedAt = room.startedAt;
    room.deadlineMs = room.startedAt + room.timeLimitSec * 1000;
    if (room.gameType === "TUG_OF_WAR") {
      publish(room, [
        { channel: "play", event: { type: "GAME_STARTED", gameType: "TUG_OF_WAR", questionCount: room.questions.length } },
      ]);
    } else {
      const q = room.questions[0];
      publish(room, [
        { channel: "play", event: { type: "GAME_STARTED", gameType: "LIVE_QUIZ", questionCount: room.questions.length } },
        {
          channel: "play",
          event: {
            type: "QUESTION_PUSHED",
            qId: q.qId,
            index: 0,
            text: q.text,
            options: q.options,
            timeLimitSec: room.timeLimitSec,
            deadlineMs: room.deadlineMs,
          },
        },
        { channel: "admin", event: { type: "ANSWER_PROGRESS", answered: 0, total: room.players.length, qId: q.qId, index: 0 } },
      ]);
    }
  },

  submit(code: string, token: string, qId: string, option: OptionKey): SubmitResponse {
    const room = getRoom(code);
    const parts = token.split(".");
    const player = room.players.find((p) => p.playerId === parts[2]);
    if (!player || room.status !== "ACTIVE") return { accepted: false, seq: room.seq };
    const prior = player.answers[qId];
    if (prior) {
      return {
        accepted: true,
        duplicate: true,
        correct: prior.correct,
        points: prior.points,
        yourTotal: player.score,
        seq: room.seq,
      };
    }
    const q = room.questions.find((item) => item.qId === qId);
    if (!q) return { accepted: false, seq: room.seq };
    if (room.gameType === "LIVE_QUIZ" && qId !== room.questions[room.index]?.qId) {
      return { accepted: false, seq: room.seq };
    }
    if (room.gameType === "LIVE_QUIZ" && room.deadlineMs < Date.now()) return { accepted: false, seq: room.seq };

    const now = Date.now();
    const correct = option === q.correctOption;
    const elapsed =
      room.gameType === "LIVE_QUIZ"
        ? Math.max(0, now - room.questionStartedAt)
        : Math.max(0, now - (player.lastStepAt || room.startedAt));
    const points =
      room.gameType === "LIVE_QUIZ"
        ? quizPointsForAnswer({ correct, elapsedMs: elapsed, timeLimitSec: room.timeLimitSec })
        : correct
          ? room.pointsPerQuestion
          : 0;

    player.answers[qId] = { option, correct, points };
    player.score += points;
    player.totalTimeMs += elapsed;
    player.lastStepAt = now;

    if (room.gameType === "TUG_OF_WAR" && correct) {
      const scores = teamScores(room);
      const offset = ropeOffset(scores.a, scores.b, room.pointsPerQuestion);
      publish(room, [
        {
          channel: "admin",
          event: {
            type: "ROPE_UPDATE",
            teamAScore: scores.a,
            teamBScore: scores.b,
            ropeOffset: offset,
            lastScorerName: player.name,
            lastScorerTeam: player.team === "B" ? "B" : "A",
          },
        },
        {
          channel: "play",
          event: {
            type: "ROPE_UPDATE",
            teamAScore: scores.a,
            teamBScore: scores.b,
            ropeOffset: offset,
            lastScorerName: player.name,
          },
        },
      ]);
    }
    emitProgress(room);
    maybeAutoFinishTug(room);
    return { accepted: true, correct, points, yourTotal: player.score, seq: room.seq };
  },

  lock(code: string, index: number): void {
    const room = getRoom(code);
    lockQuestion(room, index);
  },

  lockPublic(code: string, index: number): void {
    const room = getRoom(code);
    if (room.status !== "ACTIVE" || index !== room.index) return;
    const allAnswered = room.players.length > 0 && room.players.every((p) => p.answers[room.questions[index]?.qId]);
    if (allAnswered || Date.now() >= room.deadlineMs) lockQuestion(room, index);
  },

  next(code: string): void {
    const room = getRoom(code);
    if (room.gameType !== "LIVE_QUIZ" || room.status !== "QUESTION_RESULTS") {
      throw new Error("Lock the current question first.");
    }
    if (room.index + 1 >= room.questions.length) {
      finish(room);
      return;
    }
    room.index += 1;
    room.status = "ACTIVE";
    room.questionStartedAt = Date.now();
    room.deadlineMs = room.questionStartedAt + room.timeLimitSec * 1000;
    const q = room.questions[room.index];
    publish(room, [
      {
        channel: "play",
        event: {
          type: "QUESTION_PUSHED",
          qId: q.qId,
          index: room.index,
          text: q.text,
          options: q.options,
          timeLimitSec: room.timeLimitSec,
          deadlineMs: room.deadlineMs,
        },
      },
      { channel: "admin", event: { type: "ANSWER_PROGRESS", answered: 0, total: room.players.length, qId: q.qId, index: room.index } },
    ]);
  },

  finish(code: string): void {
    finish(getRoom(code));
  },

  adminSnapshot(code: string): AdminSnapshot {
    const room = getRoom(code);
    const scores = teamScores(room);
    const current = room.index >= 0 ? room.questions[room.index] : undefined;
    const qId = current?.qId;
    const answered = qId ? room.players.filter((p) => p.answers[qId]).length : 0;
    return {
      gameId: room.gameId,
      gameType: room.gameType,
      status: room.status,
      questionCount: room.questions.length,
      currentQuestionIndex: room.index,
      timeLimitSec: room.timeLimitSec,
      playerCount: room.players.length,
      playersFinished: room.players.filter((p) => Object.keys(p.answers).length >= room.questions.length).length,
      answeredThisQuestion: answered,
      teamA: {
        count: room.players.filter((p) => p.team === "A").length,
        score: scores.a,
        totalTimeMs: scores.aTime,
      },
      teamB: {
        count: room.players.filter((p) => p.team === "B").length,
        score: scores.b,
        totalTimeMs: scores.bTime,
      },
      ropeOffset: ropeOffset(scores.a, scores.b, room.pointsPerQuestion),
      leaderboard: leaderboard(room),
      seq: room.seq,
      ...(room.status === "ACTIVE" && room.deadlineMs > 0 ? { questionDeadlineAt: room.deadlineMs } : {}),
      ...(current
        ? {
            currentQuestion: {
              ...publicQuestion(current),
              correctOption: current.correctOption,
            },
          }
        : {}),
    };
  },
};

export function isMockMode(): boolean {
  if ((import.meta.env.VITE_MOCK as string | undefined) === "true") return true;
  if (typeof window === "undefined") return false;
  try {
    if (localStorage.getItem("nimbus.demo.v1") === "1") return true;
  } catch {
    /* ignore */
  }
  return new URLSearchParams(window.location.search).has("mock");
}
