import { invalidFeature } from "./features";
// A readonly guard keeps readonly arrays typed instead of narrowing to any[].
const isArray: (value: unknown) => value is readonly unknown[] = Array.isArray;
const validId = (id: unknown) => typeof id === "string" && !!id.trim();
import { validSeatAnnotations } from "./seat-annotations";
import type {
  ReadView,
  VenueDocumentView,
  VenueEntity,
  Position3,
  VenueDocument,
  VenueSeat,
} from "./scene";
import {
  isKnownEntityKind,
  isCustomEntityKind,
  isObjectLikeKind,
} from "./kinds";
export { isKnownEntityKind, isCustomEntityKind, isObjectLikeKind };
import {
  VenueError,
  isVenueError,
  DEFAULT_VENUE_ERROR_MESSAGES,
  createVenueErrorFormatter,
  formatVenueError,
  type VenueErrorCode,
  type VenueErrorMessages,
} from "./errors";
export {
  VenueError,
  isVenueError,
  DEFAULT_VENUE_ERROR_MESSAGES,
  createVenueErrorFormatter,
  formatVenueError,
  type VenueErrorCode,
  type VenueErrorMessages,
};

const MAX_EXTENSION_DEPTH = 4;
const MAX_EXTENSION_KEYS = 64;
const FORBIDDEN_EXTENSION_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

/**
 * Validate a structured extension metadata value recursively with bounded depth/size
 * and prototype-pollution guards.
 */
