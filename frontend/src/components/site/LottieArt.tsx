import { useEffect, useRef } from "react";
import lottie, { type AnimationItem } from "lottie-web";

interface Props {
  src: string;
  className?: string;
  loop?: boolean;
  autoplay?: boolean;
  label?: string;
}

/**
 * Thin lottie-web wrapper for the Discord-style character animations.
 * Decorative by default; pass `label` when the animation carries meaning.
 */
export function LottieArt({ src, className = "", loop = true, autoplay = true, label }: Props) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = host.current;
    if (!node) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let anim: AnimationItem | null = null;

    try {
      anim = lottie.loadAnimation({
        container: node,
        renderer: "svg",
        loop,
        autoplay: autoplay && !reduced,
        path: src,
        rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
      });
      if (reduced) {
        anim.addEventListener("DOMLoaded", () => anim?.goToAndStop(0, true));
      }
    } catch {
      /* Motion is decoration; never let it take the page down. */
    }

    return () => {
      anim?.destroy();
      node.replaceChildren();
    };
  }, [src, loop, autoplay]);

  return (
    <div
      ref={host}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
