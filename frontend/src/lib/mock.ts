import type {
  AdminEvent,
  AdminSnapshot,
  GameType,
  JoinResponse,
  OptionKey,
  PlayEvent,
  PlayerSnapshot,
  SubmitResponse,
} from "../../../shared/types";
import { quizPointsForAnswer, rankPlayers, ropeOffset } from "../../../shared/types";

/**
 * Offline scripted room: join → start → questions → lock → over.
 * Activated with VITE_MOCK=true or ?mock=1. Same shapes as the real API,
 * so pages never branch on mock vs live except at this import boundary.
 */

type Handler = (seq: number, event: PlayEvent | AdminEvent) => void;

class MockBus {
  private handlers = new Map<string, Set<Handler>>();
  on(channel: string, h: Handler): () => void {
    if (!this.handlers.has(channel)) this.handlers.set(channel, new Set());
    this.handlers.get(channel)!.add(h);
    return () => this.handlers.get(channel)?.delete(h);
  }
  emit(channel: string, seq: number, event: PlayEvent | AdminEvent): void {
    this.handlers.get(channel)?.forEach((h) => h(seq, event));
  }
}

const bus = new MockBus();

interface MockPlayer {
  playerId: string;
  name: string;
  team: "A" | "B" | "SOLO";
  score: number;
  totalTimeMs: number;
  answers: Record<string, { option: OptionKey; correct: boolean; points: number }>;
}

const SAMPLE = [
  { qId: "q1", text: "Mock Q1: 2 + 2?", options: { A: "4", B: "3", C: "5", D: "6" }, correctOption: "A" as OptionKey },
  { qId: "q2", text: "Mock Q2: sky color?", options: { A: "blue", B: "green", C: "red", D: "yellow" }, correctOption: "A" as OptionKey },
];

const rooms = new Map<string, {
  gameType: GameType;
  timeLimitSec: number;
  pointsPerQuestion: number;
  status: "LOBBY" | "ACTIVE" | "QUESTION_RESULTS" | "FINISHED";
  index: number;
  startedAt: number;
  deadlineMs: number;
  players: MockPlayer[];
  seq: number;
}>();

function room(code: string) {
  const r = rooms.get(code.toUpperCase());
  if (!r) throw new Error("Room not found");
  return r;
}

function emitPlay(code: string, event: PlayEvent): void {
  const r = room(code);
  r.seq += 1;
  bus.emit(`/play/${code}`, r.seq, event);
}

function emitAdmin(code: string, event: AdminEvent): void {
  const r = room(code);
  r.seq += 1;
  bus.emit(`/admin/${code}`, r.seq, event);
}

export function mockSubscribe(channel: "play" | "admin", gameId: string, fromSeq: number, onEvent: (seq: number, e: PlayEvent | AdminEvent) => void): () => void {
  void fromSeq;
  return bus.on(`/${channel}/${gameId.toUpperCase()}`, (seq, e) => onEvent(seq, e));
}

function snapshotFor(code: string, p: MockPlayer): PlayerSnapshot {
  const r = room(code);
  return {
    gameId: code,
    gameType: r.gameType,
    status: r.status,
    team: p.team,
    score: p.score,
    totalTimeMs: p.totalTimeMs,
    answeredCount: Object.keys(p.answers).length,
    questionCount: SAMPLE.length,
    order: SAMPLE.map((q) => q.qId),
    ...(r.gameType === "LIVE_QUIZ" && r.status === "ACTIVE"
      ? {
          activeQuestion: {
            ...SAMPLE[r.index],
            index: r.index,
            deadlineMs: r.deadlineMs,
            remainingMs: Math.max(0, r.deadlineMs - Date.now()),
            timeLimitSec: r.timeLimitSec,
          },
        }
      : {}),
    ...(r.gameType === "TUG_OF_WAR" && r.status !== "LOBBY"
      ? { bank: SAMPLE.map(({ correctOption: _c, ...pub }) => pub) }
      : {}),
    seq: r.seq,
  };
}