export function isValidExtensionValue(value: unknown, depth = 0): boolean {
  if (typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (!value || typeof value !== "object" || depth >= MAX_EXTENSION_DEPTH)
    return false;
  if (Array.isArray(value)) {
    if (value.length > MAX_EXTENSION_KEYS) return false;
    return value.every((item) => isValidExtensionValue(item, depth + 1));
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype) return false;
  const keys = Object.keys(value);
  if (keys.length > MAX_EXTENSION_KEYS) return false;
  for (const key of keys) {
    if (FORBIDDEN_EXTENSION_KEYS.has(key)) return false;
    if (
      !isValidExtensionValue((value as Record<string, unknown>)[key], depth + 1)
    )
      return false;
  }
  return true;
}

/** Validate the root `extension.fields` record of a `VenueEntity`. */
export function isValidExtensionFields(fields: unknown): boolean {
  if (!fields || typeof fields !== "object" || Array.isArray(fields))
    return false;
  if (Object.getPrototypeOf(fields) !== Object.prototype) return false;
  const keys = Object.keys(fields);
  if (keys.length > MAX_EXTENSION_KEYS) return false;
  for (const key of keys) {
    if (FORBIDDEN_EXTENSION_KEYS.has(key)) return false;
    if (!isValidExtensionValue((fields as Record<string, unknown>)[key], 1))
      return false;
  }
  return true;
}

const PARAMETRIC_GENERATORS = ["rows", "table", "fan", "ellipse", "stadium"];

/** Validate a custom `x-*` parametric generator identifier (symmetric with `isCustomEntityKind`). */
export function isCustomParametricGenerator(
  generator: unknown,
): generator is `x-${string}` {
  return (
    typeof generator === "string" && /^x-[a-z0-9][a-z0-9-]*$/.test(generator)
  );
}

/** Validate an optional `VenueEntity.parametric` payload. */
export function isValidParametricSpec(spec: unknown): boolean {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return false;
  const s = spec as Record<string, unknown>;
  return (
    Object.getPrototypeOf(s) === Object.prototype &&
    typeof s.generator === "string" &&
    (PARAMETRIC_GENERATORS.includes(s.generator) ||
      isCustomParametricGenerator(s.generator)) &&
    (s.sourceOnly === undefined || typeof s.sourceOnly === "boolean") &&
    Number.isSafeInteger(s.version) &&
    (s.version as number) >= 1 &&
    isValidExtensionFields(s.params)
  );
}

/**
 * 校验任意宿主直接构造的 VenueDocument（含可选 room/features）。
 * 保持在 viewer 模块内，不依赖 Plan 投影或 venue-layout。
 * 返回首个错误原因；合法时返回 undefined。
 */
export interface SceneIssue {
  code: string;
  path: string;
  severity: "error";
  entityId?: string;
  message: string;
}
function issue(
  code: string,
  path: string,
  message: string,
  entityId?: string,
): SceneIssue {
  return { code, path, severity: "error", message, entityId };
}
/**
 * Validate a venue document structurally without throwing.
 * Returns the first error message string, or `undefined` when the document is valid.
 */
export function validateVenueDocument(document: VenueDocumentView) {
  return inspectDocument(document)?.message;
}
export function parseVenueDocument(value: unknown) {
  const document = value as VenueDocument;
  const error = inspectDocument(document);
  return error
    ? { ok: false as const, issues: [error] }
    : { ok: true as const, document };
}
function snapshotSeat(s: VenueSeat, groundPlane: boolean) {
  if (
    Object.isFrozen(s) &&
    Object.isFrozen(s.position) &&
    Object.isFrozen(s.tags)
  )
    return s;
  // Copy only present annotations. Avoid spreading a conditional object for every seat.
  const copy = { ...s };
  const p = s.position;
  copy.position = Object.freeze(
    groundPlane
      ? { x: p.x, z: p.z, y: p.y, ...(p as Partial<Position3>) }
      : { ...p },
  );
  if (s.tags !== undefined) copy.tags = Object.freeze(s.tags.slice());
  return Object.freeze(copy);
}

// Viewer construction uses the same map for uniqueness checks and immutable queries.
interface SeatIndex {
  index: Map<string, number>;
  seats: VenueSeat[];
}
function inspectDocument(
  document: VenueDocumentView,
  output?: SeatIndex,
  groundPlane = false,
  strictFeatures = false,
): SceneIssue | undefined {
  if (
    !document ||
    (document.schemaVersion !== 1 && document.schemaVersion !== 2) ||
    document.coordinates?.unit !== "m" ||
    document.coordinates.plane !== "XZ" ||
    document.coordinates.up !== "Y" ||
    document.coordinates.rotation !== "clockwise-degrees"
  )
    return issue("coordinates", "coordinates", "场景版本或坐标系不支持");

  if (!validId(document.id) || typeof document.name !== "string")
    return issue("identity", "id", "场景身份无效");
  const display = document.presentation;
  if (
    display !== undefined &&
    (!display ||
      !Number.isFinite(display.metersPerUnit) ||
      display.metersPerUnit <= 0 ||
      !isArray(display.palette) ||
      display.palette.some(
        (c) => !validId(c?.id) || typeof c.color !== "string",
      ))
  )
    return issue("display", "presentation", "展示比例或调色板无效");
  const floorIds = new Set<string>();
  if (!isArray(document.floors) || !document.floors.length)
    return issue("floor", "floors", "楼层无效");
  for (const f of document.floors) {
    if (
      !validId(f?.id) ||
      typeof f.name !== "string" ||
      !Number.isFinite(f.elevation) ||
      floorIds.has(f.id)
    )
      return issue(
        "floor",
        "floors[" + document.floors.indexOf(f) + "]",
        "楼层无效",
        typeof f?.id === "string" ? f.id : undefined,
      );
    floorIds.add(f.id);
  }

  const validPoint = (p: Position3 | undefined) =>
    !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

  if (document.room !== undefined) {
    const r = document.room;
    if (
      !r ||
      !Number.isFinite(r.width) ||
      r.width <= 0 ||
      !Number.isFinite(r.depth) ||
      r.depth <= 0 ||
      (r.height !== undefined && (!Number.isFinite(r.height) || r.height < 0))
    )
      return issue("room", "room", "场地边界无效");
  }

  if (document.features !== undefined) {
    const index = invalidFeature(document.features, floorIds, strictFeatures);
    if (index !== undefined)
      return issue(
        "feature",
        index < 0 ? "features" : "features[" + index + "]",
        "空间要素无效",
        typeof document.features?.[index]?.id === "string"
          ? document.features[index].id
          : undefined,
      );
  }
  const layerFloors = new Map<string, string | undefined>();
  if (document.layers !== undefined) {
    if (!isArray(document.layers))
      return issue("layer", "layers", "图层定义无效");
    for (let i = 0; i < document.layers.length; i++) {
      const l = document.layers[i];
      if (
        !validId(l?.id) ||
        layerFloors.has(l.id) ||
        typeof l.name !== "string" ||
        (l.floorId !== undefined && !floorIds.has(l.floorId)) ||
        (l.visible !== undefined && typeof l.visible !== "boolean") ||
        (l.locked !== undefined && typeof l.locked !== "boolean") ||
        (l.zIndex !== undefined && !Number.isFinite(l.zIndex))
      )
        return issue(
          "layer",
          "layers[" + i + "]",
          "图层定义无效",
          typeof l?.id === "string" ? l.id : undefined,
        );
      layerFloors.set(l.id, l.floorId);
    }
  }

  if (document.underlays !== undefined) {
    if (!isArray(document.underlays))
      return issue("underlay", "underlays", "底图配置无效");
    for (let i = 0; i < document.underlays.length; i++) {
      const u = document.underlays[i];
      if (
        !u ||
        !floorIds.has(u.floorId) ||
        typeof u.url !== "string" ||
        !u.url.trim() ||
        !Number.isFinite(u.width) ||
        u.width <= 0 ||
        !Number.isFinite(u.depth) ||
        u.depth <= 0 ||
        (u.position !== undefined && !validPoint(u.position)) ||
        (u.rotation !== undefined && !Number.isFinite(u.rotation)) ||
        (u.opacity !== undefined &&
          (!Number.isFinite(u.opacity) || u.opacity < 0 || u.opacity > 1))
      )
        return issue("underlay", "underlays[" + i + "]", "底图配置无效");
    }
  }

  const entities = new Map<string, string>();
  if (!isArray(document.entities))
    return issue("entity", "entities", "空间对象引用无效");
  for (const e of document.entities) {
    const partIds = new Set<string>();
    function acceptPartId(id: string) {
      if (!validId(id) || partIds.has(id)) return false;
      partIds.add(id);
      return true;
    }
    if (
      !validId(e?.id) ||
      (e.spatial !== undefined &&
        (!e.spatial ||
          Object.getPrototypeOf(e.spatial) !== Object.prototype ||
          Object.entries(e.spatial).some(
            ([k, v]) =>
              ![
                "occupiesSpace",
                "reserveFootprint",
                "protected",
                "stackable",
                "pickable",
                "blocksSight",
              ].includes(k) || typeof v !== "boolean",
          ))) ||
      (e.appearance?.symbol !== undefined &&
        !["box", "panel", "zone", "platform"].includes(e.appearance.symbol)) ||
      (e.kind === "object" && (!e.width || !e.depth)) ||
      !isKnownEntityKind(e.kind) ||
      (isCustomEntityKind(e.kind) && (!e.extension || !e.width || !e.depth)) ||
      typeof e.name !== "string" ||
      entities.has(e.id) ||
      !floorIds.has(e.floorId) ||
      (e.layerId !== undefined &&
        (!layerFloors.has(e.layerId) ||
          (layerFloors.get(e.layerId) !== undefined &&
            layerFloors.get(e.layerId) !== e.floorId))) ||
      !validPoint(e.position) ||
      ![e.width, e.depth, e.height, e.rotation].every(Number.isFinite) ||
      e.width < 0 ||
      e.depth < 0 ||
      e.height < 0 ||
      (e.extension !== undefined &&
        (!e.extension ||
          typeof e.extension.type !== "string" ||
          !e.extension.type.trim() ||
          !Number.isSafeInteger(e.extension.version) ||
          e.extension.version < 1 ||
          !isValidExtensionFields(e.extension.fields))) ||
      (e.parametric !== undefined && !isValidParametricSpec(e.parametric)) ||
      (e.kind === "standing" &&
        (!Number.isSafeInteger(e.capacity) || e.capacity! < 1)) ||
      (e.outline !== undefined &&
        (!isArray(e.outline) ||
          e.outline.length < 3 ||
          !e.width ||
          !e.depth)) ||
      (e.holes !== undefined &&
        (!isArray(e.holes) ||
          !isArray(e.outline) ||
          e.outline.length < 3 ||
          e.holes.some(
            (ring) =>
              !isArray(ring) ||
              ring.length < 3 ||
              ring.some((p) => !validPoint(p)),
          ))) ||
      (e.appearance?.parts !== undefined && !isArray(e.appearance.parts)) ||
      e.appearance?.parts?.some(
        (r) =>
          !r ||
          (r.id !== undefined && !acceptPartId(r.id)) ||
          (r.height !== undefined &&
            (!Number.isFinite(r.height) || r.height <= 0)) ||
          ![r.x, r.z, r.width, r.depth].every(Number.isFinite) ||
          r.width <= 0 ||
          r.depth <= 0,
      ) ||
      e.outline?.some((p) => !validPoint(p))
    )
      return issue(
        "entity",
        "entities[" + document.entities.indexOf(e) + "]",
        "空间对象引用无效",
        typeof e?.id === "string" ? e.id : undefined,
      );
    entities.set(e.id, e.floorId);
  }

  const anchors = new Map<string, Set<string>>();
  const seats = output?.index ?? new Set<string>();
  if (!isArray(document.seats))
    return issue("seat", "seats", "座位身份、坐标或所属对象无效");
  for (let index = 0; index < document.seats.length; index++) {
    const s = document.seats[index];
    if (
      !validId(s?.id) ||
      typeof s.rowLabel !== "string" ||
      typeof s.seatLabel !== "string" ||
      typeof s.accessible !== "boolean" ||
      typeof s.companion !== "boolean" ||
      typeof s.aisleBefore !== "boolean" ||
      entities.has(s.id) ||
      seats.has(s.id) ||
      s.floorId === undefined ||
      entities.get(s.entityId) !== s.floorId ||
      !validPoint(s.position) ||
      !Number.isFinite(s.rotation)
    )
      return issue(
        "seat",
        "seats[" + index + "]",
        "座位身份、坐标或所属对象无效",
        typeof s?.id === "string" ? s.id : undefined,
      );
    if (!validSeatAnnotations(s))
      return issue(
        "seat",
        "seats[" + index + "]",
        "座位禁用状态或标签无效",
        s.id,
      );
    if (s.anchorId !== undefined) {
      const keys = anchors.get(s.entityId) ?? new Set<string>();
      if (!validId(s.anchorId) || keys.has(s.anchorId))
        return issue(
          "seat",
          "seats[" + index + "].anchorId",
          "座位锚点无效或重复",
          s.id,
        );
      keys.add(s.anchorId);
      anchors.set(s.entityId, keys);
    }
    if (seats instanceof Set) seats.add(s.id);
    else {
      seats.set(s.id, index);
      output!.seats[index] = snapshotSeat(s, groundPlane);
    }
  }
  if (document.groups !== undefined) {
    const invalid = () =>
      issue("group", "groups", "组合身份、楼层或嵌套关系无效");
    if (!isArray(document.groups)) return invalid();
    const parent = new Map<string, string>(),
      remaining = new Map<string, number>();
    for (const g of document.groups) {
      if (
        !validId(g?.id) ||
        typeof g.name !== "string" ||
        entities.has(g.id) ||
        seats.has(g.id) ||
        remaining.has(g.id) ||
        !isArray(g.members) ||
        !g.members.length
      )
        return invalid();
      remaining.set(g.id, g.members.length);
      for (const id of g.members) {
        if (!validId(id) || parent.has(id)) return invalid();
        parent.set(id, g.id);
      }
    }
    // Resolve bottom-up. Cycles and unknown leaves never reach zero.
    const ready = [...entities.keys()];
    for (const id of ready) {
      const up = parent.get(id);
      if (!up) continue;
      const floor = entities.get(id)!;
      if (entities.has(up) && entities.get(up) !== floor) return invalid();
      entities.set(up, floor);
      const n = remaining.get(up)! - 1;
      if (n) remaining.set(up, n);
      else {
        remaining.delete(up);
        ready.push(up);
      }
    }
    if (remaining.size) return invalid();
  }
}

// Keep only an isolated query index. External selections may span multiple floors.
export function createViewer(document: VenueDocumentView) {
  return createIndexedViewer(document);
}

// The renderer can share this insertion-ordered snapshot without building a second map.
export function createIndexedViewer(
  document: VenueDocumentView,
  railIndex?: SeatIndex,
) {
  const output = railIndex ?? {
    index: new Map<string, number>(),
    seats: [] as VenueSeat[],
  };
  const { index, seats } = output;
  function lookup(id: string) {
    const i = index.get(id);
    return i === undefined ? undefined : seats[i];
  }
  const error = inspectDocument(document, output, !!railIndex, true);
  if (error) throw new VenueError("INVALID_DOCUMENT", error.message);
  const floors = document.floors.map((f) => f.id);
  let floorId = floors[0];
  let selection = new Set<string>();
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const fn of [...listeners]) if (listeners.has(fn)) fn();
  };
  function switchFloor(id: string) {
    if (!floors.includes(id))
      throw new VenueError("UNKNOWN_FLOOR", "楼层不存在", { floorId: id });
    floorId = id;
    emit();
  }
  return {
    get floorId() {
      return floorId;
    },
    get selection() {
      return [...selection];
    },
    getSeat(id: string): ReadView<VenueSeat> | undefined {
      return lookup(id);
    },
    select(ids: readonly string[]) {
      const missingSeatId = ids.find((id) => !index.has(id));
      if (missingSeatId !== undefined)
        throw new VenueError("UNKNOWN_SEAT", "座位不存在", {
          seatId: missingSeatId,
        });
      selection = new Set(ids);
      emit();
    },
    switchFloor,
    focusSeat(id: string) {
      const seat = lookup(id);
      if (!seat)
        throw new VenueError("UNKNOWN_SEAT", "座位不存在", { seatId: id });
      switchFloor(seat.floorId);
      return { ...seat.position };
    },
    onChange(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    destroy() {
      listeners.clear();
      index.clear();
      seats.length = 0;
      selection.clear();
    },
  };
}

