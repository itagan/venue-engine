import { world, type Point } from "@itagan/venue-geometry";
type Shape = {
  b: Point & { rotation: number };
  w: number;
  h: number;
  cy: number;
};
export function box(a: Point, b: Point) {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y),
    w = Math.abs(a.x - b.x),
    h = Math.abs(a.y - b.y);
  return {
    x,
    y,
    w,
    h,
    contains: (p: Point) =>
      p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h,
  };
}

type Axis = "x" | "y";
type Bounds = { x: [number, number]; y: [number, number] };
export type Guide = { from: Point; to: Point; gap?: number; seam?: boolean };
export function selectionBounds(shapes: Shape[]): Bounds {
  const x: [number, number] = [Infinity, -Infinity],
    y: [number, number] = [Infinity, -Infinity];
  for (const o of shapes)
    for (const a of [-o.w / 2, o.w / 2])
      for (const b of [-o.h / 2, o.h / 2]) {
        const p = world(o.b, { x: a, y: b + o.cy });
        x[0] = Math.min(x[0], p.x);
        x[1] = Math.max(x[1], p.x);
        y[0] = Math.min(y[0], p.y);
        y[1] = Math.max(y[1], p.y);
      }
  return { x, y };
}
const axes: Axis[] = ["x", "y"];
const anchors = ([lo, hi]: number[]) => [lo, (lo + hi) / 2, hi];
function line(
  axis: Axis,
  a: number,
  b: number,
  c: number,
  d: number,
  gap?: number,
): Guide {
  const point = (u: number, v: number) =>
    axis === "x" ? { x: u, y: v } : { x: v, y: u };
  return { from: point(a, b), to: point(c, d), gap };
}
export function align(
  moving: Bounds,
  targets: Bounds[],
  delta: Point,
  tolerance: number,
  only?: "x" | "y",
) {
  const guides: Guide[] = [];
  for (const axis of axes) {
    if (only && axis !== only) continue;
    const other = axis === "x" ? "y" : "x";
    let best = tolerance,
      adjust = 0,
      guide: Guide | undefined;
    for (const t of targets)
      for (const a of anchors(moving[axis]))
        for (const b of anchors(t[axis])) {
          const correction = b - a - delta[axis];
          if (Math.abs(correction) >= best) continue;
          best = Math.abs(correction);
          adjust = correction;
          guide = line(
            axis,
            b,
            Math.min(t[other][0], moving[other][0] + delta[other]) - 10,
            b,
            Math.max(t[other][1], moving[other][1] + delta[other]) + 10,
          );
        }
    if (guide) guides.push(guide);
    delta[axis] += adjust;
  }
  for (const axis of axes) {
    const other = axis === "x" ? "y" : "x";
    const [lo, hi] = moving[axis].map((v) => v + delta[axis]);
    for (const side of [-1, 1]) {
      let nearest: Guide | undefined;
      for (const t of targets) {
        const start = Math.max(t[other][0], moving[other][0] + delta[other]),
          end = Math.min(t[other][1], moving[other][1] + delta[other]);
        if (end < start) continue;
        const a = side === 1 ? hi : lo,
          b = side === 1 ? t[axis][0] : t[axis][1],
          gap = side * (b - a);
        if (gap < 0.01 || gap >= (nearest?.gap ?? Infinity)) continue;
        nearest = line(axis, a, (start + end) / 2, b, (start + end) / 2, gap);
      }
      if (nearest) guides.push(nearest);
    }
  }
  return { delta, guides };
}

/** @deprecated Use selectionBounds for drawing-plane selection. */
export const bounds = selectionBounds;
