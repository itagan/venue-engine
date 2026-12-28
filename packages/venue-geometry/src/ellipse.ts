import type { PointXY } from "./index";
export type Ellipse = { a: number; b: number; start: number; end: number };
export function ovalPoint(e: Ellipse, t: number) {
  const x = e.a * Math.sin(t),
    y = e.b * Math.cos(t);
  const angle = Math.atan2(e.b * Math.sin(t), e.a * Math.cos(t));
  return { x, y, angle };
}
// Draw parallel offsets along the local normal. Sample arc length, not the
// parameter angle, to keep spacing constant even around the tight ends.
export function ovalRow(e: Ellipse, offset: number) {
  const mid = ovalPoint(e, (e.start + e.end) / 2);
  const c = Math.cos(mid.angle),
    s = Math.sin(mid.angle);
  let length = 0;
  const points: { x: number; y: number; angle: number; length: number }[] = [];
  for (let i = 0; i <= 96; i++) {
    const p = ovalPoint(e, e.start + ((e.end - e.start) * i) / 96);
    const dx = p.x - mid.x + offset * Math.sin(p.angle),
      dy = p.y - mid.y + offset * Math.cos(p.angle);
    const x = c * dx - s * dy,
      y = s * dx + c * dy;
    if (i) length += Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
    const a = p.angle - mid.angle;
    points.push({ x, y, angle: Math.atan2(Math.sin(a), Math.cos(a)), length });
  }
  function at(
    fraction: number,
  ): PointXY & { angle: number; parameter: number } {
    const d = length * fraction;
    let lo = 0,
      hi = points.length - 1;
    while (hi - lo > 1) {
      const i = (lo + hi) >> 1;
      if (points[i].length < d) lo = i;
      else hi = i;
    }
    const a = points[lo],
      b = points[hi],
      u = (d - a.length) / (b.length - a.length);
    return {
      parameter: e.start + ((e.end - e.start) * (lo + u)) / 96,
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      angle: a.angle + (b.angle - a.angle) * u,
    };
  }
  return { length, at };
}
export function ovalTurn(e: Ellipse) {
  return (
    (ovalPoint(e, e.end).angle - ovalPoint(e, e.start).angle + 2 * Math.PI) %
    (2 * Math.PI)
  );
}
