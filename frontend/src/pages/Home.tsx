import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { WordsPullUp } from "../components/ui/words-pull-up";

export function Home() {
  const [code, setCode] = useState("");
  const nav = useNavigate();

  return (
    <main className="doom-home">
      <div className="doom-home-media">
        <video autoPlay loop muted playsInline className="doom-home-video" src="/hero.mp4" />
        <div className="doom-home-shade" aria-hidden="true" />
        <nav className="doom-home-nav" aria-label="Primary">
          {["Tug of War", "Live Quiz", "Collection"].map((item) => (
            <a key={item} href="#play">
              {item}
            </a>
          ))}
        </nav>
        <div className="doom-home-hero">
          <p className="doom-kicker">Doomsday Toy Arena · campus party game</p>
          <h1 className="doom-title">
            <WordsPullUp text="DOOMSDAY ARENA" />
          </h1>
          <p className="doom-sub">
            Toy heroes versus the Doom heralds, rope against rope. Ten fighters. One arena. Your phone
            is the controller.
          </p>
        </div>
      </div>

      <section id="play" className="wrap-player doom-join">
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
                Enter the arena
              </button>
            </div>
          </form>
        </div>
        <p>
          Hosting the projector? <Link to="/admin">Open the admin console</Link>
        </p>
      </section>
    </main>
  );
}
