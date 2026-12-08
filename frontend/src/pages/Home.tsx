import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

export function Home() {
  const [code, setCode] = useState("");
  const nav = useNavigate();

  return (
    <main className="wrap-player">
      <h1>NIMBUS Arena</h1>
      <p>
        Campus tug of war and live quiz. Join from your phone with a room code —
        no account needed. The host runs the game from the projector.
      </p>
      <div className="card">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const c = code.trim().toUpperCase();
            if (c.length === 6) nav(`/join/${c}`);
          }}
        >
          <label htmlFor="room">Room code</label>
          <input
            id="room"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6))}
            placeholder="ABC123"
            autoComplete="off"
            inputMode="text"
          />
          <div style={{ marginTop: 12 }}>
            <button className="btn" type="submit" disabled={code.trim().length !== 6}>
              Join the game
            </button>
          </div>
        </form>
      </div>
      <p>
        Hosting? <Link to="/admin">Open the admin console</Link>
      </p>
    </main>
  );
}
