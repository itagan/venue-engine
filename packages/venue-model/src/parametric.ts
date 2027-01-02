import { immutable } from "./immutable";
import { MAX_PARAMETRIC_SEATS } from "@itagan/venue-geometry/rows";
import {
  rowX,
  rowY,
  seatNumber,
  rowText,
  aisleCuts,
} from "@itagan/venue-geometry/rows";
import type {
  ReadView,
  CustomParametricGenerator,
  ParametricSpec,
  VenueEntity,
  VenueSeat,
} from "./scene";
import { VenueError } from "./errors";
import { validSeatAnnotations } from "./seat-annotations";
import { isCustomParametricGenerator, isValidParametricSpec } from "./viewer";

export { MAX_PARAMETRIC_SEATS };

export type ParametricSeatDraft = Omit<
  VenueSeat,
  "id" | "entityId" | "floorId"
> & {
  id?: string;
};

export type ParametricSeatBuilder = (
  entity: ReadView<VenueEntity>,
  spec: ReadView<ParametricSpec>,
) => ParametricSeatDraft[];

export interface RebuildParametricOptions {
  /** Host-supplied builders keyed by `x-*` custom generator name. */
  generators?: Readonly<
    Record<CustomParametricGenerator, ParametricSeatBuilder>
  >;
  /** IDs reserved by other entities, hidden slots and earlier releases. */
  reservedIds?: ReadonlySet<string>;
  /** Optional deterministic ID generator for newly added seats. */
  createSeatId?: (
    entity: ReadView<VenueEntity>,
    draft: ReadView<ParametricSeatDraft>,
    index: number,
  ) => string;
  /**
   * Policy when an explicit `createSeatId` or `draft.id` collides with an
   * existing (including retired) or already-allocated seat ID.
   * Defaults to `"throw"`.
   */
  retiredIdPolicy?: "throw" | "reassign";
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

function nonNegInt(
  v: unknown,
  fallback: number,
  entityId: string,
  generator: string,
  param: string,
): number {
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
    throw new VenueError(
      "INVALID_ARGUMENT",
      `参数化参数 ${param} 必须为非负整数`,
      {
        entityId,
        generator,
        param,
        value: v,
      },
    );
  }
  return v;
}

function nonNegFinite(
  v: unknown,
  fallback: number,
  entityId: string,
  generator: string,
  param: string,
): number {
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    throw new VenueError(
      "INVALID_ARGUMENT",
      `参数化参数 ${param} 必须为有限非负数`,
      {
        entityId,
        generator,
        param,
        value: v,
      },
    );
  }
  return v;
}

