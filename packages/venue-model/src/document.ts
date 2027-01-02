import { invalidFeature } from "./features";
import { sameValue, snapshot } from "./plain-data";
import { VenueError } from "./errors";
import { validSeatAnnotations } from "./seat-annotations";
import { sameRing, seatId, rowCount, geometry } from "@itagan/venue-placement";
import {
  world,
  polygonPoints,
  polygonHolePoints,
} from "@itagan/venue-geometry";
import type { Plan } from "./index";
import type { Block, Override } from "@itagan/venue-placement";

export const DOCUMENT_SLOT_LIMIT = 1_000_000;
const BLOCK_SLOT_LIMIT = 100_000;

// All IDs are opaque and scoped to a document. Hidden slots still reserve an ID.
export function identityError(plan: Plan) {
  return inspectIdentity(plan, false);
}
function inspectIdentity(plan: Plan, strict: boolean) {
  // Generated IDs end with "/row-column". Unique namespaces make their
  // slot ranges disjoint. A slash in an object ID or any explicit mapping
  // requires exact enumeration (including hidden slots), just as before.
  const namespaces = new Set<string>();
  const generated = plan.areas.every((a) =>
    a.blocks.every((b) => {
      if (
        typeof b.id !== "string" ||
        b.id.includes("/") ||
        b.seatIds !== undefined
      )
        return false;
      if (b.kind !== "rows" && b.kind !== "table") return true;
      const key = b.seatNamespace ?? b.id;
      if (namespaces.has(key)) return false;
      namespaces.add(key);
      return true;
    }),
  );
  let slots = 0;
  const floors = new Set<string>();
  const used = new Set<string>();
  const reserve = (id: string) => {
    if (typeof id !== "string" || !id.trim() || used.has(id)) return false;
    used.add(id);
    return true;
  };
  for (const a of plan.areas) {
    if (!a.id?.trim() || floors.has(a.id))
      return "区域 ID 无效或重复 · " + a.name + " / " + a.id;
    floors.add(a.id);
    for (const b of a.blocks) {
      if (!reserve(b.id))
        return "对象 ID 无效或重复 · " + a.name + " / " + b.name + " / " + b.id;
      if (b.kind !== "rows" && b.kind !== "table") continue;
      if (
        b.seatNamespace !== undefined &&
        (typeof b.seatNamespace !== "string" || !b.seatNamespace.trim())
      )
        return "座位命名空间无效 · " + a.name + " / " + b.id;
      if (
        b.kind === "rows" &&
        (!Number.isSafeInteger(b.rows) ||
          b.rows < 1 ||
          b.rows > BLOCK_SLOT_LIMIT)
      )
        return "单块行数超限 · " + b.id;
      let blockSlots = 0;
      for (let r = 0; r < (b.kind === "table" ? 1 : b.rows); r++) {
        const count = rowCount(b, r);
        if (!Number.isSafeInteger(count) || count < 1)
          return a.name + " / " + b.id + " 第 " + (r + 1) + " 排座位数无效";
        slots += count;
        blockSlots += count;
        if (blockSlots > BLOCK_SLOT_LIMIT || slots > DOCUMENT_SLOT_LIMIT)
          return "座位槽位超限 · " + b.id;
        if (generated) continue;
        for (let c = 0; c < count; c++) {
          if (!reserve(seatId(b, r + "-" + c)))
            return (
              "座位 ID 无效或重复 · " +
              seatId(b, r + "-" + c) +
              " / " +
              a.name +
              " / " +
              b.id +
              " / " +
              r +
              "-" +
              c
            );
        }
      }
    }
  }
  if (
    plan.features !== undefined &&
    invalidFeature(plan.features, floors, strict) !== undefined
  )
    return "空间要素无效";
}

export * from "./scene";
import type {
  ExtensionValue,
  ParametricGenerator,
  ParametricSpec,
  VenueDocument,
  VenueEntity,
  VenueSeat,
} from "./scene";

