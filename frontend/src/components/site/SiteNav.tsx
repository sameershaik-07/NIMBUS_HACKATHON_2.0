import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { Brand } from "./Brand";

const LINKS = [
  { label: "The games", href: "/#games" },
  { label: "How it works", href: "/#how" },
  { label: "Host a room", href: "/admin" },
];

export function SiteNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className={`site-nav ${scrolled ? "is-scrolled" : ""}`}>
        <div className="shell site-nav-inner">
          <Brand />
          <nav className="site-links" aria-label="Primary">
            {LINKS.map((link) =>
              link.href.startsWith("/#") ? (
                <a key={link.href} href={link.href}>
                  {link.label}
                </a>
              ) : (
                <Link key={link.href} to={link.href}>
                  {link.label}
                </Link>
              ),
            )}
          </nav>
          <div className="site-nav-actions">
            <Link className="nav-host" to="/admin">
              Host sign in
            </Link>
            <a className="btn btn-sm nav-join" href="/#join">
              Join a room <ArrowUpRight size={15} aria-hidden="true" />
            </a>
            <button
              type="button"
              className="nav-burger"
              aria-label={open ? "Close menu" : "Open menu"}
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      {open && (
        <nav className="mobile-menu" aria-label="Mobile">
          <div className="shell mobile-menu-inner">
            {LINKS.map((link) =>
              link.href.startsWith("/#") ? (
                <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
                  {link.label}
                </a>
              ) : (
                <Link key={link.href} to={link.href} onClick={() => setOpen(false)}>
                  {link.label}
                </Link>
              ),
            )}
            <a className="btn btn-block" href="/#join" onClick={() => setOpen(false)}>
              Join with a room code
            </a>
          </div>
        </nav>
      )}
    </>
  );
}
