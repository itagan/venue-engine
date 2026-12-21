import {
  shapeBounds,
  samplePath,
  ovalTurn,
  ovalRow,
  world,
  transform,
  type Point,
  type Ellipse,
} from "@itagan/venue-geometry";
export type Kind =
  "rows" | "table" | "standing" | "stage" | "text" | "boundary";
export type Override = {
  excluded?: boolean;
  offset?: Point;
  fit?: Point & { angle: number; aisleBefore?: boolean };
  band?: string;
  removed?: boolean;
  accessible?: boolean;
  companion?: boolean;
  note?: string;
  rowLabel?: string;
};
export interface Block {
  id: string;
  kind: Kind;
  name: string;
  band: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  mirrored?: boolean;
  section?: string;
  rowMode?: string;
  tableShape?: string;
  objectType?: string;
  fontSize?: number;
  polygon?: Point[];
  height: number;
  pitch: number;
  roll: number;
  modelUrl?: string;
  rise: number;
  w: number;
  h: number;
  rows: number;
  cols: number;
  gap: number;
  step: number;
  curve: number;
  fanAngle?: number;
  layout?: "linear" | "arc" | "fan" | "ellipse";
  ellipse?: Ellipse;
  stadiumId?: string;
  extra: number;
  start: number;
  first: number;
  letters: boolean;
  reverse: boolean;
  numbering: string;
  rowOffsets?: number[];
  path?: Point[];
  boundaryId?: string;
  rowWidths?: number[];
  aisles: string;
  capacity: number;
  color: string;
  rowBands?: Record<string, string>;
  // New slots share a compact allocation namespace. Reparented slots carry their original IDs.
  seatNamespace?: string;
  seatIds?: Record<string, string>;
  overrides: Record<string, Override>;
}
export const uid = () => globalThis.crypto.randomUUID();
export function block(
  kind: Kind,
  name: string,
  x: number,
  y: number,
  band: string,
  options: Partial<Block> = {},
): Block {
  return {
    id: uid(),
    ...(kind === "rows" || kind === "table" ? { seatNamespace: uid() } : {}),
    kind,
    name,
    x,
    y,
    band,
    z: 0,
    height: 0,
    pitch: 0,
    roll: 0,
    rise: 0,
    rotation: 0,
    w: 160,
    h: 54,
    rows: 1,
    cols: 8,
    gap: 19,
    step: 22,
    curve: 0,
    fanAngle: 90,
    extra: 0,
    start: 1,
    first: 1,
    letters: false,
    reverse: false,
    numbering: "continuous",
    aisles: "",
    capacity: 100,
    color: "#193c40",
    overrides: {},
    ...options,
  };
}
export function rowMode(b: Block) {
  return b.rowMode || (b.letters ? "letter" : "number");
}
function alphabet(mode: string) {
  return mode === "letter-no-io"
    ? "ABCDEFGHJKLMNPQRSTUVWXYZ"
    : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
}
export function rowText(mode: string, n: number) {
  if (mode === "none") return "";
  if (mode === "number") return String(n);
  const letters = alphabet(mode);
  let result = "";
  while (n > 0) {
    result = letters[(n - 1) % letters.length] + result;
    n = Math.floor((n - 1) / letters.length);
  }
  return result;
}
export function rowIndex(mode: string, text: string) {
  if (mode === "number") return Number(text);
  const chars = alphabet(mode);
  let n = 0;
  for (const c of text.toUpperCase()) {
    const i = chars.indexOf(c);
    if (i < 0) return 0;
    n = n * chars.length + i + 1;
  }
  return n;
}
function tableSeat(w: number, h: number, i: number, count: number) {
  // Distribute chairs by perimeter with half a seat of clearance at each corner.
  const sides = [w, h, w, h],
    counts = sides.map((v) => Math.floor((count * v) / (2 * (w + h))));
  while (counts.reduce((a, b) => a + b, 0) < count) {
    const ratios = sides.map((v, k) => v / (counts[k] + 1));
    counts[ratios.indexOf(Math.max(...ratios))]++;
  }
  const a = Math.max(w / 2, Math.max(counts[0], counts[2]) * 9),
    b = Math.max(h / 2, Math.max(counts[1], counts[3]) * 9);
  let side = 0;
  while (i >= counts[side]) i -= counts[side++];
  const t = (2 * (i + 0.5)) / counts[side] - 1;
  return [
    { x: a * t, y: -b - 12 },
    { x: a + 12, y: b * t },
    { x: -a * t, y: b + 12 },
    { x: -a - 12, y: -b * t },
  ][side];
}
export type Layout = NonNullable<Block["layout"]>;
export const layoutOf = (b: Block): Layout =>
  b.layout || (b.curve ? "arc" : "linear");