function projectBlock(
  a: Plan["areas"][number],
  b: Block,
  scale: number,
  styles: ReadonlySet<string>,
): { entity: VenueEntity; seats: VenueSeat[] } {
  const position = (p: { x: number; y: number }, height: number) => {
    const point = { x: p.x * scale, y: a.elevation + height, z: p.y * scale };
    if (
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      !Number.isFinite(point.z)
    )
      throw new VenueError("INVALID_ARGUMENT", "空间坐标无效");
    return point;
  };
  const location = a.name + " / " + b.name + " / " + b.id;
  if (b.kind === "standing" && !styles.has(b.band))
    throw new VenueError("INVALID_ARGUMENT", location + " 引用了未知样式组");
  const shape = geometry(b);
  const entity: VenueEntity = {
    id: b.id,
    floorId: a.id,
    kind: b.kind,
    name: b.name,
    section: b.section,
    regionId: b.boundaryId,
    position: position(b, b.z),
    rotation: b.rotation,
    width: (b.kind === "rows" ? shape.w : b.w) * scale,
    depth: (b.kind === "rows" ? shape.h : b.h) * scale,
    height: b.height,
    rowSpacing: b.kind === "rows" ? b.step * scale : undefined,
    styleId: b.band,
    capacity: b.kind === "standing" ? b.capacity : undefined,
    appearance: {
      color: b.color,
      tableShape: b.tableShape,
      objectType: b.objectType,
      fontSize: b.fontSize,
      mirrored: b.mirrored,
      fan: b.layout === "fan",
      stadium: !!b.stadiumId,
      joined:
        b.layout === "fan" &&
        a.blocks.some((other) => other !== b && sameRing(b, other)),
      caption:
        b.section ||
        (b.rows > 1 && (b.start !== 1 || !b.letters) ? b.name : undefined),
    },
    ...(b.holes?.length
      ? {
          holes: polygonHolePoints(b)?.map((ring) =>
            ring.map((p) => position(world(b, p), b.z)),
          ),
        }
      : {}),
    outline: polygonPoints(b)?.map((p) => position(world(b, p), b.z)),
    parametric: parametricOf(b, scale),
  };
  const projectedSeats: VenueSeat[] = [];
  for (const s of shape.list) {
    if (!styles.has(s.band))
      throw new VenueError(
        "INVALID_ARGUMENT",
        location + " / " + s.id + " 引用了未知样式组",
      );
    const point = world(b, s);
    projectedSeats.push({
      rowIndex: s.rowIndex,
      localX: s.x * scale,
      id: s.id,
      entityId: b.id,
      floorId: a.id,
      position: position(point, s.z),
      rotation: b.rotation + s.angle,
      rowLabel: s.row,
      seatLabel: String(s.num),
      accessible: !!s.accessible,
      companion: !!s.companion,
      aisleBefore: s.aisleBefore,
      styleId: s.band,
      autoRow: s.autoRow,
      customRowLabel: !!s.rowLabel,
      columnIndex: s.columnIndex,
      hasNote: !!s.note,
      ...(s.disabled !== undefined && { disabled: s.disabled }),
      ...(s.tags !== undefined && { tags: s.tags }),
    });
  }
  inputs.set(entity, snapshot(b));
  return { entity, seats: projectedSeats };
}

// One-way projection. Plan retains the parametric authoring data and style palette.
// A document ID and revision can collide across editing sessions. Cache exact
// per-entity inputs so even unreported nested edits invalidate reuse. Weak keys
// let old inputs expire with the corresponding projected entities.
const inputs = new WeakMap<VenueEntity, unknown>();
const revisions = new WeakMap<VenueDocument, number>();
export function toVenueDocument(plan: Plan, revision = 0): VenueDocument {
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw new VenueError("INVALID_ARGUMENT", "文档修订无效");
  const styles = checkPlanInputs(plan);
  const scale = plan.metersPerUnit;
  const doc: VenueDocument = {
    ...(plan.features && {
      features: snapshot(plan.features) as Plan["features"],
    }),
    schemaVersion: 1,
    id: plan.id,
    name: plan.name,
    coordinates: {
      unit: "m",
      up: "Y",
      plane: "XZ",
      rotation: "clockwise-degrees",
    },
    presentation: {
      metersPerUnit: scale,
      palette: plan.bands.map(({ id, color }) => ({ id, color })),
    },
    floors: [],
    entities: [],
    seats: [],
  };
  for (const a of plan.areas) {
    doc.floors.push({ id: a.id, name: a.name, elevation: a.elevation });
    for (const b of a.blocks) {
      const { entity, seats } = projectBlock(a, b, scale, styles);
      doc.entities.push(entity);
      for (const seat of seats) doc.seats.push(seat);
    }
  }
  revisions.set(doc, revision);
  return doc;
}

/** Only consecutive changes from a known projection can reuse expanded geometry.
 * Legacy arrays, cloned documents and incomplete provenance are rebuilt safely. */
