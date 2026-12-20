import type { Graphics } from "pixi.js";
import {
  fanMetrics,
  fanCenter,
  fanControls,
  world,
  type Shape,
} from "@itagan/venue-model";
export function drawFan(
  g: Graphics,
  b: Shape["b"],
  unit: number,
  active: boolean,
  group = false,
) {
  const { angle, radius, outer } = fanMetrics(b);
  const mid = (outer + radius) / 2;
  const path: number[] = [];
  for (const r of [outer + 9, Math.max(0, radius - 9)]) {
    for (let i = 0; i <= 64; i++) {
      const a = (r > mid ? 1 : -1) * angle * (i / 64 - 0.5);
      const p = world(b, { x: r * Math.sin(a), y: r * Math.cos(a) - mid });
      path.push(p.x, p.y);
    }
  }
  const green = "#08776d";
  g.poly(path)
    .fill({ color: green, alpha: 0.065 })
    .stroke({ width: 1.6 * unit, color: green });
  if (!active) return;
  const controls = fanControls(b, unit);
  const center = fanCenter(b);
  g.circle(center.x, center.y, 3 * unit).fill(green);
  const turn = world(b, controls.turn),
    inner = world(b, controls.inner);
  g.moveTo(turn.x, turn.y)
    .lineTo(inner.x, inner.y)
    .stroke({ color: green, width: 1.5 * unit });
  for (const [key, v] of Object.entries(controls)) {
    const { x, y } = world(b, v);
    const edge = key === "left" || key === "right",
      rotate = key === "turn";
    if (group && edge) continue;
    g.circle(x, y, 6 * unit)
      .fill(rotate ? "white" : edge ? "#dc6817" : green)
      .stroke({ color: rotate ? green : "white", width: 1.8 * unit });
    if (!rotate) g.circle(x, y, 1.7 * unit).fill("white");
  }
}
