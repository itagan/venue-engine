import type { Graphics } from "pixi.js";
import { VenueError } from "@itagan/venue-geometry";
/** Append a closed outline in local drawing units. The caller supplies the stroke. */
export function drawDashedPolygon(
  g: Graphics,
  points: readonly { x: number; y: number }[],
  dash = 7,
  gap = 4,
) {
  if (points.length < 2) return;
  if (!Number.isFinite(dash + gap) || dash <= 0 || gap < 0)
    throw new VenueError("INVALID_ARGUMENT", "虚线长度无效");
  // Walk the closed outline and restart the pen at every dash boundary.
  let draw = true,
    left = dash;
  const n = points.length;
  g.moveTo(points[0].x, points[0].y);
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % n];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    // Avoid unbounded tessellation for subpixel dashes or extreme zoom.
    if (length / (dash + gap) > 8192) {
      g.lineTo(b.x, b.y);
      continue;
    }
    let at = 0;
    while (at < length) {
      const step = Math.min(left, length - at);
      at += step;
      left -= step;
      const x = a.x + ((b.x - a.x) * at) / length,
        y = a.y + ((b.y - a.y) * at) / length;
      if (draw) g.lineTo(x, y);
      else g.moveTo(x, y);
      if (left <= 1e-9) {
        draw = !draw;
        left = draw ? dash : gap;
        if (!draw && gap === 0) {
          draw = true;
          left = dash;
        }
      }
    }
  }
}