function assertSeatLimit(
  entityId: string,
  generator: string,
  count: number,
): void {
  if (!Number.isSafeInteger(count) || count > MAX_PARAMETRIC_SEATS) {
    throw new VenueError("INVALID_ARGUMENT", "参数化生成座位数超出上限", {
      entityId,
      generator,
      count,
      limit: MAX_PARAMETRIC_SEATS,
    });
  }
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
  entity: ReadView<VenueEntity>,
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
  entity: ReadView<VenueEntity>,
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
  entity: ReadView<VenueEntity>,
  p: Record<string, unknown>,
  stadium: boolean,
): ParametricSeatDraft[] {
  const generator = stadium ? "stadium" : "rows";
  const rows = nonNegInt(p.rows, 1, entity.id, generator, "rows");
  const cols = nonNegInt(p.cols, 1, entity.id, generator, "cols");
  const extra = nonNegInt(p.extra, 0, entity.id, generator, "extra");
  const gap = nonNegFinite(p.gap, 0.9, entity.id, generator, "gap");
  const step = nonNegFinite(p.step, 1.0, entity.id, generator, "step");
  const totalSeats = rows * cols + ((rows * (rows - 1)) / 2) * extra;
  assertSeatLimit(entity.id, generator, totalSeats);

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

  if (entity.parametric?.version === 2) {
    if (
      typeof p.aisles !== "string" ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(first) ||
      gap <= 0 ||
      step <= 0 ||
      curve !== 0
    )
      throw new VenueError("INVALID_ARGUMENT", "直排参数无效");
    const cuts = aisleCuts(p.aisles);
    const mode =
      typeof p.rowMode === "string" && p.rowMode
        ? p.rowMode
        : letters
          ? "letter"
          : "number";
    const numbering = {
      first,
      reverse,
      rowOffsets,
      numbering: String(p.numbering),
    };
    const seats: ParametricSeatDraft[] = [];
    for (let r = 0, offset = 0; r < rows; r++) {
      const n = cols + r * extra,
        gaps = cuts.filter((k) => k < n);
      const label = rowText(mode, start + r);
      for (let c = 0; c < n; c++) {
        const x = rowX(c, n, gaps, gap) * (mirrored ? -1 : 1);
        seats.push(
          makeDraft(
            entity,
            r,
            c,
            x,
            r * rise,
            rowY(r, rows, step),
            0,
            label,
            String(seatNumber(numbering, r, c, n, offset)),
            gaps.includes(c),
          ),
        );
      }
      offset += n;
    }
    return seats;
  }
  const out: ParametricSeatDraft[] = [];
  for (let r = 0; r < rows; r++) {
    const rowCols = cols + r * extra;
    const rowLabel = formatRowLabel(r, letters, start);
    const offsetX = rowOffsets[r] ?? 0;
    const rowW =
      stadium && rowWidths[r] !== undefined
        ? rowWidths[r]
        : Math.max(0, rowCols - 1) * gap;
    const rowGap = rowCols > 1 ? rowW / (rowCols - 1) : 0;
    const halfW = rowW / 2;
    const ly = r * rise;
    for (let c = 0; c < rowCols; c++) {
      const baseX = c * rowGap - halfW;
      const lx = (mirrored ? -baseX : baseX) + offsetX;
      const norm = halfW > 0 ? baseX / halfW : 0;
      const lz = r * step + curve * norm * norm;
      const localAngle =
        halfW > 0 && curve !== 0
          ? (Math.atan((2 * curve * norm) / halfW) * 180) / Math.PI
          : 0;
      const seatLabel = String(reverse ? first + (rowCols - 1 - c) : first + c);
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
  entity: ReadView<VenueEntity>,
  p: Record<string, unknown>,
): ParametricSeatDraft[] {
  const cols = nonNegInt(p.cols, 6, entity.id, "table", "cols");
  const w = nonNegFinite(p.w, entity.width, entity.id, "table", "w") || 1.2;
  const h = nonNegFinite(p.h, entity.depth, entity.id, "table", "h") || 1.2;
  assertSeatLimit(entity.id, "table", cols);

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
  entity: ReadView<VenueEntity>,
  p: Record<string, unknown>,
): ParametricSeatDraft[] {
  const rows = nonNegInt(p.rows, 1, entity.id, "fan", "rows");
  const cols = nonNegInt(p.cols, 1, entity.id, "fan", "cols");
  const gap = nonNegFinite(p.gap, 0.9, entity.id, "fan", "gap");
  const step = nonNegFinite(p.step, 1.0, entity.id, "fan", "step");
  assertSeatLimit(entity.id, "fan", rows * cols);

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
  entity: ReadView<VenueEntity>,
  p: Record<string, unknown>,
): ParametricSeatDraft[] {
  const rows = nonNegInt(p.rows, 1, entity.id, "ellipse", "rows");
  const cols = nonNegInt(p.cols, 1, entity.id, "ellipse", "cols");
  const step = nonNegFinite(p.step, 1.0, entity.id, "ellipse", "step");
  assertSeatLimit(entity.id, "ellipse", rows * cols);

  const rise = num(p.rise, 0);
  const el =
    p.ellipse && typeof p.ellipse === "object" && !Array.isArray(p.ellipse)
      ? (p.ellipse as Record<string, unknown>)
      : {};
  const a = nonNegFinite(
    el.a,
    Math.max(entity.width, 2) / 2,
    entity.id,
    "ellipse",
    "ellipse.a",
  );
  const b = nonNegFinite(
    el.b,
    Math.max(entity.depth, 2) / 2,
    entity.id,
    "ellipse",
    "ellipse.b",
  );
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
 * in world meters, performing two-phase identity matching (exact `anchorId` first,
 * then `(rowIndex, columnIndex)` fallback strictly for anchorless legacy seats)
 * while preventing silent reuse of retired seat IDs.
 */
export function rebuildEntityFromParametric(
  entity: ReadView<VenueEntity>,
  existingSeats: readonly VenueSeat[] = [],
  options?: RebuildParametricOptions,
): RebuildParametricResult {
  const idFactory = options?.createSeatId?.bind(options);
  if (idFactory || isCustomParametricGenerator(entity.parametric?.generator))
    entity = immutable(structuredClone(entity));
  const spec = entity.parametric;
  if (!spec || !isValidParametricSpec(spec)) {
    throw new VenueError("INVALID_ARGUMENT", "实体 parametric 定义无效或缺失", {
      entityId: entity.id,
    });
  }
  const custom = isCustomParametricGenerator(spec.generator);
  if (
    spec.sourceOnly ||
    (spec.version === 2
      ? spec.generator !== "rows"
      : spec.version !== 1 ||
        (!custom && typeof spec.params.aisles === "string"))
  ) {
    throw new VenueError(
      "INVALID_ARGUMENT",
      "该来源或生成器版本仅支持读取展开快照",
      { entityId: entity.id, generator: spec.generator, version: spec.version },
    );
  }
  if (!custom) {
    for (const field of ["rows", "cols"] as const) {
      const count = spec.params[field];
      if (
        count !== undefined &&
        (typeof count !== "number" ||
          !Number.isSafeInteger(count) ||
          count <= 0)
      )
        throw new VenueError("INVALID_ARGUMENT", "行列数无效", { field });
    }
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
          { entityId: entity.id, generator: spec.generator },
        );
      }
      const builder = options?.generators?.[spec.generator];
      if (typeof builder !== "function") {
        throw new VenueError(
          "INVALID_ARGUMENT",
          `未注册自定义参数化生成器: ${spec.generator}`,
          { entityId: entity.id, generator: spec.generator },
        );
      }
      drafts = builder(entity, spec);
      if (!Array.isArray(drafts) || !drafts.length)
        throw new VenueError("INVALID_ARGUMENT", "自定义生成器未返回座位");
      assertSeatLimit(entity.id, spec.generator, drafts.length);
      // Each seat owns its position even if the builder reused a point.
      drafts = drafts.map(
        (d) =>
          d && {
            ...d,
            position: { ...d.position },
            ...(Array.isArray(d.tags) && { tags: d.tags.slice() }),
          },
      );
      break;
    }
  }

  const anchors = new Set<string>();
  const grid = new Set<string>();
  for (const d of drafts) {
    const key =
      d?.rowIndex === undefined || d.columnIndex === undefined
        ? undefined
        : d.rowIndex + ":" + d.columnIndex;
    if (
      !d ||
      !validSeatAnnotations(d) ||
      ![d.position?.x, d.position?.y, d.position?.z, d.rotation].every(
        Number.isFinite,
      ) ||
      (d.anchorId !== undefined &&
        (typeof d.anchorId !== "string" ||
          !d.anchorId.trim() ||
          anchors.has(d.anchorId))) ||
      (key && grid.has(key))
    )
      throw new VenueError(
        "INVALID_ARGUMENT",
        "生成座位的坐标、锚点或行列无效",
      );
    if (d.anchorId) anchors.add(d.anchorId);
    if (key) grid.add(key);
  }
  const existingIds = new Set<string>(options?.reservedIds);
  existingIds.add(entity.id);
  const byAnchor = new Map<string, VenueSeat>();
  const byGridNoAnchor = new Map<string, VenueSeat>();
  for (const s of existingSeats) {
    if (!validSeatAnnotations(s))
      throw new VenueError("INVALID_ARGUMENT", "已有座位的禁用状态或标签无效", {
        seatId: s.id,
      });
    if (
      s.entityId !== entity.id ||
      s.floorId !== entity.floorId ||
      typeof s.id !== "string" ||
      !s.id.trim() ||
      existingIds.has(s.id) ||
      (s.anchorId !== undefined &&
        (typeof s.anchorId !== "string" ||
          !s.anchorId.trim() ||
          byAnchor.has(s.anchorId)))
    )
      throw new VenueError("CONFLICT", "已有座位身份冲突或归属不符", {
        seatId: s.id,
      });
    existingIds.add(s.id);
    if (s.anchorId) {
      byAnchor.set(s.anchorId, s);
    } else if (
      typeof s.rowIndex === "number" &&
      typeof s.columnIndex === "number" &&
      Number.isFinite(s.rowIndex) &&
      Number.isFinite(s.columnIndex)
    ) {
      const k = `${s.rowIndex}:${s.columnIndex}`;
      if (byGridNoAnchor.has(k))
        throw new VenueError("CONFLICT", "无锚座位行列重复");
      byGridNoAnchor.set(k, s);
    }
  }

  const matchedByDraft = new Array<VenueSeat | undefined>(drafts.length);
  const retainedIds = new Set<string>();

  // Phase 1: exact anchorId matching across all drafts first.
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    if (!draft.anchorId) continue;
    const candidate = byAnchor.get(draft.anchorId);
    if (candidate && !retainedIds.has(candidate.id)) {
      matchedByDraft[i] = candidate;
      retainedIds.add(candidate.id);
    }
  }

  // Phase 2: (rowIndex, columnIndex) fallback strictly for anchorless existing seats.
  for (let i = 0; i < drafts.length; i++) {
    if (matchedByDraft[i]) continue;
    const draft = drafts[i];
    if (
      typeof draft.rowIndex === "number" &&
      typeof draft.columnIndex === "number"
    ) {
      const candidate = byGridNoAnchor.get(
        `${draft.rowIndex}:${draft.columnIndex}`,
      );
      if (candidate && !retainedIds.has(candidate.id)) {
        matchedByDraft[i] = candidate;
        retainedIds.add(candidate.id);
      }
    }
  }

  const allocatedIds = new Set<string>(retainedIds);
  const retiredIdPolicy = options?.retiredIdPolicy ?? "throw";
  const seats: VenueSeat[] = [];
  const added: string[] = [];
  const retained: string[] = [];

  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    const matched = matchedByDraft[i];

    if (matched) {
      retained.push(matched.id);
      const keepRowLabel = Boolean(matched.customRowLabel);
      const disabled = matched.disabled ?? draft.disabled;
      const tags = matched.tags ?? draft.tags;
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
        ...(disabled !== undefined && { disabled }),
        ...(tags !== undefined && { tags: tags.slice() }),
      });
    } else {
      const fallbackId = `${entity.id}:${draft.anchorId ?? `${draft.rowIndex ?? 0}-${draft.columnIndex ?? i}`}`;
      const explicitId =
        idFactory?.(entity, immutable(structuredClone(draft)), i) ?? draft.id;
      let id: string;
      if (explicitId !== undefined) {
        if (typeof explicitId !== "string" || !explicitId.trim())
          throw new VenueError("INVALID_ARGUMENT", "新座位 ID 无效");
        if (existingIds.has(explicitId) || allocatedIds.has(explicitId)) {
          if (retiredIdPolicy !== "reassign") {
            throw new VenueError("CONFLICT", "座位 ID 与已有或退休座位冲突", {
              entityId: entity.id,
              seatId: explicitId,
            });
          }
          id = fallbackId;
          let suffix = 1;
          while (existingIds.has(id) || allocatedIds.has(id)) {
            id = `${fallbackId}-${suffix++}`;
          }
        } else {
          id = explicitId;
        }
      } else {
        id = fallbackId;
        let suffix = 1;
        while (existingIds.has(id) || allocatedIds.has(id)) {
          id = `${fallbackId}-${suffix++}`;
        }
      }
      allocatedIds.add(id);
      added.push(id);
      seats.push({
        ...draft,
        ...(draft.tags !== undefined && { tags: draft.tags.slice() }),
        id,
        entityId: entity.id,
        floorId: entity.floorId,
      });
    }
  }

  const removed = existingSeats
    .filter((s) => !retainedIds.has(s.id))
    .map((s) => s.id);

  return { seats, added, retained, removed };
}
