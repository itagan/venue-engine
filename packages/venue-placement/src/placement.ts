import {
  world,
  local,
  inside,
  polygonPoints,
  polygonHolePoints,
  VenueError,
  type PointXY,
} from "@itagan/venue-geometry";
import { block, geometry, seats, type Block, type Shape } from "./base";

function edgeDistance(p: PointXY, a: PointXY, b: PointXY) {
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)),
  );
  return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t);
}
function nearEdge(ring: PointXY[], p: PointXY, pad: number) {
  return ring.some(
    (a, i) => edgeDistance(p, a, ring[(i + 1) % ring.length]) < pad,
  );
}
function samePolygon(a?: PointXY[], b?: PointXY[]) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].x !== b[i].x || a[i].y !== b[i].y) return false;
  }
  return true;
}
function footprint(b: Block) {
  const pts = polygonPoints(b),
    holes = polygonHolePoints(b);
  return (point: PointXY, padding: number) => {
    const p = local(b, point);
    if (pts)
      return (
        inside(pts, p) &&
        !holes?.some((ring) => inside(ring, p) || nearEdge(ring, p, padding)) &&
        !nearEdge(pts, p, padding)
      );
    return (
      Math.abs(p.x) <= b.w / 2 - padding && Math.abs(p.y) <= b.h / 2 - padding
    );
  };
}
// Index physical seats once per gesture. Text and pricing boundaries do not block placement.
export function obstacles(
  shapes: Shape[],
  ignore: ReadonlySet<string> = new Set<string>(),
) {
  const cells = new Map<string, PointXY[]>(),
    fixtures: ReturnType<typeof footprint>[] = [];
  for (const { b, list } of shapes) {
    if (ignore.has(b.id)) continue;
    if (["stage", "standing", "table"].includes(b.kind)) {
      const polygon = polygonPoints(b),
        holes = polygonHolePoints(b);
      const contains = footprint(b);
      fixtures.push((p, pad) => {
        if (!polygon) return contains(p, -pad);
        const q = local(b, p);
        return (
          (inside(polygon, q) || nearEdge(polygon, q, pad)) &&
          !holes?.some((ring) => inside(ring, q) && !nearEdge(ring, q, pad))
        );
      });
    }
    for (const s of list) {
      if (ignore.has(s.id)) continue;
      const p = world(b, s),
        k = Math.floor(p.x / 16) + ":" + Math.floor(p.y / 16);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k)!.push(p);
    }
  }
  return (p: PointXY) => {
    const x = Math.floor(p.x / 16),
      y = Math.floor(p.y / 16);
    // Advance small offsets, since a large cell coordinate may equal x + 1.
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const points = cells.get(x + i + ":" + (y + j));
        if (points?.some((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < 255.99))
          return true;
      }
    return fixtures.some((hit) => hit(p, 9));
  };
}

export function fillBoundary(
  b: Block,
  shapes: Shape[],
  gap: number,
  step: number,
) {
  if (
    b.kind !== "boundary" ||
    ![gap, step].every((n) => Number.isInteger(n) && n >= 16 && n <= 200)
  )
    throw new VenueError("INVALID_ARGUMENT", "座距和排距须为 16–200 的整数");
  const cols = Math.floor((b.w - 20) / gap) + 1,
    rows = Math.floor((b.h - 20) / step) + 1;
  if (cols < 1 || rows < 1)
    throw new VenueError("INVALID_ARGUMENT", "边界太小，无法放置座位");
  if (cols > 150 || rows > 100)
    throw new VenueError(
      "INVALID_ARGUMENT",
      "超过 100 排或 150 列，请增大间距或分区填充",
    );
  const blocked = obstacles(shapes),
    contains = footprint(b);
  let name = b.name + " · 座席",
    suffix = 1;
  while (shapes.some((o) => (o.b.section || o.b.name) === name))
    name = b.name + " · 座席 " + ++suffix;
  const grid = block("rows", name, b.x, b.y, b.band, {
    rows,
    cols,
    gap,
    step,
    rotation: b.rotation,
    z: b.z,
  });
  let count = 0;
  for (const s of seats(grid)) {
    const p = world(grid, s);
    if (contains(p, 10) && !blocked(p)) count++;
    else grid.overrides[s.key] = { excluded: true };
  }
  return { grid, count };
}

