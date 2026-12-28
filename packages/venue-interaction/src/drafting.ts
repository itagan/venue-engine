import type { PointXY } from "@itagan/venue-geometry";
export type Size = { width: number; depth: number };
export type FeatureBox = Size & { x: number; z: number };
export type SpaceItem = FeatureBox & {
  id: string;
  edgeOnly?: boolean;
  wall?: boolean;
  locked?: boolean;
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(v, b));
const mm = (v: number) => Math.round(v * 1000) / 1000;

/** Room-local metres. Keep openings flush even when optional alignment is off. */
export function constrainFeature(
  room: Size,
  item: FeatureBox & { wall?: boolean },
): FeatureBox | undefined {
  const { width, depth } = item;
  if (
    ![width, depth, room.width, room.depth, item.x, item.z].every(
      Number.isFinite,
    ) ||
    width <= 0 ||
    depth <= 0 ||
    width > room.width ||
    depth > room.depth
  )
    return;
  const a = width / 2,
    b = room.width - a,
    c = depth / 2,
    d = room.depth - c;
  let x = clamp(mm(item.x), a, b),
    z = clamp(mm(item.z), c, d);
  if (item.wall) {
    const near = Math.min(x - a, b - x, z - c, d - z);
    if (near === x - a) x = a;
    else if (near === b - x) x = b;
    else if (near === z - c) z = c;
    else z = d;
  }
  return { width, depth, x: mm(x), z: mm(z) };
}
export function drawFeature(room: Size, a: PointXY, b: PointXY) {
  const x = [a.x, b.x].map((v) => mm(clamp(v, 0, room.width))),
    z = [a.y, b.y].map((v) => mm(clamp(v, 0, room.depth)));
  const width = mm(Math.abs(x[1] - x[0])),
    depth = mm(Math.abs(z[1] - z[0]));
  if (width < 0.1 || depth < 0.1) return;
  return constrainFeature(room, {
    width,
    depth,
    x: (x[0] + x[1]) / 2,
    z: (z[0] + z[1]) / 2,
  });
}
export function featureAt(
  items: readonly SpaceItem[],
  p: PointXY,
  tolerance: number,
) {
  for (let i = items.length - 1; i >= 0; i--) {
    const f = items[i],
      dx = Math.abs(p.x - f.x) - f.width / 2,
      dy = Math.abs(p.y - f.z) - f.depth / 2;
    if (
      !f.locked &&
      Math.max(dx, dy) <= tolerance &&
      (!f.edgeOnly || Math.max(dx, dy) >= -tolerance)
    )
      return f;
  }
}
/** Distance from the original pose. One fast step defaults to one metre. */
export function nudgeDelta(
  key: string,
  fast: boolean,
  ticks: number,
  fastStep = 1,
) {
  if (!Number.isSafeInteger(ticks) || ticks < 1) return;
  const d = (fastStep * ticks) / (fast ? 1 : 10);
  if (!(d > 0 && Number.isFinite(d))) return;
  switch (key) {
    case "ArrowUp":
      return { x: 0, y: -d };
    case "ArrowDown":
      return { x: 0, y: d };
    case "ArrowLeft":
      return { x: -d, y: 0 };
    case "ArrowRight":
      return { x: d, y: 0 };
  }
}

export type Caption = PointXY & {
  text: string;
  width: number;
  priority: number;
  full?: boolean;
  alternatives?: PointXY[];
  owner?: string;
};
type Rect = PointXY & { w: number; h: number; owner?: string };
/** Screen pixels, centre anchors. Adapted from smart-seating venue-display:
 * forced captions reserve space first, automatic captions try alternate anchors. */
export function placeCaptions(
  items: Caption[],
  width: number,
  height: number,
  limit = 512,
  obstacles: Rect[] = [],
) {
  const cells = new Map<number, Rect[]>(),
    cols = Math.ceil(width / 64) + 2;
  function visit(b: Rect, fn: (bucket: Rect[]) => boolean) {
    for (
      let y = Math.floor(Math.max(0, b.y) / 64);
      y <= Math.min(height, b.y + b.h) / 64;
      y++
    )
      for (
        let x = Math.floor(Math.max(0, b.x) / 64);
        x <= Math.min(width, b.x + b.w) / 64;
        x++
      ) {
        const key = y * cols + x;
        let bucket = cells.get(key);
        if (!bucket) cells.set(key, (bucket = []));
        if (fn(bucket)) return true;
      }
    return false;
  }
  const reserve = (b: Rect) =>
    visit(b, (group) => {
      group.push(b);
      return false;
    });
  obstacles.forEach(reserve);
  const placed: Caption[] = [];
  let remaining = limit;
  for (const item of [...items].sort(
    (a, b) => Number(!!b.full) - Number(!!a.full) || a.priority - b.priority,
  )) {
    if (!item.full && remaining <= 0) continue;
    for (const { x, y } of [item, ...(item.alternatives ?? [])]) {
      const b = {
        x: x - item.width / 2 - 2,
        y: y - 9,
        w: item.width + 4,
        h: 18,
      };
      if (b.x < 0 || b.y < 0 || b.x + b.w > width || b.y + b.h > height)
        continue;
      if (
        !item.full &&
        visit(b, (g) =>
          g.some(
            (o) =>
              (!o.owner || o.owner !== item.owner) &&
              b.x < o.x + o.w &&
              b.x + b.w > o.x &&
              b.y < o.y + o.h &&
              b.y + b.h > o.y,
          ),
        )
      )
        continue;
      reserve(b);
      placed.push({ ...item, x, y });
      if (!item.full) remaining--;
      break;
    }
  }
  return placed;
}