export const mockApi = {
  createRoom(gameType: GameType, timeLimitSec = 60): { roomCode: string } {
    const code = Array.from({ length: 6 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
    rooms.set(code, {
      gameType, timeLimitSec, pointsPerQuestion: 10,
      status: "LOBBY", index: -1, startedAt: 0, deadlineMs: 0, players: [], seq: 0,
    });
    return { roomCode: code };
  },

  join(code: string, nickname: string, team?: "A" | "B"): JoinResponse {
    const r = room(code);
    const playerId = `p-mock${r.players.length + 1}`;
    const p: MockPlayer = {
      playerId, name: nickname,
      team: r.gameType === "TUG_OF_WAR" ? (team ?? "A") : "SOLO",
      score: 0, totalTimeMs: 0, answers: {},
    };
    r.players.push(p);
    r.seq += 1;
    emitAdmin(code, {
      type: "PLAYER_JOINED", playerId, name: nickname, team: p.team,
      playerCount: r.players.length,
      teamA: r.players.filter((x) => x.team === "A").length,
      teamB: r.players.filter((x) => x.team === "B").length,
    });
    return {
      playerId, playerToken: `MOCK.${code}.${playerId}`, gameId: code,
      gameType: r.gameType, team: p.team, snapshot: snapshotFor(code, p),
    };
  },

  state(code: string, token: string): PlayerSnapshot {
    const playerId = token.split(".")[2] ?? "";
    const r = room(code);
    const p = r.players.find((x) => x.playerId === playerId) ?? r.players[0];
    if (!p) throw new Error("No players yet");
    return snapshotFor(code, p);
  },

  start(code: string): void {
    const r = room(code);
    r.status = "ACTIVE";
    r.index = 0;
    r.startedAt = Date.now();
    r.deadlineMs = Date.now() + r.timeLimitSec * 1000;
    emitPlay(code, { type: "GAME_STARTED", gameType: r.gameType, questionCount: SAMPLE.length });
    if (r.gameType === "LIVE_QUIZ") {
      emitPlay(code, {
        type: "QUESTION_PUSHED", qId: SAMPLE[0].qId, index: 0,
        text: SAMPLE[0].text, options: SAMPLE[0].options,
        timeLimitSec: r.timeLimitSec, deadlineMs: r.deadlineMs,
      });
    }
  },

  submit(code: string, token: string, qId: string, option: OptionKey): SubmitResponse {
    const playerId = token.split(".")[2] ?? "";
    const r = room(code);
    const p = r.players.find((x) => x.playerId === playerId);
    if (!p || r.status !== "ACTIVE") return { accepted: false, seq: r.seq };
    if (p.answers[qId]) {
      const a = p.answers[qId];
      return { accepted: true, duplicate: true, correct: a.correct, points: a.points, yourTotal: p.score, seq: r.seq };
    }
    const q = SAMPLE.find((x) => x.qId === qId) ?? SAMPLE[r.index];
    const correct = option === q.correctOption;
    const elapsed = Date.now() - (r.gameType === "LIVE_QUIZ" ? r.startedAt : 0);
    const points = r.gameType === "LIVE_QUIZ"
      ? quizPointsForAnswer({ correct, elapsedMs: elapsed, timeLimitSec: r.timeLimitSec })
      : correct ? r.pointsPerQuestion : 0;
    p.answers[qId] = { option, correct, points };
    p.score += points;
    p.totalTimeMs += elapsed;
    if (r.gameType === "TUG_OF_WAR" && correct) {
      const a = r.players.filter((x) => x.team === "A").reduce((s, x) => s + x.score, 0);
      const b = r.players.filter((x) => x.team === "B").reduce((s, x) => s + x.score, 0);
      const off = ropeOffset(a, b, r.pointsPerQuestion);
      emitAdmin(code, {
        type: "ROPE_UPDATE", teamAScore: a, teamBScore: b,
        ropeOffset: off,
        lastScorerName: p.name, lastScorerTeam: p.team === "SOLO" ? "A" : p.team,
      });
      emitPlay(code, {
        type: "ROPE_UPDATE", teamAScore: a, teamBScore: b,
        ropeOffset: off, lastScorerName: p.name,
      });
    }
    r.seq += 1;
    return { accepted: true, correct, points, yourTotal: p.score, seq: r.seq };
  },

  lock(code: string): void {
    const r = room(code);
    if (r.status !== "ACTIVE") return;
    r.status = "QUESTION_RESULTS";
    emitPlay(code, { type: "QUESTION_LOCKED", qId: SAMPLE[r.index].qId, index: r.index, correctOption: SAMPLE[r.index].correctOption });
    emitAdmin(code, {
      type: "LEADERBOARD_UPDATE",
      leaderboard: rankPlayers(r.players.map((p) => ({ playerId: p.playerId, name: p.name, score: p.score, totalTimeMs: p.totalTimeMs }))),
    });
  },

  next(code: string): void {
    const r = room(code);
    if (r.status === "FINISHED") return;
    if (r.index + 1 >= SAMPLE.length) {
      mockApi.finish(code);
      return;
    }
    r.index += 1;
    r.status = "ACTIVE";
    r.startedAt = Date.now();
    r.deadlineMs = Date.now() + r.timeLimitSec * 1000;
    if (r.gameType === "LIVE_QUIZ") {
      emitPlay(code, {
        type: "QUESTION_PUSHED", qId: SAMPLE[r.index].qId, index: r.index,
        text: SAMPLE[r.index].text, options: SAMPLE[r.index].options,
        timeLimitSec: r.timeLimitSec, deadlineMs: r.deadlineMs,
      });
    } else {
      emitPlay(code, { type: "GAME_STARTED", gameType: r.gameType, questionCount: SAMPLE.length });
    }
  },

  finish(code: string): void {
    const r = room(code);
    if (r.status === "FINISHED") return;
    r.status = "FINISHED";
    const board = rankPlayers(r.players.map((p) => ({ playerId: p.playerId, name: p.name, score: p.score, totalTimeMs: p.totalTimeMs })));
    const a = r.players.filter((x) => x.team === "A").reduce((s, x) => s + x.score, 0);
    const b = r.players.filter((x) => x.team === "B").reduce((s, x) => s + x.score, 0);
    const winnerText =
      r.gameType === "TUG_OF_WAR"
        ? a === b
          ? "Dead tie! Both sides hold the line."
          : a > b
            ? "HEROES take the rope!"
            : "DOOM takes the rope!"
        : board.length > 0
          ? `${board[0].name} takes the crown!`
          : "Quiz complete!";
    emitPlay(code, { type: "GAME_OVER", winnerText, ...(r.gameType === "TUG_OF_WAR" ? { winningTeam: (a >= b ? "A" : "B") as "A" | "B" } : {}) });
    emitAdmin(code, {
      type: "GAME_OVER", winnerText,
      ...(r.gameType === "TUG_OF_WAR" ? { winningTeam: (a >= b ? "A" : "B") as "A" | "B", teamAScore: a, teamBScore: b } : {}),
      leaderboard: board,
    });
  },

  adminSnapshot(code: string): AdminSnapshot {
    const r = room(code);
    const a = r.players.filter((x) => x.team === "A").reduce((s, x) => s + x.score, 0);
    const b = r.players.filter((x) => x.team === "B").reduce((s, x) => s + x.score, 0);
    return {
      gameId: code, gameType: r.gameType, status: r.status, questionCount: SAMPLE.length,
      currentQuestionIndex: r.index, timeLimitSec: r.timeLimitSec,
      playerCount: r.players.length,
      teamA: { count: r.players.filter((x) => x.team === "A").length, score: a, totalTimeMs: 0 },
      teamB: { count: r.players.filter((x) => x.team === "B").length, score: b, totalTimeMs: 0 },
      ropeOffset: ropeOffset(a, b, r.pointsPerQuestion),
      leaderboard: rankPlayers(r.players.map((p) => ({ playerId: p.playerId, name: p.name, score: p.score, totalTimeMs: p.totalTimeMs }))),
      seq: r.seq,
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
