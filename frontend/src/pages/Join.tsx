import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PageHeader } from "../components/site/PageHeader";
import { DemoBar } from "../components/site/DemoBar";
import { DemoRecovery } from "../components/site/DemoRecovery";
import { FIGHTERS } from "../game/characters";
import { api, saveToken } from "../lib/api";
import { haptics } from "../lib/haptics";
import { sfx } from "../lib/sounds";
import { isMockMode } from "../lib/useAdminSnapshot";
import { mockApi } from "../lib/mock";

export function Join() {
  const { roomCode = "" } = useParams();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [team, setTeam] = useState<"A" | "B">("A");
  const [fighter, setFighter] = useState<string>("ember");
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
    sfx.tap();
    haptics.tap();
    try {
      let token: string;
      if (isMockMode()) {
        const res = mockApi.join(roomCode, nick, team);
        token = `MOCK.${roomCode}.${res.playerId}`;
      } else {
        const res = await api.join(roomCode, nick, team);
        token = res.playerToken;
      }
      try {
        localStorage.setItem(`nimbus.${roomCode.toUpperCase()}.fighter`, fighter);
      } catch {
        /* ignore */
      }
      saveToken(roomCode, token);
      nav(`/play/${roomCode.toUpperCase()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Join failed — try again.");
      setBusy(false);
    }
  }

  return (
    <main className="wrap-player">
      <PageHeader
        code={roomCode.toUpperCase()}
        mode="Join"
        right={
          <Link className="nav-login" to="/">
            Home
          </Link>
        }
      />
      <DemoBar context="Can't reach the live backend to join this room" />
      <p className="section-kicker">Pick a side</p>
      <h2>Enter the arena</h2>
      <div className="card" style={{ marginTop: 10 }}>
        <label htmlFor="nick">Nickname</label>
        <input
          id="nick"
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 20))}
          placeholder="e.g. ropeburn"
          autoComplete="off"
          maxLength={20}
        />
        <label>If this is a tug of war room, pick a side</label>
        <div className="opt-grid">
          <button type="button" className={`opt ${team === "A" ? "opt-picked" : ""}`} onClick={() => setTeam("A")}>
            <span className="team-a-tag">Heroes</span> Team A
          </button>
          <button type="button" className={`opt ${team === "B" ? "opt-picked" : ""}`} onClick={() => setTeam("B")}>
            <span className="team-b-tag">Doom</span> Team B
          </button>
        </div>
        <p>Quiz rooms ignore the team — everyone plays solo.</p>
        <label>Pick your fighter</label>
        <div className="fighter-grid" role="radiogroup" aria-label="Fighter">
          {FIGHTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={fighter === f.id}
              className={`fighter-pick ${fighter === f.id ? "fighter-pick-on" : ""}`}
              style={{ ["--fc" as string]: f.color }}
              onClick={() => {
                setFighter(f.id);
                if ((f.side === "heroes" && team !== "A") || (f.side === "doom" && team !== "B")) {
                  setTeam(f.side === "heroes" ? "A" : "B");
                }
              }}
            >
              <span className="fighter-swatch" aria-hidden="true" />
              <span className="fighter-name">{f.name}</span>
              <span className="fighter-title">{f.title}</span>
            </button>
          ))}
        </div>
        <div style={{ marginTop: 16 }}>
          <button className="btn" onClick={() => void join()} disabled={busy}>
            {busy ? "Joining…" : "Join the battle"}
          </button>
        </div>
        {err && <p role="alert">{err}</p>}
        {err && <DemoRecovery message={err} />}
      </div>
    </main>
  );
}
