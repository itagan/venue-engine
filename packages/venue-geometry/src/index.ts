export * from "./ellipse";
export * from "./errors";
export * from "./hit";
export * from "./path";
export * from "./spatial-index";
export * from "./alignment";
export * from "./minimap";
export { visibleSvgViewport, type Viewport } from "./fit";
export { viewportCull } from "./viewport";
export { gridStep } from "./grid";
export { pointDistance } from "./measure";
export { rulerTicks, formatMeter, type RulerTick } from "./ruler";
export * from "./underlay";
export { fitViewport, focusViewport } from "./fit";
export {
  pointerRotation,
  normalizeAngle,
  quantizeRotation,
  clockwiseDegToYawRad,
  yawRadToClockwiseDeg,
  type RotationPoint,
} from "./rotation";
/**
 * Map a 2D planar rectangle (`x, y, width, depth, rotation`) to ground-plane metric bounds (`x, z, width, depth, rotation`).
 */
export function metricBounds(
  x: number,
  y: number,
  width: number,
  depth: number,
  rotation = 0,
) {
  return { x, z: y, width, depth, rotation };
}
/** Coordinates in the drawing plane. */
export type PointXY = { x: number; y: number };
export function transform(p: PointXY, angle: number) {
  const a = (angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}
export function world(b: PointXY & { rotation: number }, p: PointXY) {
  const d = transform(p, b.rotation);
  return { x: b.x + d.x, y: b.y + d.y };
}
export function local(b: PointXY & { rotation: number }, p: PointXY) {
  return transform({ x: p.x - b.x, y: p.y - b.y }, -b.rotation);
}
function scaleRing(
  b: { w: number; h: number; mirrored?: boolean },
  ring: PointXY[],
) {
  const sx = b.w * (b.mirrored ? -1 : 1);
  return ring.map(({ x, y }) => ({ x: x * sx, y: y * b.h }));
}
export function polygonPoints(b: {
  polygon?: PointXY[];
  mirrored?: boolean;
  w: number;
  h: number;
}) {
  return b.polygon && scaleRing(b, b.polygon);
}
export function polygonHolePoints(b: {
  holes?: PointXY[][];
  mirrored?: boolean;
  w: number;
  h: number;
}) {
  return b.holes?.map((ring) => scaleRing(b, ring));
}
export function inside(points: PointXY[], p: PointXY) {
  let result = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      result = !result;
  }
  return result;
}
/** PointXY-in-polygon test supporting optional cutout rings. */
export function insidePolygon(
  outer: PointXY[],
  p: PointXY,
  holes?: PointXY[][],
) {
  if (!inside(outer, p)) return false;
  return !holes?.some((ring) => inside(ring, p));
}
export function polygonBounds(points: PointXY[]) {
  if (points.length < 3) return;
  const cross = (a: PointXY, b: PointXY, c: PointXY) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const next = (i: number) => points[(i + 1) % points.length];
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = next(i);
    area += a.x * b.y - b.x * a.y;
    for (let j = i + 2; j < points.length; j++) {
      if (next(j) === a) continue;
      const c = points[j],
        d = next(j);
      if (
        Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
        Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
        Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
        Math.max(c.y, d.y) < Math.min(a.y, b.y)
      )
        continue;
      if (
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0
      )
        return;
    }
  }
  if (Math.abs(area) < 1) return;
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs),
    h = Math.max(...ys) - Math.min(...ys);
  const x = Math.min(...xs) + w / 2,
    y = Math.min(...ys) + h / 2;
  return {
    x,
    y,
    w,
    h,
    polygon: points.map((p) => ({ x: (p.x - x) / w, y: (p.y - y) / h })),
  };
}

// Include seat markers outside the furniture body and asymmetric rows.
export function shapeBounds(
  b: { kind: string; w: number; h: number; tableShape?: string },
  list: readonly PointXY[],
) {
  let w = b.w,
    h = b.h,
    cy = 0;
  if (b.kind === "rows" || b.kind === "table") {
    let dx = b.kind === "table" ? w / 2 : 0,
      top = b.tableShape === "rect" ? -h / 2 : -dx,
      bottom = -top;
    for (const s of list) {
      dx = Math.max(dx, Math.abs(s.x));
      top = Math.min(top, s.y);
      bottom = Math.max(bottom, s.y);
    }
    w = dx * 2 + 23;
    h = bottom - top + 23;
    cy = (top + bottom) / 2;
  }
  return { w, h, cy };
}
