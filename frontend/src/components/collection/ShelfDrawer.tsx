import { useEffect, useState } from "react";
import { FIGHTERS } from "../../game/characters";
import { FigureCard } from "./FigureCard";

const KEY = "nimbus.shelf.v1";

function loadShelf(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Player's Shelf: collectible figures earned per finished event. */
export function ShelfDrawer() {
  const [open, setOpen] = useState(false);
  const [owned, setOwned] = useState<string[]>(() => loadShelf());

  useEffect(() => {
    if (!open) setOwned(loadShelf());
  }, [open ]);

  return (
    <div className="shelf">
      <button type="button" className="btn btn-secondary shelf-toggle" onClick={() => setOpen((o) => !o)}>
        {open ? "Close Shelf" : `My Shelf (${owned.length}/${FIGHTERS.length})`}
      </button>
      {open && (
        <div className="card" style={{ marginTop: 8 }}>
          <div className="figure-grid">
            {FIGHTERS.map((f) => (
              <FigureCard key={f.id} fighter={f} owned={owned.includes(f.id)} />
            ))}
          </div>
          <p className="muted">Finish events to earn blind-box pulls. Golden figure drawn at the finale.</p>
        </div>
      )}
    </div>
  );
}

/** Award a blind-box pull after a finished event (client-side collection). */
export function awardPull(): string {
  const pool = FIGHTERS.flatMap((f) =>
    f.rarity === "epic" ? [f.id] : f.rarity === "rare" ? [f.id, f.id, f.id] : [f.id, f.id, f.id, f.id, f.id, f.id],
  );
  const pick = pool[Math.floor(Math.random() * pool.length)];
  try {
    const owned = new Set(loadShelf());
    owned.add(pick);
    localStorage.setItem(KEY, JSON.stringify([...owned]));
  } catch {
    /* ignore */
  }
  return pick;
}
