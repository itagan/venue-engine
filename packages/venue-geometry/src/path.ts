import type { PointXY } from "./index";
import { VenueError } from "./errors";

// Catmull–Rom through the user anchors, resampled by cumulative arc length.
export function samplePath(points: PointXY[], gap: number, count?: number) {
  if (
    points.length < 2 ||
    points.length > 64 ||
    !points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  )
    throw new VenueError("INVALID_ARGUMENT", "曲线需要 2–64 个控制点");
  const samples = [{ ...points[0], distance: 0 }];
  let length = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i - 1] ?? points[i],
      b = points[i],
      c = points[i + 1],
      d = points[i + 2] ?? c;
    const steps = Math.min(
      256,
      Math.max(24, Math.ceil(Math.hypot(c.x - b.x, c.y - b.y) / 3)),
    );
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      function at(k: "x" | "y") {
        return (
          b[k] +
          0.5 *
            t *
            (c[k] -
              a[k] +
              t *
                (2 * a[k] -
                  5 * b[k] +
                  4 * c[k] -
                  d[k] +
                  t * (-a[k] + 3 * b[k] - 3 * c[k] + d[k])))
        );
      }
      const x = at("x"),
        y = at("y"),
        last = samples[samples.length - 1];
      const step = Math.hypot(x - last.x, y - last.y);
      if (step < 1e-7) continue;
      length += step;
      samples.push({ x, y, distance: length });
    }
  }
  if (!length) throw new VenueError("INVALID_ARGUMENT", "请拉开控制点");
  const n = count ?? Math.max(2, Math.round(length / gap) + 1);
  if (n > 150 || n < 2 || !Number.isInteger(n))
    throw new VenueError(
      "INVALID_ARGUMENT",
      "每条曲线支持 2–150 座，请调整座距或分段绘制",
    );
  let j = 1;
  return Array.from({ length: n }, (_, i) => {
    const goal = (length * i) / (n - 1);
    while (j < samples.length - 1 && samples[j].distance < goal) j++;
    const a = samples[j - 1],
      b = samples[j],
      f = (goal - a.distance) / (b.distance - a.distance);
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  });
}
