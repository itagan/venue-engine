import { transform, VenueError, world, local } from "@itagan/venue-geometry";
import {
  uid,
  seatId,
  seats,
  fanCenter,
  placeFan,
  rowCount,
  rowMode,
  type Block,
  type Override,
} from "./base";

export function aisleCuts(b: Block) {
  return [
    ...new Set(
      b.aisles
        .split(/[,，]/)
        .map(Number)
        .filter((i) => Number.isInteger(i) && i > 0 && i < b.cols),
    ),
  ].sort((a, b) => a - b);
}
export function canSplitGrid(b: Block) {
  return (
    b.kind === "rows" &&
    !b.path &&
    !b.boundaryId &&
    !b.curve &&
    !b.rowWidths &&
    !b.extra &&
    !b.ellipse &&
    b.layout !== "fan" &&
    !b.stadiumId &&
    b.numbering === "continuous" &&
    !b.rowOffsets?.length
  );
}
function span(b: Block) {
  return (b.cols - 1 + aisleCuts(b).length) * b.gap;
}
function copyOverride(meta: Override): Override {
  return {
    ...meta,
    ...(meta.tags !== undefined && { tags: meta.tags.slice() }),
  };
}
function mapOverrides(b: Block, from: number, to: number, shift: number) {
  const mapped: Record<string, Override> = {};
  for (const [key, meta] of Object.entries(b.overrides)) {
    const [r, c] = key.split("-").map(Number);
    if (c >= from && c < to) mapped[r + "-" + (c + shift)] = copyOverride(meta);
  }
  return mapped;
}
// Include hidden positions. A fresh namespace prevents future expansion from
// reusing the IDs moved into the other segment.
function gridIds(b: Block, from: number, to: number, shift: number) {
  const ids: Record<string, string> = {};
  for (let r = 0; r < b.rows; r++)
    for (let c = from; c < to; c++)
      ids[r + "-" + (c + shift)] = seatId(b, r + "-" + c);
  return ids;
}
function assertUnlocked(...blocks: Block[]) {
  for (const b of blocks)
    if (b.locked)
      throw new VenueError("ENTITY_LOCKED", "对象几何已锁定", {
        blockId: b.id,
      });
}
export function splitGrid(b: Block, after: number): Block[] {
  assertUnlocked(b);
  if (
    !canSplitGrid(b) ||
    !Number.isInteger(after) ||
    after < 1 ||
    after >= b.cols
  )
    throw new VenueError(
      "INVALID_ARGUMENT",
      "请选择连续编号的等宽直排和有效列间隙",
    );
  const cuts = aisleCuts(b);
  return [0, after].map((from, i) => {
    const to = i ? b.cols : after;
    const part: Block = {
      ...b,
      id: i ? uid() : b.id,
      section: b.section || b.name,
      name: b.name + (i ? " · 后段" : " · 前段"),
      cols: to - from,
      first: b.first + (b.reverse ? b.cols - to : from),
      aisles: cuts
        .filter((x) => x > from && x < to)
        .map((x) => x - from)
        .join(","),
      rowBands: b.rowBands ? { ...b.rowBands } : undefined,
      seatNamespace: uid(),
      seatIds: gridIds(b, from, to, -from),
      overrides: mapOverrides(b, from, to, -from),
    };
    const offset = ((i ? 1 : -1) * (span(b) - span(part))) / 2;
    return { ...part, ...world(b, { x: b.mirrored ? -offset : offset, y: 0 }) };
  });
}
export function mergeGrids(a: Block, b: Block): Block {
  assertUnlocked(a, b);
  if (
    !canSplitGrid(a) ||
    !canSplitGrid(b) ||
    a.rows !== b.rows ||
    a.cols + b.cols > 150 ||
    a.rotation !== b.rotation ||
    !!a.mirrored !== !!b.mirrored ||
    a.gap !== b.gap ||
    a.step !== b.step ||
    a.pitch !== b.pitch ||
    a.roll !== b.roll ||
    a.height !== b.height ||
    a.modelUrl !== b.modelUrl ||
    a.z !== b.z ||
    a.rise !== b.rise ||
    a.reverse !== b.reverse ||
    a.start !== b.start ||
    rowMode(a) !== rowMode(b) ||
    (a.section || a.name) !== (b.section || b.name)
  )
    throw new VenueError(
      "INVALID_ARGUMENT",
      "合并需要同分区、等排数、同排号方向和间距的连续编号直排，合计不超过 150 列",
    );
  const d = local(a, b);
  const [left, right] = (a.mirrored ? -d.x : d.x) > 0 ? [a, b] : [b, a];
  const gap = Math.abs(d.x) - (span(a) + span(b)) / 2 - a.gap;
  const aisle = Math.round(gap / a.gap);
  if (
    Math.abs(d.y) > 0.01 ||
    Math.abs(gap - aisle * a.gap) > 0.01 ||
    ![0, 1].includes(aisle)
  )
    throw new VenueError(
      "CONFLICT",
      "请对齐两块直排，接缝保留一个座距或一条过道",
    );
  if (
    left.reverse
      ? right.first + right.cols !== left.first
      : left.first + left.cols !== right.first
  )
    throw new VenueError("CONFLICT", "请先使用同排座号接续，确保两块座号连续");
  const cols = left.cols + right.cols;
  const overrides = {
    ...mapOverrides(left, 0, left.cols, 0),
    ...mapOverrides(right, 0, right.cols, left.cols),
  };
  for (let r = 0; r < a.rows; r++) {
    const band = right.rowBands?.[r] || right.band;
    if (band === (left.rowBands?.[r] || left.band)) continue;
    for (let c = left.cols; c < cols; c++) {
      const k = r + "-" + c;
      overrides[k] = { band, ...overrides[k] };
    }
  }
  const cuts = [
    ...aisleCuts(left),
    ...(aisle ? [left.cols] : []),
    ...aisleCuts(right).map((n) => n + left.cols),
  ];
  const merged = {
    ...left,
    name: left.name.replace(/ · 前段$/, ""),
    cols,
    seatNamespace: uid(),
    seatIds: {
      ...gridIds(left, 0, left.cols, 0),
      ...gridIds(right, 0, right.cols, left.cols),
    },
    first: Math.min(a.first, b.first),
    aisles: cuts.join(","),
    overrides,
  };
  return {
    ...merged,
    ...world(left, {
      x: ((left.mirrored ? -1 : 1) * (span(merged) - span(left))) / 2,
      y: 0,
    }),
  };
}