export const CURRENT_SCHEMA_VERSION = 2 as const;

/**
 * Upgrade a validated v1/v2 VenueDocument to the current schemaVersion (2).
 * Returns a fresh cloned document without mutating the input.
 */
export function migrateVenueDocument(document: VenueDocument): VenueDocument {
  const error = inspectDocument(document, undefined, false, true)?.message;
  if (error) throw new VenueError("INVALID_DOCUMENT", error);
  const next = structuredClone(document);
  next.schemaVersion = CURRENT_SCHEMA_VERSION;
  return next;
}

/** Visual projections share layer visibility. Logical queries keep the complete document. */
export function visibleEntities(doc: VenueDocument): VenueEntity[];
export function visibleEntities(
  doc: VenueDocumentView,
): ReadView<VenueEntity>[];
export function visibleEntities(doc: VenueDocumentView) {
  const layers = new Map(doc.layers?.map((l) => [l.id, l]));
  return doc.entities.filter(
    (e) => !e.layerId || layers.get(e.layerId)?.visible !== false,
  );
}

export interface SeatQueryFilter {
  floorId?: string;
  entityId?: string;
  entityIds?: readonly string[];
  layerId?: string;
  styleId?: string;
  rowLabel?: string;
  accessible?: boolean;
  companion?: boolean;
  /** Skip seats belonging to entities on hidden layers when true. Defaults to false. */
  visibleOnly?: boolean;
  predicate?: (seat: ReadView<VenueSeat>) => boolean;
}