export function syncVenueDocumentFromPlan(
  previous: VenueDocument,
  plan: Plan,
  change:
    | Iterable<string>
    | {
        documentId: string;
        baseRevision: number;
        revision: number;
        blockIds: readonly string[];
        full?: boolean;
        source?: string;
      },
): VenueDocument {
  if (typeof change !== "object" || !change || !("documentId" in change))
    return toVenueDocument(plan);
  const { documentId, baseRevision, revision, blockIds } = change;
  const scale = plan.metersPerUnit;
  if (
    change.full ||
    change.source === "preview" ||
    change.source === "cancel" ||
    previous.id !== plan.id ||
    documentId !== plan.id ||
    revisions.get(previous) !== baseRevision ||
    revision !== baseRevision + 1 ||
    !Number.isSafeInteger(revision) ||
    plan.version !== 1 ||
    previous.presentation?.metersPerUnit !== scale ||
    previous.floors.length !== plan.areas.length ||
    plan.areas.some(
      (a, i) =>
        previous.floors[i]?.id !== a.id ||
        previous.floors[i]?.elevation !== a.elevation,
    ) ||
    !blockIds.length ||
    !plan.bands.every(
      (b, i) => b.id === previous.presentation?.palette?.[i]?.id,
    ) ||
    previous.presentation?.palette?.length !== plan.bands.length
  )
    return toVenueDocument(plan, documentId === plan.id ? revision : 0);
  const styles = checkStructure(plan);
  const error = inspectIdentity(plan, true);
  if (error) throw new VenueError("INVALID_DOCUMENT", error);
  const dirty = new Set(blockIds);
  const prevEntities = new Map(previous.entities.map((e) => [e.id, e]));
  const prevSeatsByEntity = new Map<string, VenueSeat[]>();
  for (const s of previous.seats) {
    let list = prevSeatsByEntity.get(s.entityId);
    if (!list) {
      list = [];
      prevSeatsByEntity.set(s.entityId, list);
    }
    list.push(s);
  }
  // Hints can only increase the dirty set. Check before propagating fan
  // adjacency, since an omitted sibling may invalidate the entire ring.
  for (const area of plan.areas) {
    for (const block of area.blocks) {
      if (dirty.has(block.id)) continue;
      const prior = prevEntities.get(block.id);
      if (
        !prior ||
        prior.floorId !== area.id ||
        !sameValue(inputs.get(prior), block)
      )
        dirty.add(block.id);
    }
  }
  // Fan blocks share ring adjacency (`appearance.joined`) across siblings in the same area.
  const dirtyFanAreas = new Set<string>();
  for (const a of plan.areas) {
    let prevFanCount = 0;
    const prevFanIds = new Set<string>();
    for (const e of previous.entities) {
      if (e.floorId === a.id && e.appearance?.fan) {
        prevFanCount++;
        prevFanIds.add(e.id);
      }
    }
    let nextFanCount = 0;
    let fanChanged = false;
    for (const b of a.blocks) {
      if (b.layout === "fan") {
        nextFanCount++;
        if (dirty.has(b.id) || !prevFanIds.has(b.id)) fanChanged = true;
      }
    }
    if (fanChanged || prevFanCount !== nextFanCount) dirtyFanAreas.add(a.id);
  }
  const entities: VenueEntity[] = [];
  const seats: VenueSeat[] = [];
  for (const a of plan.areas) {
    const areaFanDirty = dirtyFanAreas.has(a.id);
    for (const b of a.blocks) {
      const existing = prevEntities.get(b.id);
      if (
        !dirty.has(b.id) &&
        !(areaFanDirty && b.layout === "fan") &&
        existing &&
        existing.floorId === a.id &&
        existing.kind === b.kind
      ) {
        entities.push(existing);
        const oldSeats = prevSeatsByEntity.get(b.id);
        if (oldSeats) for (const s of oldSeats) seats.push(s);
      } else {
        const projected = projectBlock(a, b, scale, styles);
        entities.push(projected.entity);
        for (const s of projected.seats) seats.push(s);
      }
    }
  }
  const result: VenueDocument = {
    ...previous,
    name: plan.name,
    ...((plan.features || previous.features) && {
      features: snapshot(plan.features) as Plan["features"],
    }),
    presentation: {
      ...previous.presentation,
      metersPerUnit: scale,
      palette: plan.bands.map(({ id, color }) => ({ id, color })),
    },
    floors: plan.areas.map((a) => ({
      id: a.id,
      name: a.name,
      elevation: a.elevation,
    })),
    entities,
    seats,
  };
  revisions.set(result, revision);
  return result;
}

