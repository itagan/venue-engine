// Adapted from smart-seating-platform c16e4ae, apps/admin-web/src/venue-ruler.ts
/** Screen-space ruler ticks for the 2D canvas viewport; display-only, never scene state. */

export type RulerTick = {
  /** World coordinate (meters) of the tick. */
  value: number;
  /** Formatted label; empty for minor ticks. */
  label: string;
  major: boolean;
};

const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

/** Meters formatted with at most one decimal, trailing zeros trimmed ("3", "3.5"). */
export function formatMeter(value: number) {
  return String(Math.round(value * 10) / 10);
}

/**
 * Ticks covering the visible world span [start, end]. The step is the smallest
 * of {0.1…100} whose screen spacing (step × pxPerMeter) reaches minTickPx;
 * minor ticks sit at step/5 when they keep at least minorPx screen spacing.
 */
export function rulerTicks(
  start: number,
  end: number,
  pxPerMeter: number,
  minTickPx = 48,
  minorPx = 9,
): RulerTick[] {
  if (
    !Number.isFinite(pxPerMeter) ||
    pxPerMeter <= 0 ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !(end > start)
  )
    return [];
  const step =
    STEPS.find((s) => s * pxPerMeter >= minTickPx) ??
    Math.ceil(minTickPx / pxPerMeter / 100) * 100;
  const ticks: RulerTick[] = [];
  const firstMajor = Math.floor(start / step) * step;
  for (let v = firstMajor; v <= end + 1e-9; v += step) {
    const value = Math.round(v * 1000) / 1000;
    if (value >= start)
      ticks.push({ value, label: formatMeter(value), major: true });
    const minor = step / 5;
    for (let m = value + minor; m < value + step - 1e-9 && m <= end; m += minor)
      if (m >= start && minor * pxPerMeter >= minorPx)
        ticks.push({
          value: Math.round(m * 1000) / 1000,
          label: "",
          major: false,
        });
  }
  return ticks;
}