// Explicit reflow for separately drawn blocks. Anchor the first block in local column order.
export function joinWithAisle(a: Block, b: Block) {
  assertUnlocked(a, b);
  const [left, right] =
    local(a, b).x * (a.mirrored ? -1 : 1) > 0 ? [a, b] : [b, a];
  const distance = (span(left) + span(right)) / 2 + 2 * left.gap;
  const section = left.section || left.name;
  const start = left.first;
  const first = left.reverse ? start + right.cols : start;
  const second = left.reverse ? start : start + left.cols;
  if (start + left.cols + right.cols - 1 > 9999)
    throw new VenueError("INVALID_ARGUMENT", "请调低起始座号");
  return mergeGrids(
    { ...left, section, first },
    {
      ...right,
      ...world(left, { x: left.mirrored ? -distance : distance, y: 0 }),
      section,
      first: second,
      start: left.start,
      rowMode: rowMode(left),
      reverse: left.reverse,
    },
  );
}

export function canSplitRows(b: Block) {
  return (
    canSplitGrid(b) ||
    (b.kind === "rows" &&
      !b.ellipse &&
      b.numbering === "continuous" &&
      (b.layout === "fan" || !!b.curve || !!b.rowWidths))
  );
}
export function splitRows(b: Block, after: number): Block[] {
  assertUnlocked(b);
  if (canSplitGrid(b)) return splitGrid(b, after);
  if (
    !canSplitRows(b) ||
    !Number.isInteger(after) ||
    after < 1 ||
    after >= b.cols
  )
    throw new VenueError(
      "INVALID_ARGUMENT",
      "请选连续编号的直排、弧形或扇形看台",
    );
  const fan = b.layout === "fan",
    cuts = aisleCuts(b),
    sign = b.mirrored ? -1 : 1;
  const widths = Array.from({ length: b.rows }, (_, r) => rowCount(b, r));
  const split = widths.map((n) =>
    fan ? Math.round((n * after) / b.cols) : after,
  );
  if (split.some((n, r) => n < 1 || n >= widths[r]))
    throw new VenueError("INVALID_ARGUMENT", "切点需要在每排内保留两段座位");
  const original = seats({
    ...b,
    overrides: Object.fromEntries(
      Object.entries(b.overrides).map(([k, v]) => [k, { fit: v.fit }]),
    ),
  });
  return [false, true].map((back) => {
    const from = back ? after : 0,
      to = back ? b.cols : after;
    const starts = split.map(
      (n, r) =>
        b.first +
        (b.rowOffsets?.[r] ?? 0) +
        (b.reverse ? (back ? 0 : widths[r] - n) : back ? n : 0),
    );
    const part: Block = {
      ...b,
      id: back ? uid() : b.id,
      section: b.section || b.name,
      name: b.name + (back ? " · 后段" : " · 前段"),
      cols: to - from,
      rowWidths: split.map((n, r) => (back ? widths[r] - n : n)),
      first: starts[0],
      rowOffsets: starts.map((n) => n - starts[0]),
      seatNamespace: uid(),
      seatIds: {},
      overrides: {},
      rowBands: { ...b.rowBands },
      aisles: cuts
        .filter((n) => n > from && n < to)
        .map((n) => n - from)
        .join(","),
    };
    const ratio = (part.cols + aisleCuts(part).length) / (b.cols + cuts.length);
    if (fan) {
      const angle = b.fanAngle ?? 90;
      part.fanAngle = angle * ratio;
      placeFan(
        part,
        fanCenter(b),
        b.rotation + (sign * (back ? -1 : 1) * (angle - part.fanAngle)) / 2,
      );
    } else {
      const x = ((back ? 1 : -1) * (span(b) - span(part))) / 2;
      Object.assign(
        part,
        world(b, { x: x * sign, y: -b.curve * ((2 * x) / span(b)) ** 2 }),
      );
      part.curve = b.curve * (span(part) / span(b)) ** 2;
    }
    // Reproject the source grid into each child's local axes, independently of manual nudges.
    const generated = seats(part);
    let cursor = 0,
      base = 0;
    for (let r = 0; r < b.rows; r++) {
      const first = back ? split[r] : 0,
        last = back ? widths[r] : split[r];
      for (let c = first; c < last; c++) {
        const old = original[base + c],
          s = generated[cursor++];
        const target = local(part, world(b, old));
        const fit = {
          x: sign * (target.x - s.x),
          y: target.y - s.y,
          angle: sign * (b.rotation + old.angle - part.rotation - s.angle),
          ...(old.aisleBefore === s.aisleBefore
            ? {}
            : { aisleBefore: old.aisleBefore }),
        };
        const meta = b.overrides[old.key] ?? {};
        const next = { ...copyOverride(meta), fit };
        if (meta.offset) {
          const delta = transform(
            { x: sign * meta.offset.x, y: meta.offset.y },
            b.rotation - part.rotation,
          );
          next.offset = { x: sign * delta.x, y: delta.y };
        }
        part.seatIds![s.key] = old.id;
        part.overrides[s.key] = next;
      }
      base += widths[r];
    }
    return part;
  });
}