const METER_PARAMS = ["w", "h", "gap", "step", "curve"] as const;
const PLAIN_PARAMS = [
  "rise",
  "rows",
  "cols",
  "extra",
  "start",
  "first",
  "letters",
  "reverse",
  "mirrored",
  "numbering",
  "aisles",
  "rowMode",
  "tableShape",
  "fanAngle",
] as const;

// Block-level provenance. Rise is already in meters; row offsets are seat numbers.
// angles/counts/flags are copied as is. Seats stay expanded in `seats[]`.
function parametricOf(b: Block, scale: number): ParametricSpec | undefined {
  if (b.kind !== "rows" && b.kind !== "table") return undefined;
  const params: Record<string, ExtensionValue> = {};
  for (const k of METER_PARAMS) params[k] = b[k] * scale;
  for (const k of PLAIN_PARAMS) if (b[k] !== undefined) params[k] = b[k]!;
  if (b.ellipse)
    params.ellipse = {
      a: b.ellipse.a * scale,
      b: b.ellipse.b * scale,
      start: b.ellipse.start,
      end: b.ellipse.end,
    };
  if (b.rowOffsets && b.rowOffsets.length <= 64)
    params.rowOffsets = b.rowOffsets.slice();
  if (b.rowWidths && b.rowWidths.length <= 64)
    params.rowWidths = b.rowWidths.slice();
  if (b.stadiumId !== undefined) params.stadiumId = b.stadiumId;
  const generator: ParametricGenerator =
    b.kind === "table"
      ? "table"
      : b.stadiumId
        ? "stadium"
        : b.layout === "fan"
          ? "fan"
          : b.layout === "ellipse"
            ? "ellipse"
            : "rows";
  const supported =
    generator === "rows" &&
    !b.path &&
    !b.rowWidths &&
    !b.curve &&
    b.extra >= 0 &&
    (b.rowOffsets?.length ?? 0) <= 64 &&
    !Object.values(b.overrides).some(
      (o) => o.removed || o.excluded || o.fit || o.offset,
    );
  return supported
    ? { generator, version: 2, params }
    : { generator, version: 2, sourceOnly: true, params };
}

// Validate a detached JSON snapshot before replacing any host state.
// Keep unknown extension fields and legacy block-derived seat IDs intact.
export function readPlan(input: unknown): {
  plan: Plan;
  document: VenueDocument;
} {
  const plan = JSON.parse(
    typeof input === "string" ? input : (JSON.stringify(input) ?? "null"),
  ) as Plan;
  return { plan, document: toVenueDocument(plan) };
}

export function checkPlanInputs(plan: Plan) {
  const styles = checkStructure(plan);
  if (
    plan.version !== 1 ||
    !Number.isFinite(plan.metersPerUnit) ||
    plan.metersPerUnit <= 0
  )
    throw new VenueError("INVALID_ARGUMENT", "座位图版本或比例无效");
  const error = inspectIdentity(plan, true);
  if (error) throw new VenueError("INVALID_DOCUMENT", error);
  return styles;
}

/** Shared by Plan validation, command replacements and partial seat edits. */
export function validOverride(v: Override) {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    validSeatAnnotations(v) &&
    [v.note, v.rowLabel, v.band].every(
      (t) => t === undefined || typeof t === "string",
    ) &&
    [v.offset, v.fit].every(
      (p) =>
        p === undefined || (Number.isFinite(p?.x) && Number.isFinite(p?.y)),
    ) &&
    (v.fit === undefined || Number.isFinite(v.fit?.angle)) &&
    [
      v.accessible,
      v.companion,
      v.removed,
      v.excluded,
      v.fit?.aisleBefore,
    ].every((flag) => flag === undefined || typeof flag === "boolean")
  );
}

