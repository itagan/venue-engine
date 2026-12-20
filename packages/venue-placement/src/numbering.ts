import { sameRing } from "./stands";
import {
  type Block,
  rowText,
  rowMode,
  rowCount,
  capacity,
  seatNumber,
} from "./base";
export type BatchOrder =
  | "top-to-bottom"
  | "bottom-to-top"
  | "left-to-right"
  | "right-to-left";
export type NumberingOptions = {
  order: BatchOrder;
  mode: "number" | "letter" | "letter-no-io";
  start: number;
  first: number;
  reverse: boolean;
  acrossAisle?: boolean;
  serial?: boolean;
  ring?: "cw" | "ccw";
  anchor?: string;
  section?: string;
};
// Operate on block centers, never the render stack. IDs and seat-level overrides stay intact.
export function numberingPreview(blocks: Block[], options: NumberingOptions) {
  const { order, mode, first, reverse } = options;
  const axis =
    order === "top-to-bottom" || order === "bottom-to-top" ? "y" : "x";
  const other = axis === "x" ? "y" : "x";
  const sign =
    order === "bottom-to-top" || order === "right-to-left" ? -1 : 1;
  const sorted = blocks
    .filter((b) => b.kind === "rows")
    .sort((a, b) => sign * (a[axis] - b[axis]) || a[other] - b[other]);
  let start = options.start;
  let nextSeat = first;
  const ring = options.ring;
  const across = options.acrossAisle || !!ring;
  const serial = options.serial;
  if (
    serial &&
    (across ||
      first + sorted.reduce((sum, b) => sum + capacity(b), 0) - 1 > 9999)
  )
    return [];
  if (ring) {
    const anchor = sorted.find((b) => b.id === options.anchor) ?? sorted[0];
    if (
      !anchor ||
      sorted.some((b) => !sameRing(anchor, b) || b.step !== anchor.step)
    )
      return [];
    const turn = (b: Block) =>
      ((((b.rotation - anchor.rotation) * (ring === "cw" ? 1 : -1)) % 360) +
        360) %
      360;
    sorted.sort((a, b) => turn(a) - turn(b));
  }
  const starts = Array.from({ length: sorted[0]?.rows ?? 0 }, () => first);
  if (
    across &&
    (sorted.some((b) => b.rows !== sorted[0].rows) ||
      starts.some(
        (_, r) =>
          first + sorted.reduce((n, b) => n + rowCount(b, r), 0) - 1 > 9999,
      ))
  )
    return [];
  const totalRows = serial
    ? Math.max(0, ...sorted.map((b) => b.rows))
    : across
      ? (sorted[0]?.rows ?? 0)
      : sorted.reduce((sum, b) => sum + b.rows, 0);
  const section = options.section?.trim();
  if (
    !Number.isInteger(first) ||
    first < 1 ||
    first > 9999 ||
    !Number.isInteger(start) ||
    start < 1 ||
    start + totalRows - 1 > 9999
  )
    return [];
  return sorted.map((b) => {
    const rightFirst = ring ? ring === "cw" : reverse;
    const backward = rightFirst !== !!b.mirrored;
    const patch = {
      start,
      rowMode: mode,
      letters: mode !== "number",
      first: nextSeat,
      reverse: backward,
      rowOffsets:
        across && (ring || starts.some((n) => n !== nextSeat))
          ? starts.map((n) => n - nextSeat)
          : undefined,
      ...(across
        ? { numbering: "continuous" }
        : serial
          ? { numbering: "serial" }
          : {}),
      ...(section ? { section } : {}),
    };
    let range = [rowText(mode, start), rowText(mode, start + b.rows - 1)].join(
      " – ",
    );
    let firstRange = "",
      lastRange = "";
    function interval(lo: number, hi: number) {
      return rightFirst ? hi + " → " + lo : lo + " → " + hi;
    }
    if (serial) {
      firstRange = interval(nextSeat, nextSeat + b.cols - 1);
      nextSeat += capacity(b);
      lastRange = interval(nextSeat - rowCount(b, b.rows - 1), nextSeat - 1);
    } else if (across) {
      const end = nextSeat + b.cols - 1;
      firstRange = interval(nextSeat, end);
      range += " 排 · " + firstRange + " 座";
      const r = b.rows - 1,
        lo = starts[r],
        hi = lo + rowCount(b, r) - 1;
      lastRange = interval(lo, hi);
      for (let i = 0; i < b.rows; i++) starts[i] += rowCount(b, i);
      nextSeat = end + 1;
    } else start += b.rows;
    const modeBefore = rowMode(b);
    const oldRange =
      modeBefore === "无"
        ? "未编号"
        : [
            rowText(modeBefore, b.start),
            rowText(modeBefore, b.start + b.rows - 1),
          ].join("–");
    return {
      id: b.id,
      name: b.name,
      oldRange,
      range,
      firstRange,
      lastRange,
      patch,
    };
  });
}

// Display from left to right before rotation. Preserve slots so that a missing
// seat can still be used to locate a physical aisle and restored by key.
export function rowSlots(b: Block, r: number, offset?: number) {
  if (r < 0 || r >= b.rows || !Number.isInteger(r)) return [];
  if (offset === undefined) {
    offset = 0;
    for (let k = 0; k < r; k++) offset += rowCount(b, k);
  }
  const priorSeats = offset;
  const n = rowCount(b, r);
  const gaps = new Set(
    b.aisles
      .split(/[,，]/)
      .map(Number)
      .filter((c) => c > 0 && c < b.cols)
      .map((c) =>
        b.layout === "fan" || b.ellipse ? Math.round((c * n) / b.cols) : c,
      ),
  );
  return Array.from({ length: n }, (_, i) => {
    const c = b.mirrored ? n - 1 - i : i;
    const key = r + "-" + c;
    const meta = b.overrides[key];
    const cut = b.mirrored ? c : c + 1;
    return {
      key,
      cut,
      num: seatNumber(b, r, c, n, priorSeats),
      row: meta?.rowLabel || rowText(rowMode(b), b.start + r),
      removed: !!meta?.removed && !meta.excluded,
      excluded: !!meta?.excluded,
      aisle:
        i < n - 1 &&
        (b.overrides[r + "-" + cut]?.fit?.aisleBefore ?? gaps.has(cut)),
    };
  });
}
export function describeRow(slots: ReturnType<typeof rowSlots>) {
  return slots
    .map(
      (s) =>
        (s.excluded ? "·" : s.removed ? "[" + s.num + "]" : s.num) +
        (s.aisle ? "  │" : ""),
    )
    .join("  ");
}
