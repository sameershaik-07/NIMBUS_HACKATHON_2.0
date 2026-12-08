import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, loadAdminJwt, saveAdminJwt } from "../lib/api";
import { cognitoLogin } from "../lib/auth";
import { isMockMode, mockApi } from "../lib/mock";
import type { GameType, OptionKey } from "../../../shared/types";

const PRESETS: Record<string, { text: string; options: Record<OptionKey, string>; correctOption: OptionKey }[]> = {
  "AWS basics (quiz)": [
    { text: "Lambda bills by…", options: { A: "requests + GB-seconds", B: "servers", C: "months", D: "seats" }, correctOption: "A" },
    { text: "DynamoDB partition key…", options: { A: "sorts", B: "distributes data", C: "encrypts", D: "backs up" }, correctOption: "B" },
    { text: "AppSync Events publishers…", options: { A: "any client", B: "IAM (Lambda)", C: "nobody", D: "admins only" }, correctOption: "B" },
  ],
  "Tug sample (teams)": [
    { text: "1 + 1?", options: { A: "2", B: "3", C: "4", D: "5" }, correctOption: "A" },
    { text: "3 + 3?", options: { A: "6", B: "5", C: "7", D: "8" }, correctOption: "A" },
  ],
};

export function Admin() {
  const nav = useNavigate();
  const [jwt, setJwt] = useState<string | null>(() => loadAdminJwt());
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [gameType, setGameType] = useState<GameType>("LIVE_QUIZ");
  const [bankText, setBankText] = useState(JSON.stringify(PRESETS["AWS basics (quiz)"], null, 2));
  const [timeLimit, setTimeLimit] = useState(60);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function login(): Promise<void> {
    setErr("");
    setBusy(true);
    try {
      if (isMockMode()) {
        saveAdminJwt("MOCK-ADMIN");
        setJwt("MOCK-ADMIN");
      } else {
        const token = await cognitoLogin(user, pass);
        saveAdminJwt(token);
        setJwt(token);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Login failed.");
    } finally {
      setBusy(false);
    }
  }

  async function create(): Promise<void> {
    if (!jwt) return;
    setErr("");
    setBusy(true);
    try {
      const questions = JSON.parse(bankText) as { text: string; options: Record<OptionKey, string>; correctOption: OptionKey }[];
      if (isMockMode()) {
        const { roomCode } = mockApi.createRoom(gameType, timeLimit);
        nav(`/admin/room/${roomCode}?mock=1`);
        return;
      }
      const res = await api.createRoom({ jwt, gameType, questions, timeLimitSec: gameType === "LIVE_QUIZ" ? timeLimit : undefined });
      nav(`/admin/room/${res.roomCode}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't create the room — check the bank JSON.");
    } finally {
      setBusy(false);
    }
  }

  if (!jwt) {
    return (
      <main className="wrap-admin">
        <h1>Admin console</h1>
        <form
          className="card"
          style={{ maxWidth: 440 }}
          onSubmit={(e) => {
            e.preventDefault();
            void login();
          }}
        >
          <label htmlFor="au">Admin username</label>
          <input id="au" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" />
          <label htmlFor="ap">Password</label>
          <input id="ap" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" />
          <div style={{ marginTop: 12 }}>
            <button className="btn" type="submit" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </div>
          {err && <p role="alert">{err}</p>}
        </form>
      </main>
    );
  }

  return (
    <main className="wrap-admin">
      <h1>New room</h1>
      <div className="card">
        <label>Game</label>
        <div className="opt-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <button type="button" className={`opt ${gameType === "LIVE_QUIZ" ? "opt-picked" : ""}`} onClick={() => { setGameType("LIVE_QUIZ"); setBankText(JSON.stringify(PRESETS["AWS basics (quiz)"], null, 2)); }}>
            Live Quiz
          </button>
          <button type="button" className={`opt ${gameType === "TUG_OF_WAR" ? "opt-picked" : ""}`} onClick={() => { setGameType("TUG_OF_WAR"); setBankText(JSON.stringify(PRESETS["Tug sample (teams)"], null, 2)); }}>
            Tug of War
          </button>
        </div>
        {gameType === "LIVE_QUIZ" && (
          <>
            <label htmlFor="tl">Seconds per question</label>
            <input id="tl" type="number" value={timeLimit} min={10} max={600} onChange={(e) => setTimeLimit(Number(e.target.value))} />
          </>
        )}
        <label htmlFor="bank">Question bank (JSON)</label>
        <textarea
          id="bank"
          value={bankText}
          onChange={(e) => setBankText(e.target.value)}
          rows={12}
          style={{ width: "100%", boxSizing: "border-box", fontFamily: "monospace", fontSize: 13 }}
        />
        <div style={{ marginTop: 12 }}>
          <button className="btn" onClick={() => void create()} disabled={busy}>
            {busy ? "Creating…" : "Create room"}
          </button>
        </div>
        {err && <p role="alert">{err}</p>}
      </div>
    </main>
  );
}
