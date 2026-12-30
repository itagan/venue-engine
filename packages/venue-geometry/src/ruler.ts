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
 * Oversized views coarsen the major step to bound work to 10,000 intervals.
 */
export function rulerTicks(
  start: number,
  end: number,
  pxPerMeter: number,
  minTickPx = 48,
  minorPx = 9,
): RulerTick[] {
  if (
    ![start, end, pxPerMeter].every(Number.isFinite) ||
    pxPerMeter <= 0 ||
    end <= start
  )
    return [];
  const preferred =
    STEPS.find((s) => s * pxPerMeter >= minTickPx) ??
    Math.ceil(minTickPx / pxPerMeter / 100) * 100;
  const step =
    preferred * Math.max(1, Math.ceil((end - start) / preferred / 10000));
  if (!Number.isFinite(step)) return [];
  const divisions = (step / 5) * pxPerMeter >= minorPx ? 5 : 1;
  // Integer indices prevent decimal drift and loops that never advance at
  // large coordinates. A ruler is screen-space only, not a data export.
  const first = Math.floor(start / step) * divisions;
  // Keep the original endpoint tolerance for e.g. -6 + 6.1 ≈ 0.1.
  const limit = end + 1e-9;
  const last = Math.floor((limit / step) * divisions);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return [];
  const ticks: RulerTick[] = [];
  for (let i = first; i <= last; i++) {
    const value = Math.round((i * step * 1000) / divisions) / 1000;
    if (!(value >= start && value <= limit)) continue;
    const major = i % divisions === 0;
    ticks.push({ value, label: major ? formatMeter(value) : "", major });
  }
  return ticks;
}
