import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, QrCode, Smartphone, Trophy, Users, Zap } from "lucide-react";
import { SiteNav } from "../components/site/SiteNav";
import { DemoBar } from "../components/site/DemoBar";
import { Brand } from "../components/site/Brand";

const STEPS = [
  {
    n: "01",
    icon: Trophy,
    title: "The host opens a room",
    copy: "Pick Tug of War or Live Quiz, load a question bank, and put the projector on the wall. The server keeps time and score.",
  },
  {
    n: "02",
    icon: QrCode,
    title: "Everyone scans the code",
    copy: "Six characters, no app store. Players choose a nickname, pick a side for the rope, and land in the lobby in seconds.",
  },
  {
    n: "03",
    icon: Smartphone,
    title: "The hall plays together",
    copy: "Answers land on every phone at once. Correct pulls move the rope on the projector; the room sees the result together.",
  },
];

export function Home() {
  const [code, setCode] = useState("");
  const nav = useNavigate();

  useEffect(() => {
    if (!window.location.hash) return;
    const target = document.getElementById(window.location.hash.slice(1));
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const clean = code.trim().toUpperCase();
  const valid = /^[A-Z2-9]{6}$/.test(clean);

  return (
    <div className="home">
      <SiteNav />
      <div className="demo-dock">
        <DemoBar context="The live arena can't be reached from this browser" />
      </div>

      <main>
        <section className="hero" id="join">
          <div className="shell hero-inner">
            <div className="hero-copy">
              <p className="hero-kicker">
                <span aria-hidden="true" /> The campus matchday, in your pocket
              </p>
              <h1 className="hero-title">
                Tug. Quiz.
                <span className="hero-title-accent">Glory.</span>
              </h1>
              <p className="lede hero-lede">
                Two games, one six-character code, and every phone in the hall pulling together.
                No downloads. No accounts. Just a room full of people and a scoreboard.
              </p>

              <form
                className="join-ticket ticket"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (valid) nav(`/join/${clean}`);
                }}
              >
                <div className="join-ticket-field">
                  <label htmlFor="room-code">Room code</label>
                  <input
                    id="room-code"
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6))
                    }
                    placeholder="ABC234"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={6}
                    aria-describedby="room-code-hint"
                  />
                </div>
                <button className="btn btn-lg" type="submit" disabled={!valid}>
                  Take your seat
                  <ArrowRight size={19} aria-hidden="true" />
                </button>
              </form>
              <p className="hero-hint" id="room-code-hint">
                The code is on the projector. Six characters, letters and numbers, no spaces.
              </p>

              <div className="hero-actions">
                <Link to="/admin" className="text-link">
                  Hosting? Open the projector console <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
                <a href="#games" className="text-link">
                  See the two games
                </a>
              </div>
            </div>

            <div className="hero-stage" aria-label="Rally and Scout pulling a rope">
              <div className="hero-pull-scene">
                <img
                  src="/hero-tug-duel.jpg"
                  alt="Rally and Scout pulling the tug of war rope"
                  className="hero-duel-art"
                  draggable={false}
                  loading="eager"
                  decoding="async"
                />
              </div>
            </div>
          </div>

          <div className="hero-strip" aria-hidden="true">
            <span>Pull</span>
            <i />
            <span>Answer</span>
            <i />
            <span>Win</span>
            <i />
            <span>Repeat</span>
          </div>
        </section>

        <section className="section games-section" id="games">
          <div className="shell">
            <div className="section-head">
              <div>
                <p className="eyebrow">Two ways to wake up a lecture hall</p>
                <h2>Pick the room&apos;s game.</h2>
              </div>
              <p className="section-lede">
                Both games use the same room code and the same phone. The host can switch modes
                between rounds without asking anyone to install anything.
              </p>
            </div>

            <div className="game-grid">
              <article className="game-card game-card-tug">
                <div className="game-card-visual">
                  <img
                    src="/game-tug-duel.jpg"
                    alt="Rally and Scout pulling the tug of war rope"
                    className="game-card-art"
                    draggable={false}
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <div className="game-card-body">
                  <span className="game-card-tag">
                    <Users size={13} aria-hidden="true" /> Teams · up to 5 v 5
                  </span>
                  <h3>Tug of War</h3>
                  <p>
                    Every correct answer pulls the rope toward your side. The projector shows the
                    live line, the room sees every surge, and the last pull decides it.
                  </p>
                  <ul className="game-card-points">
                    <li>Answer at your own pace</li>
                    <li>Live rope on the host screen</li>
                    <li>Ties broken by team answer time</li>
                  </ul>
                  <Link className="text-link" to="/admin">
                    Host a rope pull <ArrowUpRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </article>

              <article className="game-card game-card-quiz">
                <div className="game-card-visual">
                  <img
                    src="/teamA_6_win_card.webp"
                    alt="Celebrating mascot"
                    className="game-card-character is-b"
                    draggable={false}
                    loading="lazy"
                    decoding="async"
                  />
                  <div className="game-card-quiz-mock" aria-hidden="true">
                    <span>Q3 / 8</span>
                    <strong>Which AWS service publishes the events?</strong>
                    <div>
                      <b>A</b> Lambda
                      <b>B</b> S3
                      <b>C</b> AppSync
                      <b>D</b> IAM
                    </div>
                  </div>
                </div>
                <div className="game-card-body">
                  <span className="game-card-tag">
                    <Zap size={13} aria-hidden="true" /> Solo · speed scored
                  </span>
                  <h3>Live Quiz</h3>
                  <p>
                    Questions land on every phone at the same moment. Fast, correct answers climb
                    the board; the reveal lands on the projector before the next one is pushed.
                  </p>
                  <ul className="game-card-points">
                    <li>Server-timed countdowns</li>
                    <li>Answer key hidden until lock</li>
                    <li>Top 50 leaderboard on the host screen</li>
                  </ul>
                  <Link className="text-link" to="/admin">
                    Host a quiz <ArrowUpRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="section how-section" id="how">
          <div className="shell">
            <div className="section-head">
              <div>
                <p className="eyebrow">From code to chaos</p>
                <h2>Three steps. One room.</h2>
              </div>
              <p className="section-lede">
                The host does the setup once. Players only need a browser and a thumb. The arena
                handles the rest: joins, timers, scoring, and the final board.
              </p>
            </div>

            <ol className="steps-grid">
              {STEPS.map((step) => (
                <li key={step.n} className="step-card">
                  <span className="step-num">{step.n}</span>
                  <span className="step-icon">
                    <step.icon size={22} aria-hidden="true" />
                  </span>
                  <h3>{step.title}</h3>
                  <p>{step.copy}</p>
                </li>
              ))}
            </ol>

            <div className="proof-strip">
              <div>
                <strong>2</strong>
                <span>games, one code</span>
              </div>
              <div>
                <strong>5 v 5</strong>
                <span>max rope teams</span>
              </div>
              <div>
                <strong>0</strong>
                <span>downloads for players</span>
              </div>
              <div>
                <strong>1</strong>
                <span>thumb is enough</span>
              </div>
            </div>
          </div>
        </section>

        <section className="section cta-section">
          <div className="shell">
            <div className="cta-panel">
              <div className="cta-mascots" aria-hidden="true">
                {/* NOTE: the owner's upload names are swapped — the teamA file holds the blue mascot. */}
                <img
                  src="/teamB_7_standing.webp"
                  alt=""
                  className="cta-character is-a"
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                />
                <img
                  src="/teamA_7_standing.webp"
                  alt=""
                  className="cta-character is-b"
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="cta-copy">
                <p className="eyebrow">The room is waiting</p>
                <h2>Your crew is already arguing about the rope.</h2>
                <p>
                  Open the host console, load a bank, and put the code on the projector. The first
                  player will be in before you finish explaining the rules.
                </p>
                <div className="cta-actions">
                  <Link className="btn btn-lg" to="/admin">
                    Host a room <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                  <a className="btn btn-secondary btn-lg" href="#join">
                    Join with a code
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="shell footer-inner">
          <div className="footer-brand">
            <Brand />
            <p>
              Two campus games, one shared arena. Live rooms, instant scoring,
              and a projector view the whole hall can follow — no apps, no
              accounts, just play.
            </p>
          </div>
          <div className="footer-col">
            <h3>Play</h3>
            <a href="#games">Tug of War</a>
            <a href="#games">Live Quiz</a>
            <a href="#how">How it works</a>
            <a href="#join">Join a room</a>
          </div>
          <div className="footer-col">
            <h3>Host</h3>
            <Link to="/admin">Admin console</Link>
            <a href="#how">Room setup</a>
            <a href="#join">Player join</a>
          </div>
          <div className="footer-col footer-note">
            <h3>Under the hood</h3>
            <p>API Gateway, Lambda, DynamoDB, and AppSync Events. Broadcast-only realtime; players never publish.</p>
          </div>
        </div>
        <div className="shell footer-bottom">
          <span>NIMBUS Arena · Tug. Quiz. Glory.</span>
          <span>Rally and Scout are original mascots.</span>
        </div>
      </footer>
    </div>
  );
}