// Search nearby translations as a group, never deform a stand or change row order.
export function clearPosition(
  points: PointXY[],
  blocked: (p: PointXY) => boolean,
) {
  let last = 0;
  function clear(dx: number, dy: number) {
    // Probe the last collision first when testing a nearby candidate.
    for (let i = 0; i < points.length; i++) {
      const index = (i + last) % points.length,
        p = points[index];
      if (blocked({ x: p.x + dx, y: p.y + dy })) {
        last = index;
        return false;
      }
    }
    return true;
  }
  if (clear(0, 0)) return { x: 0, y: 0 };
  for (let d = 4; d <= 160; d += 4)
    for (const [x, y] of [
      [0, -d],
      [0, d],
      [-d, 0],
      [d, 0],
      [-d, -d],
      [d, -d],
      [-d, d],
      [d, d],
    ]) {
      if (clear(x, y)) return { x, y };
    }
  return null;
}

// Reclip once on release, inside the same history entry as the boundary edit.
type FillScene = { areas: { id: string; blocks: Block[] }[] };
export function synchronizeFills(plan: FillScene, before: FillScene) {
  for (const area of plan.areas) {
    const previous = before.areas.find((a) => a.id === area.id);
    for (const grid of area.blocks) {
      if (!grid.boundaryId) continue;
      const b = area.blocks.find(
        (o) => o.id === grid.boundaryId && o.kind === "boundary",
      );
      if (!b) {
        if (!grid.locked) delete grid.boundaryId;
        continue;
      }
      const old = previous?.blocks.find((o) => o.id === b.id),
        prior = previous?.blocks.find((o) => o.id === grid.id);
      if (!old || !prior) continue;
      if (b.band !== old.band) grid.band = b.band;
      const bMoved =
        old.x !== b.x ||
        old.y !== b.y ||
        old.z !== b.z ||
        old.rotation !== b.rotation;
      const gMoved =
        prior.x !== grid.x ||
        prior.y !== grid.y ||
        prior.z !== grid.z ||
        prior.rotation !== grid.rotation;
      const reshaped =
        old.w !== b.w ||
        old.h !== b.h ||
        old.rotation !== b.rotation ||
        old.mirrored !== b.mirrored ||
        !samePolygon(old.polygon, b.polygon) ||
        (old.holes?.length ?? 0) !== (b.holes?.length ?? 0) ||
        !!old.holes?.some((ring, i) => !samePolygon(ring, b.holes?.[i])) ||
        prior.gap !== grid.gap ||
        prior.step !== grid.step;
      if (
        old.x === b.x &&
        old.y === b.y &&
        (prior.x !== grid.x || prior.y !== grid.y)
      ) {
        b.x = grid.x;
        b.y = grid.y;
      }
      if (old.rotation === b.rotation && prior.rotation !== grid.rotation)
        b.rotation = grid.rotation;
      if (old.z === b.z && prior.z !== grid.z) b.z = grid.z;
      if (bMoved || gMoved || reshaped)
        Object.assign(grid, { x: b.x, y: b.y, z: b.z, rotation: b.rotation });
      if (!reshaped) continue;
      const { grid: next, count } = fillBoundary(
        b,
        area.blocks.filter((o) => o.id !== grid.id).map(geometry),
        grid.gap,
        grid.step,
      );
      if (!count)
        throw new VenueError("CONFLICT", "分区内没有可用座位，已恢复原边界");
      for (const [key, { excluded, ...meta }] of Object.entries(
        grid.overrides,
      )) {
        const [r, c] = key.split("-").map(Number);
        if (r < next.rows && c < next.cols && Object.keys(meta).length)
          next.overrides[key] = { ...meta, ...next.overrides[key] };
      }
      Object.assign(grid, {
        rows: next.rows,
        cols: next.cols,
        overrides: next.overrides,
      });
    }
  }
}
