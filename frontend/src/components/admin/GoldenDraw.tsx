import { useState } from "react";
import { FIGHTERS } from "../../game/characters";

/** Admin Golden Draw: picks the chase figure live at the finale. */
export function GoldenDraw({ onDraw }: { onDraw: (fighterId: string) => void }) {
  const [drawing, setDrawing] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  function draw(): void {
    setDrawing(true);
    setResult(null);
    const pool = FIGHTERS.flatMap((f) =>
      f.rarity === "epic" ? [f.id, f.id, f.id] : f.rarity === "rare" ? [f.id, f.id] : [f.id],
    );
    let ticks = 0;
    const t = setInterval(() => {
      ticks += 1;
      setResult(pool[Math.floor(Math.random() * pool.length)]);
      if (ticks > 12) {
        clearInterval(t);
        const final = pool[Math.floor(Math.random() * pool.length)];
        setResult(final);
        setDrawing(false);
        onDraw(final);
      }
    }, 90);
  }

  const fighter = FIGHTERS.find((f) => f.id === result);
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h2>Golden Draw</h2>
      <p>Pull the chase figure live — the reveal lands on every screen at once.</p>
      <button className="btn" type="button" disabled={drawing} onClick={draw}>
        {drawing ? "Drawing…" : "Draw the golden figure"}
      </button>
      {result && fighter && (
        <p className="winner-golden" aria-live="polite">
          {drawing ? "…" : "Drawn:"} <strong>{fighter.name}</strong> · {fighter.title}
        </p>
      )}
    </div>
  );
}