export function rowCount(b: Block, r: number) {
  if (b.kind !== "rows") return b.cols;
  if (r > 0 && b.rowWidths?.[r])
    return b.cols + Math.max(0, b.rowWidths[r] - b.rowWidths[0]);
  if (b.ellipse)
    return b.cols + Math.floor((r * b.step * ovalTurn(b.ellipse)) / b.gap);
  if (b.layout !== "fan") return b.cols + r * b.extra;
  return (
    b.cols +
    Math.floor((r * b.step * (((b.fanAngle ?? 90) * Math.PI) / 180)) / b.gap)
  );
}
export function capacity(b: Block) {
  let n = 0;
  for (let r = 0; r < b.rows; r++) n += rowCount(b, r);
  return n;
}
export function fanMetrics(b: Block) {
  const angle = ((b.fanAngle ?? 90) * Math.PI) / 180;
  const aisles = new Set(
    b.aisles
      .split(/[,，]/)
      .map(Number)
      .filter((i) => i > 0 && i < b.cols),
  ).size;
  const radius = ((b.cols + aisles) * b.gap) / angle;
  return { angle, radius, outer: radius + (b.rows - 1) * b.step };
}
// Use physical slots, including removed seats. Reverse before applying the rule.
export function seatNumber(
  b: Block,
  r: number,
  c: number,
  n: number,
  offset: number,
) {
  const i = b.reverse ? n - 1 - c : c;
  switch (b.numbering) {
    case "odd":
      return b.first + Number(b.first % 2 === 0) + 2 * i;
    case "even":
      return b.first + Number(b.first % 2 !== 0) + 2 * i;
    case "skip":
      return b.first + 2 * i;
    case "serial":
      return b.first + offset + i;
    case "center-parity": {
      const d = i - Math.floor(n / 2);
      return d < 0 ? -2 * d : 2 * d + 1;
    }
    // Keep existing maps and show snapshots on their original sequence.
    case "split-center":
      return b.first + Math.abs(2 * i - n + 1) + (2 * i < n - 1 ? -1 : 0);
    default:
      return b.first + i + (b.rowOffsets?.[r] ?? 0);
  }
}
export function seatId(b: Block, key: string) {
  return b.seatIds?.[key] ?? (b.seatNamespace ?? b.id) + "/" + key;
}
export function resetSeatIds(b: Block) {
  delete b.seatIds;
  if (b.kind === "rows" || b.kind === "table") b.seatNamespace = uid();
}
export function seats(b: Block) {
  const list = [];
  const table = b.kind === "table";
  if (!table && b.kind !== "rows") return [];
  const cuts = [
    ...new Set(
      b.aisles
        .split(/[,，]/)
        .map(Number)
        .filter((n) => n > 0),
    ),
  ];
  const path = b.path ? samplePath(b.path, b.gap, b.cols) : undefined;
  const fan = b.layout === "fan" ? fanMetrics(b) : null;
  let offset = 0;
  for (let r = 0; r < (table ? 1 : b.rows); r++) {
    const oval = b.ellipse ? ovalRow(b.ellipse, r * b.step) : null;
    const n = rowCount(b, r),
      gaps =
        fan || oval
          ? cuts
              .filter((i) => i < b.cols)
              .map((i) => Math.round((i * n) / b.cols))
          : cuts.filter((i) => i < n);
    const row = rowText(rowMode(b), b.start + r);
    for (let c = 0; c < n; c++) {
      const key = r + "-" + c,
        meta = b.overrides[key] || {};
      if (meta.removed || meta.excluded) continue;
      const num = seatNumber(b, r, c, n, offset);
      const a = (c * 2 * Math.PI) / n,
        radius = Math.max(b.w / 2 + 12, n * 3);
      const rect =
        table && b.tableShape === "rect" ? tableSeat(b.w, b.h, c, n) : null;
      const x = rect
        ? rect.x
        : table
          ? radius * Math.sin(a)
          : (c -
              (n - 1) / 2 +
              gaps.filter((k) => k <= c).length -
              gaps.length / 2) *
            b.gap;
      const span = Math.max(1, (n - 1 + gaps.length) * b.gap);
      const y = rect
        ? rect.y
        : table
          ? -radius * Math.cos(a)
          : (r - (b.rows - 1) / 2) * b.step - b.curve * ((2 * x) / span) ** 2;
      // Fixed angular limits. Each ring gains seats as its circumference grows.
      const theta = fan ? ((x / b.gap) * fan.angle) / (n + gaps.length) : 0;
      const distance = fan ? fan.radius + r * b.step : 0;
      const ovalSeat = oval?.at(0.5 + x / b.gap / (n + gaps.length));
      const projectedX = path
        ? path[c].x
        : ovalSeat
          ? ovalSeat.x
          : fan
            ? distance * Math.sin(theta)
            : x;
      const projectedY = path
        ? path[c].y
        : ovalSeat
          ? ovalSeat.y
          : fan
            ? distance * Math.cos(theta) - (fan.radius + fan.outer) / 2
            : y;
      const tangent = path
        ? -path[c].angle
        : ovalSeat
          ? ovalSeat.angle
          : fan
            ? theta
            : table
              ? 0
              : Math.atan((8 * x * b.curve) / (span * span));
      const direction = b.mirrored ? -1 : 1;
      list.push({
        angle: direction * ((meta.fit?.angle ?? 0) - (tangent * 180) / Math.PI),
        rowIndex: r,
        columnIndex: c,
        aisleBefore: meta.fit?.aisleBefore ?? gaps.includes(c),
        id: seatId(b, key),
        key,
        x:
          direction * (projectedX + (meta.fit?.x ?? 0) + (meta.offset?.x ?? 0)),
        y: projectedY + (meta.fit?.y ?? 0) + (meta.offset?.y ?? 0),
        z: b.z + b.rise * r,
        row: meta.rowLabel || row,
        autoRow: row,
        rowLabel: meta.rowLabel || "",
        companion: meta.companion,
        note: meta.note || "",
        num,
        band: meta.band || b.rowBands?.[r] || b.band,
        accessible: meta.accessible,
      });
    }
    offset += n;
  }
  return list;
}
export type Seat = ReturnType<typeof seats>[number];
export function geometry(b: Block) {
  const list = seats(b);
  const { w, h, cy } = shapeBounds(b, list);
  const handle =
    b.kind !== "rows" || b.ellipse || b.path || b.boundaryId
      ? undefined
      : b.layout === "fan"
        ? fanHandle(b)
        : { x: w / 2 + 17, y: (-(b.rows - 1) * b.step) / 2 - b.curve };
  let hasExcluded = false;
  if (b.kind === "rows" && !b.path) {
    for (const key in b.overrides) {
      if (
        Object.prototype.hasOwnProperty.call(b.overrides, key) &&
        b.overrides[key].excluded
      ) {
        hasExcluded = true;
        break;
      }
    }
  }
  const clipped = b.kind === "rows" && (!!b.path || hasExcluded);
  return { b, list, w, h, cy, handle, clipped };
}
export function fanHandle(b: Block) {
  const { outer, angle, radius } = fanMetrics(b);
  return {
    x: (outer + 19) * Math.sin(angle / 2),
    y: (outer + 19) * Math.cos(angle / 2) - (radius + outer) / 2,
  };
}
export type Shape = ReturnType<typeof geometry>;
// Rotation is clockwise from the downward axis in canvas coordinates.
export function fanCenter(b: Block) {
  const { radius, outer } = fanMetrics(b);
  return world(b, { x: 0, y: -(radius + outer) / 2 });
}
export function placeFan(b: Block, center: Point, rotation: number) {
  const { radius, outer } = fanMetrics(b);
  const d = transform({ x: 0, y: (outer + radius) / 2 }, rotation);
  b.x = center.x + d.x;
  b.y = center.y + d.y;
  b.rotation = ((rotation % 360) + 360) % 360;
}
export function fanControls(b: Block, unit: number) {
  const { radius, outer, angle } = fanMetrics(b);
  const mid = (radius + outer) / 2;
  const r = outer + 19;
  const x = r * Math.sin(angle / 2),
    y = r * Math.cos(angle / 2) - mid;
  return {
    left: { x: -x, y },
    right: { x, y },
    inner: { x: 0, y: radius - mid - 12 * unit },
    outer: { x: 0, y: outer - mid + 12 * unit },
    turn: { x: 0, y: radius - mid - 40 * unit },
  };
}
export type FanGrip = keyof ReturnType<typeof fanControls>;
export const fanTips: Record<FanGrip, string> = {
  left: "拖动左边界 · 对侧固定",
  right: "拖动右边界 · 对侧固定",
  inner: "调整内半径 · 自动增减首排座位",
  outer: "调整排数 · 内圈固定",
  turn: "绕圆心旋转 · Shift 吸附 15°",
};
