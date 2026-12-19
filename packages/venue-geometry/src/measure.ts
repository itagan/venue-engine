// Adapted from smart-seating-platform c16e4ae, apps/admin-web/src/venue-measure.ts
/** Measurement overlay math: pure visual annotations. Never scene state, never history, never a check result. */
export type Point = { x: number; z: number };

/** 两点欧氏距离（毫米取整）。 */
export function pointDistance(a: Point, b: Point): number {
  if (![a.x, a.z, b.x, b.z].every(Number.isFinite)) return Number.NaN;
  return Math.round(Math.hypot(b.x - a.x, b.z - a.z) * 1000) / 1000;
}
