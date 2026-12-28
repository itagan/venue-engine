import {
  ovalRow,
  transform,
  world,
  type PointXY,
} from "@itagan/venue-geometry";
import { fanMetrics, type Block } from "./base";
import { overlapsFan } from "./stands";

export function standEdge(b: Block, side: number) {
  const depth = (b.rows - 1) * b.step;
  let p: PointXY, angle: number;
  if (b.ellipse) {
    const v = ovalRow(b.ellipse, 0).at(
      b.mirrored ? (1 - side) / 2 : (1 + side) / 2,
    );
    p = { x: b.mirrored ? -v.x : v.x, y: v.y };
    angle = ((b.mirrored ? 1 : -1) * v.angle * 180) / Math.PI;
  } else if (b.layout === "fan") {
    const m = fanMetrics(b),
      a = (side * m.angle) / 2;
    p = {
      x: m.radius * Math.sin(a),
      y: m.radius * Math.cos(a) - (m.outer + m.radius) / 2,
    };
    angle = (-side * (b.fanAngle ?? 90)) / 2;
  } else {
    const cuts = new Set(
      b.aisles
        .split(/[,，]/)
        .map(Number)
        .filter((i) => i > 0 && i < b.cols),
    );
    const x = (side * (b.cols + cuts.size) * b.gap) / 2;
    p = { x, y: -depth / 2 - b.curve };
    angle = (-Math.atan((2 * b.curve) / x) * 180) / Math.PI;
  }
  return { p, angle, at: world(b, p) };
}
function distance(a: PointXY, b: PointXY) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
// Keep the pointer-down pose fixed so repeated snapping never accumulates rotation.
export function joinTargets(source: Block, blocks: Block[]) {
  const others = blocks.filter((b) => b.id !== source.id && b.kind === "rows");
  const ends = others.flatMap((b) =>
    [-1, 1].map((side) => ({ b, side, ...standEdge(b, side) })),
  );
  const free = ends.filter(
    (e) =>
      !ends.some(
        (t) => t.b !== e.b && t.side !== e.side && distance(e.at, t.at) < 1,
      ),
  );
  // Cache the exact aligned position for each free end. Only the distance to the
  // cursor changes during a drag.
  const edges = [standEdge(source, 1), standEdge(source, -1)];
  const candidates = free.map((target) => {
    const edge = edges[target.side === -1 ? 0 : 1];
    const rotation = target.b.rotation + target.angle - edge.angle;
    const turn = ((((rotation - source.rotation) % 360) + 540) % 360) - 180;
    const d = transform(edge.p, rotation);
    const x = target.at.x - d.x,
      y = target.at.y - d.y;
    return { target, edge, rotation, turn, x, y };
  });
  return (pos: PointXY, tolerance: number) => {
    let best;
    for (const { target, edge, rotation, turn, x, y } of candidates) {
      const near = distance(pos, { x, y });
      const tip = distance(target.at, world({ ...source, ...pos }, edge.p));
      const score = Math.min(near, Math.abs(turn) <= 35 ? tip : Infinity);
      if (score >= tolerance || Math.abs(turn) > 120) continue;
      const candidate = {
        ...source,
        x,
        y,
        rotation: ((rotation % 360) + 360) % 360,
      };
      if (others.some((o) => overlapsFan(candidate, o))) continue;
      const from = target.at,
        delta = transform(
          {
            x: 0,
            y: Math.max(
              25,
              (source.rows - 1) * source.step,
              (target.b.rows - 1) * target.b.step,
            ),
          },
          rotation + edge.angle,
        );
      const to = { x: from.x + delta.x, y: from.y + delta.y };
      best = {
        x,
        y,
        rotation: candidate.rotation,
        from,
        to,
        name: target.b.name,
      };
      tolerance = score;
    }
    return best;
  };
}
