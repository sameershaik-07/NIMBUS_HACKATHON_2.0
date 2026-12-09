/** Haptics — vibration mirrors score events. No-ops where unsupported. */

function buzz(pattern: number | number[]): void {
  try {
    // Chrome logs a console error when vibrate() is called without a prior
    // user gesture (e.g. on a realtime event). Only buzz after interaction.
    if (!("vibrate" in navigator)) return;
    if (!hasInteracted()) return;
    navigator.vibrate(pattern);
  } catch {
    /* ignore */
  }
}

let interacted = false;

if (typeof window !== "undefined") {
  const mark = () => {
    interacted = true;
  };
  window.addEventListener("pointerdown", mark, { passive: true });
  window.addEventListener("keydown", mark);
}

function hasInteracted(): boolean {
  return interacted;
}

export const haptics = {
  tap(): void {
    buzz(12);
  },
  correct(): void {
    buzz([20, 40, 30]);
  },
  wrong(): void {
    buzz(60);
  },
  teamScore(): void {
    buzz([15, 30, 15]);
  },
  win(): void {
    buzz([30, 50, 30, 50, 80]);
  },
};
