import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { loadStickers, STICKERS, STICKERS_EVENT } from "../../game/collection";
import { FigureCard } from "./FigureCard";

/** Player's sticker album: one mascot pose unlocked per finished match. */
export function ShelfDrawer() {
  const [open, setOpen] = useState(false);
  const [owned, setOwned] = useState<string[]>(() => loadStickers());

  useEffect(() => {
    const sync = () => setOwned(loadStickers());
    window.addEventListener(STICKERS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(STICKERS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    if (!open) setOwned(loadStickers());
  }, [open]);

  return (
    <div className="shelf">
      <button type="button" className="btn btn-secondary shelf-toggle" onClick={() => setOpen((value) => !value)}>
        <BookOpen size={16} aria-hidden="true" />
        {open ? "Close album" : `Sticker album (${owned.length}/${STICKERS.length})`}
      </button>
      {open && (
        <div className="shelf-body">
          <div className="sticker-grid">
            {STICKERS.map((sticker) => (
              <FigureCard key={sticker.id} sticker={sticker} owned={owned.includes(sticker.id)} />
            ))}
          </div>
          <p className="shelf-note">
            Finish a match to earn one mascot sticker. The album lives on this phone; the game does not depend on it.
          </p>
        </div>
      )}
    </div>
  );
}
