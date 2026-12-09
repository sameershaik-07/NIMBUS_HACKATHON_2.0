import type { ReactNode } from "react";
import { Brand } from "./SiteNav";
import { ModeChip } from "./DemoBar";

interface Props {
  code?: string;
  mode?: string;
  right?: ReactNode;
}

/** Compact branded header for the join / play / admin flows. */
export function PageHeader({ code, mode, right }: Props) {
  return (
    <header className="page-header">
      <Brand />
      <div className="page-header-meta">
        <ModeChip />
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
