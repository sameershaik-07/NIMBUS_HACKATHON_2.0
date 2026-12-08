import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, saveToken } from "../lib/api";
import { isMockMode, mockApi } from "../lib/mock";

export function Join() {
  const { roomCode = "" } = useParams();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [team, setTeam] = useState<"A" | "B">("A");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function join(): Promise<void> {
    const nick = name.trim();
    if (!nick) {
      setErr("Enter a nickname first.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      // The server owns the room's game type: quiz rooms ignore `team`,
      // tug rooms require it. One tap, server decides.
      if (isMockMode()) {
        const res = mockApi.join(roomCode, nick, team);
        saveToken(roomCode, `MOCK.${roomCode}.${res.playerId}`);
      } else {
        const res = await api.join(roomCode, nick, team);
        saveToken(roomCode, res.playerToken);
      }
      nav(`/play/${roomCode.toUpperCase()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Join failed — try again.");
      setBusy(false);
    }
  }

  return (
    <main className="wrap-player">
      <h2>Join {roomCode.toUpperCase()}</h2>
      <div className="card">
        <label htmlFor="nick">Nickname</label>
        <input
          id="nick"
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 20))}
          placeholder="e.g. quizbee"
          autoComplete="off"
          maxLength={20}
        />
        <label>If this is a tug of war room, pick a side</label>
        <div className="opt-grid">
          <button
            type="button"
            className={`opt ${team === "A" ? "opt-picked" : ""}`}
            onClick={() => setTeam("A")}
          >
            Team A
          </button>
          <button
            type="button"
            className={`opt ${team === "B" ? "opt-picked" : ""}`}
            onClick={() => setTeam("B")}
          >
            Team B
          </button>
        </div>
        <p>Quiz rooms ignore the team — everyone plays solo.</p>
        <div style={{ marginTop: 8 }}>
          <button className="btn" onClick={join} disabled={busy}>
            {busy ? "Joining…" : "Join"}
          </button>
        </div>
        {err && <p role="alert">{err}</p>}
      </div>
    </main>
  );
}