function checkStructure(plan: Plan) {
  const validId = (id: unknown) =>
    typeof id === "string" && id.trim().length > 0;
  if (
    !plan ||
    !validId(plan.id) ||
    typeof plan.name !== "string" ||
    !Array.isArray(plan.areas) ||
    !plan.areas.length ||
    !Array.isArray(plan.bands) ||
    !plan.bands.length
  )
    throw new VenueError(
      "INVALID_DOCUMENT",
      "Plan 结构无效，请检查 id、areas 和 bands",
    );
  const bands = new Set<string>();
  for (const band of plan.bands) {
    if (
      !validId(band?.id) ||
      bands.has(band.id) ||
      typeof band.color !== "string"
    )
      throw new VenueError(
        "INVALID_ARGUMENT",
        "样式组 ID 或颜色无效 · " + (band?.id ?? bands.size + 1),
      );
    bands.add(band.id);
  }
  for (const [index, area] of plan.areas.entries()) {
    if (
      !validId(area?.id) ||
      typeof area.name !== "string" ||
      !Array.isArray(area.blocks)
    )
      throw new VenueError(
        "INVALID_DOCUMENT",
        "区域或对象列表无效 · " + (index + 1),
      );
    if (!Number.isFinite(area.elevation))
      throw new VenueError(
        "INVALID_ARGUMENT",
        area.name + " / " + area.id + " elevation 无效",
      );
    for (const [i, b] of area.blocks.entries()) {
      if (
        !validId(b?.id) ||
        typeof b.name !== "string" ||
        !["rows", "table", "standing", "stage", "text", "boundary"].includes(
          b.kind,
        )
      )
        throw new VenueError(
          "INVALID_DOCUMENT",
          area.name + " 第 " + (i + 1) + " 个对象无效",
        );
      const where = area.name + " / " + b.name + " / " + b.id;
      for (const field of [
        "x",
        "y",
        "z",
        "rotation",
        "height",
        "w",
        "h",
      ] as const)
        if (!Number.isFinite(b[field]))
          throw new VenueError(
            "INVALID_ARGUMENT",
            where + " " + field + " 无效",
          );
      if (b.kind === "standing" && !bands.has(b.band))
        throw new VenueError("INVALID_ARGUMENT", where + " 站区样式无效");
      if (b.kind === "rows" || b.kind === "table") {
        if (
          typeof b.aisles !== "string" ||
          !Number.isSafeInteger(b.start) ||
          !Number.isSafeInteger(b.first) ||
          !Number.isFinite(b.rise) ||
          b.aisles.length > 4096 ||
          !b.overrides ||
          typeof b.overrides !== "object" ||
          Array.isArray(b.overrides) ||
          Object.values(b.overrides).some(
            (v) =>
              !validOverride(v) || (v.band !== undefined && !bands.has(v.band)),
          ) ||
          (b.rowBands !== undefined &&
            (!b.rowBands ||
              typeof b.rowBands !== "object" ||
              Array.isArray(b.rowBands) ||
              Object.values(b.rowBands).some(
                (id) => id !== "" && !bands.has(id),
              ))) ||
          !bands.has(b.band)
        )
          throw new VenueError(
            "INVALID_ARGUMENT",
            where + " 编号、样式组或排位无效",
          );
      }
      if (b.kind === "rows") {
        for (const field of ["gap", "step"] as const)
          if (!Number.isFinite(b[field]) || b[field] <= 0)
            throw new VenueError(
              "INVALID_ARGUMENT",
              where + " " + field + " 必须大于零",
            );
        for (const field of ["extra", "curve", "rise"] as const)
          if (!Number.isFinite(b[field]))
            throw new VenueError(
              "INVALID_ARGUMENT",
              where + " " + field + " 无效",
            );
      }
      if (
        b.holes !== undefined &&
        (!Array.isArray(b.holes) ||
          (b.holes.length &&
            (!Array.isArray(b.polygon) ||
              b.polygon.length < 3 ||
              !["stage", "boundary", "standing"].includes(b.kind) ||
              b.holes.some(
                (ring) =>
                  !Array.isArray(ring) ||
                  ring.length < 3 ||
                  ring.some(
                    (p) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y),
                  ),
              ))))
      )
        throw new VenueError("INVALID_ARGUMENT", where + " holes 无效");
      for (const field of ["polygon", "path"] as const) {
        const points = b[field];
        if (
          points !== undefined &&
          (!Array.isArray(points) ||
            points.some(
              (p) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y),
            ))
        )
          throw new VenueError(
            "INVALID_ARGUMENT",
            where + " " + field + " 坐标无效",
          );
      }
      if (
        (b.kind === "rows" && (!Number.isSafeInteger(b.rows) || b.rows < 1)) ||
        (["rows", "table"].includes(b.kind) &&
          (!Number.isSafeInteger(b.cols) || b.cols < 1)) ||
        (b.kind === "standing" &&
          (!Number.isSafeInteger(b.capacity) || b.capacity < 1))
      )
        throw new VenueError(
          "INVALID_ARGUMENT",
          area.name + " / " + b.id + " 行列或容量无效",
        );
    }
  }
  return bands;
}
