/** Haptics — vibration mirrors score events. No-ops where unsupported. */

function buzz(pattern: number | number[]): void {
  try {
    if ("vibrate" in navigator) navigator.vibrate(pattern);
  } catch {
    /* ignore */
  }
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