// Rebuild from both current segments, including changes made since the original split.
export function mergeCurved(a: Block, b: Block): Block {
  assertUnlocked(a, b);
  const [left, right] = a.first < b.first !== a.reverse ? [a, b] : [b, a];
  const fan = left.layout === "fan";
  if (
    !left.rowWidths ||
    !right.rowWidths ||
    left.rows !== right.rows ||
    left.kind !== "rows" ||
    right.kind !== "rows" ||
    left.layout !== right.layout ||
    left.section !== right.section ||
    left.reverse !== right.reverse ||
    !!left.mirrored !== !!right.mirrored ||
    left.gap !== right.gap ||
    left.step !== right.step ||
    left.start !== right.start ||
    rowMode(left) !== rowMode(right) ||
    left.numbering !== "continuous" ||
    right.numbering !== "continuous" ||
    left.cols + right.cols > 150 ||
    left.z !== right.z ||
    left.rise !== right.rise ||
    left.stadiumId !== right.stadiumId
  )
    throw new VenueError(
      "INVALID_ARGUMENT",
      "请选中同一分区中拆出的两段，保持排数、间距、方向和编号规则一致",
    );
  const sign = left.mirrored ? -1 : 1;
  const widths = Array.from(
    { length: left.rows },
    (_, r) => rowCount(left, r) + rowCount(right, r),
  );
  const lead = left.reverse ? right : left,
    tail = lead === left ? right : left;
  if (
    widths.some(
      (_, r) =>
        lead.first + (lead.rowOffsets?.[r] ?? 0) + rowCount(lead, r) !==
        tail.first + (tail.rowOffsets?.[r] ?? 0),
    )
  )
    throw new VenueError("CONFLICT", "两段座号不连续，请检查每排起始座号");
  const merged: Block = {
    ...left,
    name: left.name.replace(/ · 前段$/, ""),
    cols: left.cols + right.cols,
    first: lead.first,
    rowOffsets: lead.rowOffsets?.slice(),
    rowWidths: widths,
    seatNamespace: uid(),
    seatIds: {},
    overrides: {},
  };
  const mismatch = () => {
    throw new VenueError(
      "CONFLICT",
      "两段的相对位置或曲率已变化，请先恢复拼接位置",
    );
  };
  const al = left.fanAngle ?? 90,
    ar = right.fanAngle ?? 90;
  const delta = ((((left.rotation - right.rotation) * sign) % 360) + 360) % 360;
  const unit = al / (left.cols + aisleCuts(left).length);
  const seam = fan
    ? (delta - (al + ar) / 2) / unit
    : (local(left, right).x * sign - (span(left) + span(right)) / 2) /
        left.gap -
      1;
  if (
    Math.abs(seam - Math.round(seam)) > 0.001 ||
    seam < -0.001 ||
    seam > 1.001
  )
    mismatch();
  merged.aisles = [
    ...aisleCuts(left),
    ...(seam > 0.5 ? [left.cols] : []),
    ...aisleCuts(right).map((c) => c + left.cols),
  ].join(",");
  if (fan) {
    const center = fanCenter(left),
      other = fanCenter(right);
    if (
      Math.hypot(center.x - other.x, center.y - other.y) > 0.01 ||
      Math.abs(ar - unit * (right.cols + aisleCuts(right).length)) > 0.001
    )
      mismatch();
    merged.fanAngle = al + ar + Math.round(seam) * unit;
    if (merged.fanAngle > 180.00001) mismatch();
    merged.fanAngle = Math.min(180, merged.fanAngle);
    placeFan(
      merged,
      center,
      left.rotation - (sign * (merged.fanAngle - al)) / 2,
    );
  } else {
    const base = span(left) > span(right) ? left : right;
    if (left.rotation !== right.rotation) mismatch();
    // Two singleton pieces retain the original end tangent in their local fit.
    merged.curve = span(base)
      ? base.curve * (span(merged) / span(base)) ** 2
      : (Math.tan(((left.overrides["0-0"]?.fit?.angle ?? 0) * Math.PI) / 180) *
          span(merged)) /
        4;
    const center = (p: Block, direction: number) => {
      const x = (direction * (span(merged) - span(p))) / 2;
      if (
        Math.abs(p.curve - merged.curve * (span(p) / span(merged)) ** 2) > 0.001
      )
        mismatch();
      return world(p, {
        x: -sign * x,
        y: merged.curve * ((2 * x) / span(merged)) ** 2,
      });
    };
    const p = center(left, -1),
      q = center(right, 1);
    if (Math.hypot(p.x - q.x, p.y - q.y) > 0.01) mismatch();
    Object.assign(merged, p);
  }
  const raw = seats(merged);
  let cursor = 0;
  const parts = [left, right].map((part) => ({
    part,
    list: seats({
      ...part,
      overrides: Object.fromEntries(
        Object.entries(part.overrides).map(([k, v]) => [k, { fit: v.fit }]),
      ),
    }),
    index: 0,
  }));
  for (let r = 0; r < left.rows; r++)
    for (const segment of parts) {
      const { part, list } = segment;
      for (let c = 0; c < rowCount(part, r); c++) {
        const old = list[segment.index++],
          s = raw[cursor++],
          target = local(merged, world(part, old));
        const { fit: _, ...meta } = part.overrides[old.key] ?? {};
        const angle =
          (part.rotation + old.angle - merged.rotation - s.angle + 1080) % 360;
        const correction = {
          x: sign * (target.x - s.x),
          y: target.y - s.y,
          angle: sign * (angle > 180 ? angle - 360 : angle),
        };
        const next = copyOverride(meta);
        if (
          Math.hypot(correction.x, correction.y, correction.angle) > 1e-6 ||
          old.aisleBefore !== s.aisleBefore
        )
          next.fit = { ...correction, aisleBefore: old.aisleBefore };
        if (meta.offset) {
          const p = transform(
            { x: sign * meta.offset.x, y: meta.offset.y },
            part.rotation - merged.rotation,
          );
          next.offset = { x: sign * p.x, y: p.y };
        }
        if (!meta.band && old.band !== s.band) next.band = old.band;
        merged.seatIds![s.key] = old.id;
        if (Object.keys(next).length) merged.overrides[s.key] = next;
      }
    }
  delete merged.rowWidths;
  if (widths.some((n, r) => n !== rowCount(merged, r)))
    merged.rowWidths = widths;
  if (!merged.rowOffsets?.some(Boolean)) delete merged.rowOffsets;
  return merged;
}
