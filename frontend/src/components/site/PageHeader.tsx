import type { ReactNode } from "react";
import { Brand } from "./Brand";

interface Props {
  code?: string;
  mode?: string;
  right?: ReactNode;
  status?: "live" | "polling" | null;
}

/** Compact branded header for join / play / admin flows. */
export function PageHeader({ code, mode, right, status }: Props) {
  return (
    <header className="page-header">
      <Brand compact />
      <div className="page-header-meta">
        {status && (
          <span className={`connection-chip connection-${status}`}>
            <span className="connection-dot" aria-hidden="true" />
            {status === "live" ? "Live" : "Updating"}
          </span>
        )}
        {mode && <span className="page-mode">{mode}</span>}
        {code && (
          <span className="code-chip" aria-label={`Room ${code}`}>
            {code}
          </span>
        )}
        {right}
      </div>
    </header>
  );
}
