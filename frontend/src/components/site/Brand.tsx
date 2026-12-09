import { Link } from "react-router-dom";

/** Brand mark: an N cut through a rope loop, in the supplied mascot palette. */
export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <svg className="brand-mark" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <circle cx="24" cy="24" r="21.5" fill="var(--purple)" stroke="var(--ink)" strokeWidth="2.5" />
      <path
        d="M14.5 33V15.5L33.5 33V15"
        fill="none"
        stroke="var(--paper-raised)"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="37" cy="11" r="4.2" fill="var(--gold)" stroke="var(--ink)" strokeWidth="2" />
    </svg>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className={`brand ${compact ? "brand-compact" : ""}`} aria-label="NIMBUS Arena home">
      <BrandMark size={compact ? 32 : 38} />
      <span className="brand-word">
        NIMBUS <span className="brand-badge">Arena</span>
      </span>
    </Link>
  );
}
