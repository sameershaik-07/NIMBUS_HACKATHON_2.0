import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";

interface MenuLink {
  label: string;
  note?: string;
  href: string;
}

interface MenuColumn {
  title: string;
  links: MenuLink[];
}

interface Menu {
  id: string;
  label: string;
  columns: MenuColumn[];
  decor: string;
  decorAlt: string;
  decorClass?: string;
}

const MENUS: Menu[] = [
  {
    id: "play",
    label: "Play",
    decor: "/discord/art/wumpus.webp",
    decorAlt: "",
    decorClass: "is-wide",
    columns: [
      {
        title: "Pick a game",
        links: [
          { label: "Tug of War", note: "Two teams, one rope", href: "/#games" },
          { label: "Live Quiz", note: "Buzz in before the clock", href: "/#games" },
        ],
      },
      {
        title: "Your shelf",
        links: [
          { label: "Join a room", note: "Six-character code", href: "/#join" },
          { label: "The collection", note: "Blind-box fighters", href: "/#games" },
        ],
      },
    ],
  },
  {
    id: "host",
    label: "Host",
    decor: "/discord/art/clyde-cube.webp",
    decorAlt: "",
    columns: [
      {
        title: "Run the room",
        links: [
          { label: "Admin console", note: "Sign in and create", href: "/admin" },
          { label: "Projector view", note: "Rope, board and QR", href: "/admin" },
        ],
      },
      {
        title: "Prep the bank",
        links: [
          { label: "Question bank", note: "CSV or JSON upload", href: "/admin" },
          { label: "Game presets", note: "Start in seconds", href: "/admin" },
        ],
      },
    ],
  },
  {
    id: "how",
    label: "How it works",
    decor: "/discord/art/nelly.webp",
    decorAlt: "",
    decorClass: "is-tall",
    columns: [
      {
        title: "The games",
        links: [
          { label: "Pull the rope", note: "Every correct answer drags it", href: "/#how" },
          { label: "Climb the board", note: "Speed-scored quiz rounds", href: "/#how" },
        ],
      },
      {
        title: "The setup",
        links: [
          { label: "One room code", note: "No app, no account", href: "/#how" },
          { label: "Every screen", note: "Projector plus phones", href: "/#how" },
        ],
      },
    ],
  },
];

function BrandMark() {
  const raw = useId();
  const gid = `brand-${raw.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg className="brand-mark" viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="#35ed7e" />
          <stop offset="0.48" stopColor="#5865f2" />
          <stop offset="1" stopColor="#ec48bd" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill={`url(#${gid})`} />
      <path
        d="M14 34V14l20 20V14"
        fill="none"
        stroke="#fff"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="37" cy="11" r="2.6" fill="#fff" />
    </svg>
  );
}

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="NIMBUS Arena home">
      <BrandMark />
      <span className="brand-word">
        NIMBUS <small>ARENA</small>
      </span>
    </Link>
  );
}

export function SiteNav() {
  const [open, setOpen] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!mobile) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobile]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        setMobile(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const close = () => {
    setOpen(null);
    setMobile(false);
  };

  return (
    <>
      <div className={`nav-blur ${open || mobile ? "is-open" : ""}`} onClick={close} aria-hidden="true" />
      <header className={`site-nav ${scrolled || open || mobile ? "is-scrolled is-open" : ""}`}>
        <div className="site-nav-inner">
          <Brand />

          <ul className="nav-links" aria-label="Primary">
            {MENUS.map((menu) => {
              const isOpen = open === menu.id;
              return (
                <li
                  key={menu.id}
                  className={`nav-item ${isOpen ? "is-open" : ""}`}
                  onMouseEnter={() => setOpen(menu.id)}
                  onMouseLeave={() => setOpen(null)}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(null);
                  }}
                >
                  <button
                    type="button"
                    className="nav-trigger"
                    aria-expanded={isOpen}
                    aria-controls={`nav-panel-${menu.id}`}
                    onClick={() => setOpen(isOpen ? null : menu.id)}
                    onFocus={() => setOpen(menu.id)}
                  >
                    {menu.label}
                    <ChevronDown className="nav-chevron" aria-hidden="true" />
                  </button>

                  <div className="nav-panel" id={`nav-panel-${menu.id}`}>
                    <div className="nav-panel-grid">
                      {menu.columns.map((col) => (
                        <div key={col.title}>
                          <p className="nav-panel-title">{col.title}</p>
                          {col.links.map((link) => (
                            <a key={link.label} href={link.href} onClick={close}>
                              <span>
                                {link.label}
                                {link.note && <small>{link.note}</small>}
                              </span>
                              <ArrowUpRight className="nav-panel-arrow" aria-hidden="true" />
                            </a>
                          ))}
                        </div>
                      ))}
                    </div>
                    <img className={`nav-decor ${menu.decorClass ?? ""}`} src={menu.decor} alt={menu.decorAlt} />
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="nav-actions">
            <Link className="nav-login" to="/admin">
              Log in
            </Link>
            <a className="nav-cta" href="/#join">
              Join a room
            </a>
            <button
              type="button"
              className="nav-burger"
              aria-label={mobile ? "Close menu" : "Open menu"}
              aria-expanded={mobile}
              onClick={() => {
                setMobile((m) => !m);
                setOpen(null);
              }}
            >
              {mobile ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      {mobile && (
        <nav className="nav-mobile" aria-label="Mobile">
          <a href="/#games" onClick={close}>
            Play <span>Two games</span>
          </a>
          <a href="/#how" onClick={close}>
            How it works <span>Three steps</span>
          </a>
          <Link to="/admin" onClick={close}>
            Host a room <span>Admin console</span>
          </Link>
          <a href="/#about" onClick={close}>
            About NIMBUS <span>Buildathon 2.0</span>
          </a>
          <a className="nav-cta" href="/#join" onClick={close}>
            Join with a code <ArrowUpRight size={18} aria-hidden="true" />
          </a>
        </nav>
      )}
    </>
  );
}
