import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Gamepad2,
  QrCode,
  Smartphone,
  Users,
  Zap,
} from "lucide-react";
import { Brand, SiteNav } from "../components/site/SiteNav";
import { DemoBar } from "../components/site/DemoBar";
import { LottieArt } from "../components/site/LottieArt";
import { FIGHTERS } from "../game/characters";

const MARQUEE = ["Play", "Pull", "Answer", "Win", "Repeat"];

export function Home() {
  const [code, setCode] = useState("");
  const nav = useNavigate();

  useEffect(() => {
    if (!window.location.hash) return;
    const id = window.location.hash.slice(1);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const clean = code.trim().toUpperCase();
  const valid = clean.length === 6;

  return (
    <div className="home">
      <SiteNav />
      <div className="demo-dock">
        <DemoBar context="The live backend can't be reached from this browser" />
      </div>

      <main>
        <section className="home-hero" id="join">
          <div className="mesh" aria-hidden="true">
            <span className="mesh-blob one" />
            <span className="mesh-blob two" />
            <span className="mesh-blob three" />
          </div>

          <div className="home-hero-inner">
            <div className="hero-copy">
              <span className="hero-kicker">
                <span className="hero-kicker-dot" aria-hidden="true" />
                Campus party game · live on every screen
              </span>

              <h1 className="hero-title">
                <span className="line">Tug. Quiz.</span>
                <span className="line">
                  Glory.
                  <img className="star-after" src="/discord/star-lg.svg" alt="" aria-hidden="true" />
                </span>
              </h1>

              <p className="hero-sub">
                Two campus games, one projector, and every phone in the room. Pull the rope or buzz in
                before the clock — the arena runs itself.
              </p>

              <form
                className="hero-join"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (valid) nav(`/join/${clean}`);
                }}
              >
                <div className="hero-join-field">
                  <label htmlFor="room">Room code</label>
                  <input
                    id="room"
                    value={code}
                    onChange={(e) =>
                      setCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6))
                    }
                    placeholder="ABC123"
                    autoComplete="off"
                    inputMode="text"
                    maxLength={6}
                    aria-describedby="room-hint"
                  />
                </div>
                <button className="btn" type="submit" disabled={!valid}>
                  Join the arena
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
              </form>

              <p className="hero-hint" id="room-hint">
                Six characters from your host. No app, no account.
              </p>

              <div className="hero-links">
                <Link to="/admin">
                  Host the projector <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
                <span className="dot" aria-hidden="true" />
                <a href="#games">See the games</a>
                <span className="dot" aria-hidden="true" />
                <span>{FIGHTERS.length} fighters · 2 modes</span>
              </div>
            </div>

            <div className="hero-art" aria-hidden="true">
              <span className="hero-art-glow" />
              <span className="hero-art-ring" />
              <img className="hero-star s1" src="/discord/star-lg.svg" alt="" />
              <img className="hero-star s2" src="/discord/star-sm.svg" alt="" />
              <img className="hero-star s3" src="/discord/star-md.svg" alt="" />
              <img className="hero-star s4" src="/discord/star-lg.svg" alt="" />

              <div className="hero-eyes">
                <LottieArt src="/discord/lottie/eyes.json" />
              </div>

              <img
                className="hero-art-character"
                src="/discord/art/hero-character.webp"
                alt=""
              />

              <div className="hero-sticker wumpus">
                <img src="/discord/art/party-wumpus.gif" alt="" />
              </div>

              <div className="hero-clyde">
                <LottieArt src="/discord/lottie/clyde.json" />
              </div>
            </div>
          </div>
        </section>

        <div className="marquee-band" aria-hidden="true">
          <div className="marquee-track">
            {[0, 1].map((copy) => (
              <div className="marquee-content" key={copy}>
                {MARQUEE.map((word) => (
                  <span className="marquee-word" key={`${copy}-${word}`}>
                    {word}
                    <img src="/discord/star-sm.svg" alt="" />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>

        <section className="home-section" id="games">
          <div className="home-section-inner">
            <div className="section-head">
              <div className="section-head-copy">
                <p className="section-kicker">Two ways to ruin a lecture hall</p>
                <h2 className="section-title">Pick your chaos</h2>
              </div>
              <p className="section-lede">
                The same room code runs both games. Start with a rope pull, switch to quiz rounds, or
                hand the projector to a friend.
              </p>
            </div>

            <div className="game-grid">
              <article className="game-card game-card-tug">
                <img className="game-card-art" src="/discord/art/wumpus.webp" alt="" />
                <div className="game-card-body">
                  <span className="game-card-tag">
                    <Users size={12} aria-hidden="true" /> Teams of 5
                  </span>
                  <h3 className="game-card-title">Tug of War</h3>
                  <p>
                    Two crews, one rope. Every correct answer drags it closer to your side — the whole
                    room watches the line move in real time.
                  </p>
                  <Link className="btn" to="/admin">
                    Host a pull <ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </article>

              <article className="game-card game-card-quiz">
                <img className="game-card-art" src="/discord/art/quests.webp" alt="" />
                <div className="game-card-body">
                  <span className="game-card-tag">
                    <Zap size={12} aria-hidden="true" /> Solo · speed scored
                  </span>
                  <h3 className="game-card-title">Live Quiz</h3>
                  <p>
                    Questions land on every phone at once. Answer fast, climb the board, and watch the
                    reveal hit the projector together.
                  </p>
                  <Link className="btn" to="/admin">
                    Host a quiz <ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="home-section" id="how">
          <div className="home-section-inner">
            <div className="section-head">
              <div className="section-head-copy">
                <p className="section-kicker">Three taps to showtime</p>
                <h2 className="section-title">From code to chaos</h2>
              </div>
              <p className="section-lede">
                No installs, no accounts for players. The host does the setup once; everyone else
                just types six characters.
              </p>
            </div>

            <div className="steps-grid">
              <article className="step-card">
                <span className="step-num">01</span>
                <span className="step-icon">
                  <Gamepad2 size={22} aria-hidden="true" />
                </span>
                <h3>Create a room</h3>
                <p>
                  Sign in to the admin console, pick Tug of War or Live Quiz, and load a question
                  bank. Presets are ready if you are in a hurry.
                </p>
              </article>

              <article className="step-card">
                <span className="step-num">02</span>
                <span className="step-icon">
                  <QrCode size={22} aria-hidden="true" />
                </span>
                <h3>Share the code</h3>
                <p>
                  The projector shows a QR code and the six-character room code. Players scan or type
                  it — no app store detour.
                </p>
              </article>

              <article className="step-card">
                <span className="step-num">03</span>
                <span className="step-icon">
                  <Smartphone size={22} aria-hidden="true" />
                </span>
                <h3>Play on your phone</h3>
                <p>
                  Tap an answer, watch the rope shift, and see the leaderboard land. Big targets, one
                  thumb, zero horizontal scrolling.
                </p>
              </article>
            </div>
          </div>
        </section>

        <section className="home-section" aria-label="Arena by the numbers">
          <div className="home-section-inner stats-grid">
            <div className="stat-card">
              <span className="stat-value">{FIGHTERS.length}</span>
              <span className="stat-label">Original fighters, five per side, each with a shelf card.</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">2</span>
              <span className="stat-label">Games behind one room code — rope pull or live quiz.</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">5v5</span>
              <span className="stat-label">Max players per rope team. Phones in, excuses out.</span>
            </div>
          </div>
        </section>

        <section className="home-section">
          <div className="home-section-inner">
            <div className="cta-band">
              <img className="cta-art left" src="/discord/art/nelly.webp" alt="" aria-hidden="true" />
              <img className="cta-art right" src="/discord/art/clyde-cube.webp" alt="" aria-hidden="true" />
              <img className="cta-star a" src="/discord/star-lg.svg" alt="" aria-hidden="true" />
              <img className="cta-star b" src="/discord/star-sm.svg" alt="" aria-hidden="true" />
              <h2>Your crew is waiting.</h2>
              <p>Spin up a room, share the code, and let the arena do the rest.</p>
              <div className="cta-actions">
                <Link className="btn" to="/admin">
                  Host a room <ArrowRight size={17} aria-hidden="true" />
                </Link>
                <a className="btn btn-secondary" href="#join">
                  Join with a code
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer" id="about">
        <div className="footer-inner">
          <div className="footer-top">
            <div className="footer-brand">
              <Brand />
              <p>
                Two campus games, one shared arena. Built serverless for NIMBUS Buildathon 2.0 —
                projector on the wall, phones in every hand.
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
              <a href="#how">Projector view</a>
              <a href="#how">Question bank</a>
            </div>

            <div className="footer-col">
              <h3>More</h3>
              <a href="#about">About NIMBUS</a>
              <a href="#games">The collection</a>
              <a href="#how">Scoring</a>
              <a href="#join">Room codes</a>
            </div>
          </div>

          <div className="footer-wordmark" aria-hidden="true">
            NIMBUS
          </div>

          <div className="footer-bottom">
            <span>Built for NIMBUS Buildathon 2.0 · Serverless, realtime, campus-ready.</span>
            <span>Visual language inspired by Discord&apos;s marketing site.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
