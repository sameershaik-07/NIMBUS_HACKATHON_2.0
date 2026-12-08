interface Props {
  busy: string;
  onStart: () => void;
  onNext: () => void;
  onLock: () => void;
  onFinish: () => void;
}

export function ControlsBar({ busy, onStart, onNext, onLock, onFinish }: Props) {
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h2>Controls</h2>
      <div className="opt-grid controls-grid">
        <button className="btn" type="button" disabled={!!busy} onClick={onStart}>
          {busy === "start" ? "…" : "Start"}
        </button>
        <button className="btn btn-secondary" type="button" disabled={!!busy} onClick={onNext}>
          {busy === "next" ? "…" : "Next"}
        </button>
        <button className="btn btn-secondary" type="button" disabled={!!busy} onClick={onLock}>
          {busy === "lock" ? "…" : "Reveal / lock"}
        </button>
        <button className="btn btn-secondary" type="button" disabled={!!busy} onClick={onFinish}>
          {busy === "finish" ? "…" : "Finish"}
        </button>
      </div>
    </div>
  );
}
