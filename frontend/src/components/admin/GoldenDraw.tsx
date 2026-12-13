import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { characterSrc, TEAMS } from "../art/Characters";
import { drawGoldenSticker, STICKERS, stickerById, type Sticker } from "../../game/collection";

/** Host-only finale flourish: reveal one rare mascot sticker. */
export function GoldenDraw({ onDraw }: { onDraw: (stickerId: string) => void }) {
  const [drawing, setDrawing] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  function draw(): void {
    setDrawing(true);
    setResult(null);
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
      setResult(STICKERS[Math.floor(Math.random() * STICKERS.length)].id);
      if (ticks > 12) {
        clearInterval(timer);
        const final = drawGoldenSticker();
        setResult(final.id);
        setDrawing(false);
        onDraw(final.id);
      }
    }, 90);
    timerRef.current = timer;
  }

  const sticker: Sticker | null = result ? stickerById(result) : null;
  return (
    <section className="golden-draw">
      <div className="golden-copy">
        <p className="eyebrow">Closing ceremony</p>
        <h2>Golden mascot draw</h2>
        <p>One rare mascot card for the room. Draw it live, or award it to the player who made the room laugh.</p>
      </div>
      <div className="golden-stage" aria-live="polite">
        {sticker ? (
          <>
            <img src={characterSrc(sticker.team, sticker.pose)} alt="" className={drawing ? "is-shuffling" : ""} />
            <span>
              {drawing ? "Drawing…" : `${sticker.name} · ${sticker.title}`}
              <small>{TEAMS[sticker.team].name}</small>
            </span>
          </>
        ) : (
          <span className="golden-placeholder">
            <Sparkles size={20} aria-hidden="true" /> The album is watching
          </span>
        )}
      </div>
      <button className="btn btn-secondary" type="button" disabled={drawing} onClick={draw}>
        {drawing ? "Drawing…" : "Draw a rare sticker"}
      </button>
    </section>
  );
}
