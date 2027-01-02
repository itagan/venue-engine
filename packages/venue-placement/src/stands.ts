import {
  MAX_PARAMETRIC_SEATS,
  resizeExtent,
  aisleCuts,
} from "@itagan/venue-geometry/rows";
import { local, VenueError, type PointXY } from "@itagan/venue-geometry";
import {
  type FanGrip,
  block,
  capacity,
  fanCenter,
  fanMetrics,
  placeFan,
  type Block,
} from "./base";

export interface RingOptions {
  count: number;
  sweep: number;
  spacing: number;
  rotation: number;
  rows: number;
  cols: number;
}
export function ringTemplate(o: RingOptions, band: string) {
  const { count, sweep, spacing, rotation, rows, cols } = o;
  if (
    ![count, sweep, spacing, rotation, rows, cols].every(Number.isFinite) ||
    ![count, rows, cols].every(Number.isInteger) ||
    count < 2 ||
    count > 36 ||
    rows < 1 ||
    rows > 100 ||
    cols < 1 ||
    cols > 150 ||
    spacing < 0 ||
    sweep > 360
  )
    throw new VenueError("INVALID_ARGUMENT", "请检查扇区数量、角度与排座参数");
  const angle = (sweep - spacing * (sweep === 360 ? count : count - 1)) / count;
  if (angle < 10 || angle > 180)
    throw new VenueError(
      "INVALID_ARGUMENT",
      "每区需为 10° 至 180°，请减少分区或缩小间隔",
    );
  const b = block("rows", "", 0, 0, band, {
    layout: "fan",
    rows,
    cols,
    fanAngle: angle,
  });
  if (capacity(b) > MAX_PARAMETRIC_SEATS)
    throw new VenueError("INVALID_ARGUMENT", "每区最多 15,000 座");
  const rotations = Array.from(
    { length: count },
    (_, i) => rotation + (i - (count - 1) / 2) * (angle + spacing),
  );
  return { b, rotations };
}
export function sameRing(a: Block, b: Block) {
  if (a.layout !== "fan" || b.layout !== "fan") return false;
  const p = fanCenter(a),
    q = fanCenter(b);
  return (
    Math.hypot(p.x - q.x, p.y - q.y) < 0.01 &&
    Math.abs(fanMetrics(a).radius - fanMetrics(b).radius) < 0.01
  );
}
export function overlapsFan(a: Block, b: Block) {
  if (a.layout !== "fan" || b.layout !== "fan") return false;
  const p = fanCenter(a),
    q = fanCenter(b);
  if (Math.hypot(p.x - q.x, p.y - q.y) > 0.01) return false;
  const m = fanMetrics(a),
    n = fanMetrics(b);
  const diff = Math.abs(
    ((((a.rotation - b.rotation) % 360) + 540) % 360) - 180,
  );
  return (
    m.outer + 16 > n.radius &&
    n.outer + 16 > m.radius &&
    diff + 1e-6 < ((a.fanAngle ?? 90) + (b.fanAngle ?? 90)) / 2
  );
}
export function buildStands(
  template: Block,
  center: PointXY,
  rotations: number[],
  existing: Block[],
) {
  const names = new Set(existing.map((b) => b.section || b.name));
  let n = 1;
  const result: Block[] = [];
  for (const rotation of rotations) {
    while (names.has("Section " + n)) n++;
    const b = block("rows", "Section " + n++, 0, 0, template.band, {
      layout: "fan",
      fanAngle: template.fanAngle,
      rows: template.rows,
      cols: template.cols,
      step: template.step,
      gap: template.gap,
      aisles: template.aisles,
      start: template.start,
      first: template.first,
      numbering: template.numbering,
      rowMode: template.rowMode,
      letters: template.letters,
      reverse: template.reverse,
      mirrored: template.mirrored,
      z: template.z,
      rise: template.rise,
      rowBands: { ...template.rowBands },
    });
    placeFan(b, center, rotation);
    if ([...existing, ...result].some((other) => overlapsFan(b, other)))
      throw new VenueError("CONFLICT", "该方向已存在看台或剩余角度不足");
    result.push(b);
  }
  return result;
}

// Evaluate from the pointer-down geometry, so reversing a drag never accumulates drift.
export function reshapeFan(
  base: Block,
  grip: FanGrip,
  from: PointXY,
  to: PointXY,
  snap: boolean,
) {
  const center = fanCenter(base),
    m = fanMetrics(base);
  const next = { ...base };
  const angle = base.fanAngle ?? 90;
  let rotation = base.rotation;
  const delta = local(base, to).y - local(base, from).y;
  if (grip === "outer") {
    next.rows = resizeExtent(base.rows, delta / base.step, 1, 100);
  } else if (grip === "inner") {
    next.cols = resizeExtent(base.cols, (delta * m.angle) / base.gap, 1, 150);
  } else {
    const bearing = (p: PointXY) =>
      (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
    const turn = ((bearing(to) - bearing(from) + 540) % 360) - 180;
    if (grip === "turn") {
      rotation += turn;
      if (snap) rotation = Math.round(rotation / 15) * 15;
    } else {
      const side = grip === "left" ? 1 : -1;
      const target = Math.min(
        180,
        Math.max(10, angle + Math.round(turn * side)),
      );
      if (target !== angle) {
        next.fanAngle = target;
        rotation += (side * (target - angle)) / 2;
        fitFanArc(base, next);
      }
    }
  }
  if (capacity(next) > MAX_PARAMETRIC_SEATS)
    throw new VenueError("INVALID_ARGUMENT", "单组最多 15,000 座");
  if (
    rotation !== base.rotation ||
    next.cols !== base.cols ||
    next.rows !== base.rows ||
    next.fanAngle !== base.fanAngle
  )
    placeFan(next, center, rotation);
  return next;
}

export function uniformRing(blocks: Block[]) {
  const [a] = blocks;
  return (
    blocks.length > 1 &&
    blocks.every(
      (b) =>
        sameRing(a, b) &&
        b.rows === a.rows &&
        b.cols === a.cols &&
        b.step === a.step &&
        Math.abs(b.gap - a.gap) < 1e-7 &&
        a.aisles === b.aisles &&
        b.fanAngle === a.fanAngle,
    )
  );
}

// Keep the first row on its original circle while fitting whole seats and aisles.
// Preserve imported blocks wider than the 150-column interactive default.
/** Read the original arc and update only cols and gap on the caller's draft.
 * Invalid spacing throws before either field is written. Does not commit edits.
 */
export function fitFanArc(base: Readonly<Block>, next: Block) {
  const length =
    (fanMetrics(base).radius * (next.fanAngle ?? 90) * Math.PI) / 180;
  const cuts = new Set(aisleCuts(base.aisles));
  const ideal = Math.min(length / 16, length / base.gap + 0.5);
  const maxCols = Math.max(150, base.cols);
  let slots = 1,
    cols = 1;
  while (cols < maxCols) {
    const count = slots + 1 + Number(cuts.has(cols));
    if (count > ideal) break;
    slots = count;
    cols++;
  }
  const gap = length / slots;
  if (!(gap >= 16 - 1e-6 && gap <= 200))
    throw new VenueError("INVALID_ARGUMENT", "已达座距限制");
  next.cols = cols;
  next.gap = gap;
}
