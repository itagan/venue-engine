import type {
  CustomParametricGenerator,
  ParametricSpec,
  VenueEntity,
  VenueSeat,
} from "./scene";
import { VenueError } from "./errors";
import { isCustomParametricGenerator, isValidParametricSpec } from "./viewer";

export type ParametricSeatDraft = Omit<
  VenueSeat,
  "id" | "entityId" | "floorId"
> & {
  id?: string;
};

export type ParametricSeatBuilder = (
  entity: Readonly<VenueEntity>,
  spec: Readonly<ParametricSpec>,
) => ParametricSeatDraft[];

export interface RebuildParametricOptions {
  /** Host-supplied builders keyed by `x-*` custom generator name. */
  generators?: Readonly<
    Record<CustomParametricGenerator, ParametricSeatBuilder>
  >;
  /** Optional deterministic ID generator for newly added seats. */
  createSeatId?: (
    entity: Readonly<VenueEntity>,
    draft: Readonly<ParametricSeatDraft>,
    index: number,
  ) => string;
}

export interface RebuildParametricResult {
  seats: VenueSeat[];
  added: string[];
  retained: string[];
  removed: string[];
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function numArray(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (x): x is number => typeof x === "number" && Number.isFinite(x),
  );
}

function formatRowLabel(
  index: number,
  letters: boolean,
  start: number,
): string {
  if (!letters) return String(start + index);
  let n = start + index;
  if (n <= 0) return String(n);
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function localToWorld(
  entity: Readonly<VenueEntity>,
  lx: number,
  ly: number,
  lz: number,
  localAngle: number,
) {
  const rad = (entity.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    position: {
      x: entity.position.x + lx * cos - lz * sin,
      y: entity.position.y + ly,
      z: entity.position.z + lx * sin + lz * cos,
    },
    rotation: entity.rotation + localAngle,
  };
}

function makeDraft(
  entity: Readonly<VenueEntity>,
  r: number,
  c: number,
  lx: number,
  ly: number,
  lz: number,
  localAngle: number,
  rowLabel: string,
  seatLabel: string,
  aisleBefore: boolean,
): ParametricSeatDraft {
  const pose = localToWorld(entity, lx, ly, lz, localAngle);
  return {
    position: pose.position,
    rotation: pose.rotation,
    localX: lx,
    rowIndex: r,
    columnIndex: c,
    anchorId: `${r}-${c}`,
    rowLabel,
    autoRow: rowLabel,
    customRowLabel: false,
    seatLabel,
    accessible: false,
    companion: false,
    aisleBefore,
    styleId: entity.styleId,
  };
}

function buildRows(
  entity: Readonly<VenueEntity>,
  p: Record<string, unknown>,
  stadium: boolean,
): ParametricSeatDraft[] {
  const rows = Math.max(0, Math.trunc(num(p.rows, 1)));
  const cols = Math.max(0, Math.trunc(num(p.cols, 1)));
  const gap = num(p.gap, 0.9);
  const step = num(p.step, 1.0);
  const curve = num(p.curve, 0);
  const rise = num(p.rise, 0);
  const start = num(p.start, 1);
  const first = num(p.first, 1);
  const letters = Boolean(p.letters);
  const reverse = Boolean(p.reverse);
  const mirrored = Boolean(p.mirrored);
  const aisles = new Set(numArray(p.aisles));
  const rowOffsets = numArray(p.rowOffsets);
  const rowWidths = stadium ? numArray(p.rowWidths) : [];

  const out: ParametricSeatDraft[] = [];
  for (let r = 0; r < rows; r++) {
    const rowLabel = formatRowLabel(r, letters, start);
    const offsetX = rowOffsets[r] ?? 0;
    const rowW =
      stadium && rowWidths[r] !== undefined
        ? rowWidths[r]
        : Math.max(0, cols - 1) * gap;
    const rowGap = cols > 1 ? rowW / (cols - 1) : 0;
    const halfW = rowW / 2;
    const ly = r * rise;
    for (let c = 0; c < cols; c++) {
      const baseX = c * rowGap - halfW;
      const lx = (mirrored ? -baseX : baseX) + offsetX;
      const norm = halfW > 0 ? baseX / halfW : 0;
      const lz = r * step + curve * norm * norm;
      const localAngle =
        halfW > 0 && curve !== 0
          ? (Math.atan((2 * curve * norm) / halfW) * 180) / Math.PI
          : 0;
      const seatLabel = String(reverse ? first + (cols - 1 - c) : first + c);
      out.push(
        makeDraft(
          entity,
          r,
          c,
          lx,
          ly,
          lz,
          mirrored ? -localAngle : localAngle,
          rowLabel,
          seatLabel,
          aisles.has(c),
        ),
      );
    }
  }
  return out;
}

function buildTable(
  entity: Readonly<VenueEntity>,
  p: Record<string, unknown>,
): ParametricSeatDraft[] {
  const cols = Math.max(0, Math.trunc(num(p.cols, 6)));
  const w = num(p.w, entity.width) || 1.2;
  const h = num(p.h, entity.depth) || 1.2;
  const rx = w / 2 + 0.35;
  const rz = h / 2 + 0.35;
  const first = num(p.first, 1);
  const reverse = Boolean(p.reverse);
  const out: ParametricSeatDraft[] = [];
  for (let c = 0; c < cols; c++) {
    const theta = (c / Math.max(1, cols)) * Math.PI * 2 - Math.PI / 2;
    const lx = rx * Math.cos(theta);
    const lz = rz * Math.sin(theta);
    const localAngle = ((theta + Math.PI / 2) * 180) / Math.PI + 180;
    const seatLabel = String(reverse ? first + (cols - 1 - c) : first + c);
    out.push(
      makeDraft(entity, 0, c, lx, 0, lz, localAngle, "1", seatLabel, false),
    );
  }
  return out;
}

function buildFan(
  entity: Readonly<VenueEntity>,
  p: Record<string, unknown>,
): ParametricSeatDraft[] {
  const rows = Math.max(0, Math.trunc(num(p.rows, 1)));
  const cols = Math.max(0, Math.trunc(num(p.cols, 1)));
  const gap = num(p.gap, 0.9);
  const step = num(p.step, 1.0);
  const rise = num(p.rise, 0);
  const fanAngle = num(p.fanAngle, 90);
  const spanRad = (fanAngle * Math.PI) / 180;
  const r0 =
    cols > 1 && Math.abs(spanRad) > 1e-6
      ? Math.max(step, ((cols - 1) * gap) / Math.abs(spanRad))
      : step * 2;
  const start = num(p.start, 1);
  const first = num(p.first, 1);
  const letters = Boolean(p.letters);
  const reverse = Boolean(p.reverse);
  const aisles = new Set(numArray(p.aisles));

  const out: ParametricSeatDraft[] = [];
  for (let r = 0; r < rows; r++) {
    const rowLabel = formatRowLabel(r, letters, start);
    const radius = r0 + r * step;
    const ly = r * rise;
    for (let c = 0; c < cols; c++) {
      const t = cols > 1 ? c / (cols - 1) - 0.5 : 0;
      const theta = t * spanRad;
      const lx = radius * Math.sin(theta);
      const lz = radius * Math.cos(theta) - r0;
      const localAngle = (-theta * 180) / Math.PI;
      const seatLabel = String(reverse ? first + (cols - 1 - c) : first + c);
      out.push(
        makeDraft(
          entity,
          r,
          c,
          lx,
          ly,
          lz,
          localAngle,
          rowLabel,
          seatLabel,
          aisles.has(c),
        ),
      );
    }
  }
  return out;
}

function buildEllipse(
  entity: Readonly<VenueEntity>,
  p: Record<string, unknown>,
): ParametricSeatDraft[] {
  const rows = Math.max(0, Math.trunc(num(p.rows, 1)));
  const cols = Math.max(0, Math.trunc(num(p.cols, 1)));
  const step = num(p.step, 1.0);
  const rise = num(p.rise, 0);
  const el =
    p.ellipse && typeof p.ellipse === "object" && !Array.isArray(p.ellipse)
      ? (p.ellipse as Record<string, unknown>)
      : {};
  const a = num(el.a, Math.max(entity.width, 2) / 2);
  const b = num(el.b, Math.max(entity.depth, 2) / 2);
  const startAngle = num(el.start, -Math.PI / 3);
  const endAngle = num(el.end, Math.PI / 3);
  const start = num(p.start, 1);
  const first = num(p.first, 1);
  const letters = Boolean(p.letters);
  const reverse = Boolean(p.reverse);
  const aisles = new Set(numArray(p.aisles));

  const out: ParametricSeatDraft[] = [];
  for (let r = 0; r < rows; r++) {
    const rowLabel = formatRowLabel(r, letters, start);
    const ra = a + r * step;
    const rb = b + r * step;
    const ly = r * rise;
    for (let c = 0; c < cols; c++) {
      const t = cols > 1 ? c / (cols - 1) : 0.5;
      const theta = startAngle + (endAngle - startAngle) * t;
      const lx = ra * Math.sin(theta);
      const lz = rb * Math.cos(theta);
      const localAngle =
        (Math.atan2(-ra * Math.cos(theta), rb * Math.sin(theta)) * 180) /
          Math.PI +
        90;
      const seatLabel = String(reverse ? first + (cols - 1 - c) : first + c);
      out.push(
        makeDraft(
          entity,
          r,
          c,
          lx,
          ly,
          lz,
          localAngle,
          rowLabel,
          seatLabel,
          aisles.has(c),
        ),
      );
    }
  }
  return out;
}

/**
 * Pure, Plan-free Phase B rebuild contract: expands `entity.parametric` directly
 * in world meters, matching `existingSeats` by `anchorId` (falling back to
 * `(rowIndex, columnIndex)`) to preserve seat IDs and per-seat overrides.
 */
export function rebuildEntityFromParametric(
  entity: Readonly<VenueEntity>,
  existingSeats: readonly VenueSeat[] = [],
  options?: RebuildParametricOptions,
): RebuildParametricResult {
  const spec = entity.parametric;
  if (!spec || !isValidParametricSpec(spec)) {
    throw new VenueError("INVALID_ARGUMENT", "实体 parametric 定义无效或缺失");
  }
  let drafts: ParametricSeatDraft[];
  switch (spec.generator) {
    case "rows":
      drafts = buildRows(entity, spec.params, false);
      break;
    case "stadium":
      drafts = buildRows(entity, spec.params, true);
      break;
    case "table":
      drafts = buildTable(entity, spec.params);
      break;
    case "fan":
      drafts = buildFan(entity, spec.params);
      break;
    case "ellipse":
      drafts = buildEllipse(entity, spec.params);
      break;
    default: {
      if (!isCustomParametricGenerator(spec.generator)) {
        throw new VenueError(
          "INVALID_ARGUMENT",
          `不支持的参数化生成器: ${String(spec.generator)}`,
        );
      }
      const builder = options?.generators?.[spec.generator];
      if (typeof builder !== "function") {
        throw new VenueError(
          "INVALID_ARGUMENT",
          `未注册自定义参数化生成器: ${spec.generator}`,
        );
      }
      drafts = builder(entity, spec);
      break;
    }
  }

  const byAnchor = new Map<string, VenueSeat>();
  const byGrid = new Map<string, VenueSeat>();
  for (const s of existingSeats) {
    if (s.anchorId && !byAnchor.has(s.anchorId)) byAnchor.set(s.anchorId, s);
    if (
      typeof s.rowIndex === "number" &&
      typeof s.columnIndex === "number" &&
      Number.isFinite(s.rowIndex) &&
      Number.isFinite(s.columnIndex)
    ) {
      const k = `${s.rowIndex}:${s.columnIndex}`;
      if (!byGrid.has(k)) byGrid.set(k, s);
    }
  }

  const usedIds = new Set<string>();
  const seats: VenueSeat[] = [];
  const added: string[] = [];
  const retained: string[] = [];

  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    let matched: VenueSeat | undefined;
    if (draft.anchorId) {
      const candidate = byAnchor.get(draft.anchorId);
      if (candidate && !usedIds.has(candidate.id)) matched = candidate;
    }
    if (
      !matched &&
      typeof draft.rowIndex === "number" &&
      typeof draft.columnIndex === "number"
    ) {
      const candidate = byGrid.get(`${draft.rowIndex}:${draft.columnIndex}`);
      if (candidate && !usedIds.has(candidate.id)) matched = candidate;
    }

    if (matched) {
      usedIds.add(matched.id);
      retained.push(matched.id);
      const keepRowLabel = Boolean(matched.customRowLabel);
      seats.push({
        id: matched.id,
        entityId: entity.id,
        floorId: entity.floorId,
        position: draft.position,
        rotation: draft.rotation,
        localX: draft.localX,
        anchorId: draft.anchorId ?? matched.anchorId,
        rowIndex: draft.rowIndex,
        columnIndex: draft.columnIndex,
        rowLabel: keepRowLabel ? matched.rowLabel : draft.rowLabel,
        autoRow: draft.autoRow ?? matched.autoRow,
        customRowLabel: matched.customRowLabel ?? draft.customRowLabel,
        seatLabel: draft.seatLabel,
        accessible: matched.accessible,
        companion: matched.companion,
        aisleBefore: draft.aisleBefore,
        styleId: matched.styleId ?? draft.styleId,
        hasNote: matched.hasNote ?? draft.hasNote,
      });
    } else {
      const fallbackId = `${entity.id}:${draft.anchorId ?? `${draft.rowIndex ?? 0}-${draft.columnIndex ?? i}`}`;
      let id =
        options?.createSeatId?.(entity, draft, i) ?? draft.id ?? fallbackId;
      let suffix = 1;
      while (usedIds.has(id)) {
        id = `${fallbackId}-${suffix++}`;
      }
      usedIds.add(id);
      added.push(id);
      seats.push({
        ...draft,
        id,
        entityId: entity.id,
        floorId: entity.floorId,
      });
    }
  }

  const removed: string[] = [];
  for (const s of existingSeats) {
    if (!usedIds.has(s.id)) removed.push(s.id);
  }

  return { seats, added, retained, removed };
}