function collectSeats<T>(
  document: VenueDocumentView,
  filter: SeatQueryFilter,
  project: (seat: ReadView<VenueSeat>) => T,
): T[] {
  const entityIdSet = filter.entityIds ? new Set(filter.entityIds) : undefined;
  let entityLayers: Map<string, string | undefined> | undefined;
  let hiddenLayers: Set<string> | undefined;
  if (filter.layerId !== undefined || filter.visibleOnly) {
    entityLayers = new Map(
      document.entities.map((entity) => [entity.id, entity.layerId]),
    );
  }
  if (filter.visibleOnly) {
    hiddenLayers = new Set(
      (document.layers ?? [])
        .filter((layer) => layer.visible === false)
        .map((layer) => layer.id),
    );
  }
  const out: T[] = [];
  for (const seat of document.seats) {
    if (filter.floorId !== undefined && seat.floorId !== filter.floorId)
      continue;
    if (filter.entityId !== undefined && seat.entityId !== filter.entityId)
      continue;
    if (entityIdSet && !entityIdSet.has(seat.entityId)) continue;
    if (filter.styleId !== undefined && seat.styleId !== filter.styleId)
      continue;
    if (filter.rowLabel !== undefined && seat.rowLabel !== filter.rowLabel)
      continue;
    if (
      filter.accessible !== undefined &&
      seat.accessible !== filter.accessible
    )
      continue;
    if (filter.companion !== undefined && seat.companion !== filter.companion)
      continue;
    if (filter.layerId !== undefined) {
      if (entityLayers!.get(seat.entityId) !== filter.layerId) continue;
    }
    if (filter.visibleOnly) {
      const layerId = entityLayers!.get(seat.entityId);
      if (layerId !== undefined && hiddenLayers!.has(layerId)) continue;
    }
    if (filter.predicate && !filter.predicate(seat)) continue;
    out.push(project(seat));
  }
  return out;
}

/** New array, borrowed seats. Use a frozen document view for read-only results. */
export function querySeats(
  document: Readonly<VenueDocument>,
  filter?: SeatQueryFilter,
): VenueSeat[];
export function querySeats(
  document: VenueDocumentView,
  filter?: SeatQueryFilter,
): ReadView<VenueSeat>[];
export function querySeats(
  document: VenueDocumentView,
  filter?: SeatQueryFilter,
): ReadView<VenueSeat>[] {
  return filter
    ? collectSeats(document, filter, (seat) => seat)
    : document.seats.slice();
}

/** Return matching seat IDs for a VenueDocument query filter. */
export function querySeatIds(
  document: VenueDocumentView,
  filter?: SeatQueryFilter,
): string[] {
  const id = (seat: ReadView<VenueSeat>) => seat.id;
  return filter ? collectSeats(document, filter, id) : document.seats.map(id);
}
