import type { Position3, VenueDocument, VenueEntity, VenueSeat } from "./scene";
import { validateVenueDocument, VenueError } from "./viewer";

export interface DiffVenueOptions {
  /** Position change tolerance in meters. Defaults to `1e-4`. */
  positionEpsilon?: number;
  /** Rotation change tolerance in degrees. Defaults to `1e-3`. */
  rotationEpsilon?: number;
  /** Host-supplied protected seat IDs (e.g. sold, reserved, assigned). */
  protectedSeatIds?: Iterable<string>;
  /** Host-supplied protected entity IDs (e.g. standing zones with allocations). */
  protectedEntityIds?: Iterable<string>;
  /**
   * Optional allowlist of conflict kinds to include in `conflicts`.
   * When omitted, all conflict kinds are reported.
   */
  conflictKinds?: readonly VenueDiffConflict["kind"][];
  /**
   * When `true`, excludes `"moved"` conflicts for both seats and entities
   * (factual movement is still recorded in `seats.moved` / `entities.updated`).
   */
  ignoreMoved?: boolean;
  /**
   * Optional per-entity minimum capacity constraint (e.g. sold/allocated count).
   * When provided for an entity ID, a `"capacityChanged"` conflict is emitted
   * only if the updated capacity is missing or strictly below the minimum.
   */
  minEntityCapacity?:
    ReadonlyMap<string, number> | Readonly<Record<string, number>>;
}

export type SeatChangeField =
  | "position"
  | "rotation"
  | "rowLabel"
  | "seatLabel"
  | "accessible"
  | "companion"
  | "aisleBefore"
  | "styleId"
  | "entityId"
  | "floorId"
  | "hasNote";

export interface SeatDiffEntry {
  seatId: string;
  entityId: string;
  floorId: string;
  fields: readonly SeatChangeField[];
}

export interface EntityDiffEntry {
  entityId: string;
  floorId: string;
  fields: readonly string[];
}

export type FloorChangeField = "name" | "elevation";

export interface FloorDiffEntry {
  floorId: string;
  fields: readonly FloorChangeField[];
}

export interface VenueDiffConflict {
  target: "seat" | "entity";
  id: string;
  kind:
    "removed" | "moved" | "relabelled" | "attributeChanged" | "capacityChanged";
  fields?: readonly string[];
}

export interface VenueDocumentDiff {
  seats: {
    added: string[];
    removed: string[];
    moved: string[];
    relabelled: string[];
    attributeChanged: SeatDiffEntry[];
    retained: number;
  };
  entities: {
    added: string[];
    removed: string[];
    updated: EntityDiffEntry[];
    retained: number;
  };
  floors: {
    added: string[];
    removed: string[];
    updated: FloorDiffEntry[];
    retained: number;
  };
  conflicts: VenueDiffConflict[];
  hasChanges: boolean;
}

const DEFAULT_POSITION_EPSILON = 1e-4;
const DEFAULT_ROTATION_EPSILON = 1e-3;

function posChanged(a: Position3, b: Position3, eps: number): boolean {
  return (
    Math.abs(a.x - b.x) > eps ||
    Math.abs(a.y - b.y) > eps ||
    Math.abs(a.z - b.z) > eps
  );
}

function numChanged(a: number, b: number, eps: number): boolean {
  return Math.abs(a - b) > eps;
}

function optionalNumChanged(
  a: number | undefined,
  b: number | undefined,
  eps: number,
): boolean {
  if (a === undefined && b === undefined) return false;
  if (a === undefined || b === undefined) return true;
  return Math.abs(a - b) > eps;
}

function pointsChanged(
  a: readonly Position3[] | undefined,
  b: readonly Position3[] | undefined,
  eps: number,
): boolean {
  if (a === b) return false;
  if (!a || !b || a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    if (posChanged(a[i], b[i], eps)) return true;
  }
  return false;
}

function ringsChanged(
  a: readonly (readonly Position3[])[] | undefined,
  b: readonly (readonly Position3[])[] | undefined,
  eps: number,
): boolean {
  if (a === b) return false;
  if (!a || !b || a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    if (pointsChanged(a[i], b[i], eps)) return true;
  }
  return false;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    for (let i = 0; i < a.length; i++) {
      if (!sameValue(a[i], b[i])) return false;
    }
    return true;
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keysA = Object.keys(ra);
  const keysB = Object.keys(rb);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(rb, key)) return false;
    if (!sameValue(ra[key], rb[key])) return false;
  }
  return true;
}

function diffEntityFields(
  before: VenueEntity,
  after: VenueEntity,
  posEps: number,
  rotEps: number,
): string[] {
  const fields: string[] = [];
  if (before.floorId !== after.floorId) fields.push("floorId");
  if (before.kind !== after.kind) fields.push("kind");
  if (before.name !== after.name) fields.push("name");
  if (before.section !== after.section) fields.push("section");
  if (before.regionId !== after.regionId) fields.push("regionId");
  if (before.layerId !== after.layerId) fields.push("layerId");
  if (posChanged(before.position, after.position, posEps))
    fields.push("position");
  if (numChanged(before.rotation, after.rotation, rotEps))
    fields.push("rotation");
  if (numChanged(before.width, after.width, posEps)) fields.push("width");
  if (numChanged(before.depth, after.depth, posEps)) fields.push("depth");
  if (numChanged(before.height, after.height, posEps)) fields.push("height");
  if (before.styleId !== after.styleId) fields.push("styleId");
  if (before.capacity !== after.capacity) fields.push("capacity");
  if (optionalNumChanged(before.rowSpacing, after.rowSpacing, posEps))
    fields.push("rowSpacing");
  if (pointsChanged(before.outline, after.outline, posEps))
    fields.push("outline");
  if (ringsChanged(before.holes, after.holes, posEps)) fields.push("holes");
  if (!sameValue(before.spatial, after.spatial)) fields.push("spatial");
  if (!sameValue(before.appearance, after.appearance))
    fields.push("appearance");
  if (!sameValue(before.extension, after.extension)) fields.push("extension");
  if (!sameValue(before.parametric, after.parametric))
    fields.push("parametric");
  return fields;
}

const VALID_CONFLICT_KINDS: ReadonlySet<VenueDiffConflict["kind"]> = new Set([
  "removed",
  "moved",
  "relabelled",
  "attributeChanged",
  "capacityChanged",
]);

function normalizeMinCapacity(
  input: DiffVenueOptions["minEntityCapacity"],
): Map<string, number> {
  const result = new Map<string, number>();
  if (!input) return result;
  const entries: Iterable<[string, number]> =
    input instanceof Map
      ? input.entries()
      : Object.entries(input as Readonly<Record<string, number>>);
  for (const [id, min] of entries) {
    if (typeof min !== "number" || !Number.isFinite(min) || min < 0) {
      throw new VenueError("INVALID_ARGUMENT", "Invalid minEntityCapacity", {
        entityId: id,
        minCapacity: min,
      });
    }
    result.set(id, min);
  }
  return result;
}

/**
 * Pure, headless geometry & structural diff between two validated `VenueDocument`
 * instances, classifying seat/entity changes and reporting conflicts on
 * host-protected seat/entity IDs.
 */
export function diffVenueDocuments(
  before: VenueDocument,
  after: VenueDocument,
  options?: DiffVenueOptions,
): VenueDocumentDiff {
  const beforeIssue = validateVenueDocument(before);
  if (beforeIssue)
    throw new VenueError("INVALID_DOCUMENT", beforeIssue, { side: "before" });
  const afterIssue = validateVenueDocument(after);
  if (afterIssue)
    throw new VenueError("INVALID_DOCUMENT", afterIssue, { side: "after" });

  const posEps = options?.positionEpsilon ?? DEFAULT_POSITION_EPSILON;
  if (typeof posEps !== "number" || !Number.isFinite(posEps) || posEps < 0) {
    throw new VenueError("INVALID_ARGUMENT", "positionEpsilon 无效", {
      positionEpsilon: posEps,
    });
  }
  const rotEps = options?.rotationEpsilon ?? DEFAULT_ROTATION_EPSILON;
  if (typeof rotEps !== "number" || !Number.isFinite(rotEps) || rotEps < 0) {
    throw new VenueError("INVALID_ARGUMENT", "rotationEpsilon 无效", {
      rotationEpsilon: rotEps,
    });
  }

  const allowedConflictKinds = new Set<VenueDiffConflict["kind"]>(
    options?.conflictKinds ?? VALID_CONFLICT_KINDS,
  );
  if (options?.conflictKinds) {
    for (const kind of options.conflictKinds) {
      if (!VALID_CONFLICT_KINDS.has(kind)) {
        throw new VenueError("INVALID_ARGUMENT", "Invalid conflict kind", {
          kind,
        });
      }
    }
  }
  if (options?.ignoreMoved) {
    allowedConflictKinds.delete("moved");
  }
  const minCapacityMap = normalizeMinCapacity(options?.minEntityCapacity);

  const protectedSeats = new Set(options?.protectedSeatIds ?? []);
  const protectedEntities = new Set(options?.protectedEntityIds ?? []);

  const beforeSeats = new Map<string, VenueSeat>(
    before.seats.map((seat) => [seat.id, seat]),
  );
  const afterSeats = new Map<string, VenueSeat>(
    after.seats.map((seat) => [seat.id, seat]),
  );

  const seatAdded: string[] = [];
  const seatRemoved: string[] = [];
  const seatMoved: string[] = [];
  const seatRelabelled: string[] = [];
  const seatAttributeChanged: SeatDiffEntry[] = [];
  let seatRetained = 0;
  const conflicts: VenueDiffConflict[] = [];
  const pushConflict = (conflict: VenueDiffConflict) => {
    if (allowedConflictKinds.has(conflict.kind)) {
      conflicts.push(conflict);
    }
  };

  for (const prev of before.seats) {
    if (!afterSeats.has(prev.id)) {
      seatRemoved.push(prev.id);
      if (protectedSeats.has(prev.id)) {
        pushConflict({ target: "seat", id: prev.id, kind: "removed" });
      }
    }
  }

  for (const next of after.seats) {
    const prev = beforeSeats.get(next.id);
    if (!prev) {
      seatAdded.push(next.id);
      continue;
    }
    seatRetained++;
    const moveFields: SeatChangeField[] = [];
    if (posChanged(prev.position, next.position, posEps))
      moveFields.push("position");
    if (numChanged(prev.rotation, next.rotation, rotEps))
      moveFields.push("rotation");

    const labelFields: SeatChangeField[] = [];
    if (prev.rowLabel !== next.rowLabel) labelFields.push("rowLabel");
    if (prev.seatLabel !== next.seatLabel) labelFields.push("seatLabel");

    const attrFields: SeatChangeField[] = [];
    if (prev.accessible !== next.accessible) attrFields.push("accessible");
    if (prev.companion !== next.companion) attrFields.push("companion");
    if (prev.aisleBefore !== next.aisleBefore) attrFields.push("aisleBefore");
    if (prev.styleId !== next.styleId) attrFields.push("styleId");
    if (prev.entityId !== next.entityId) attrFields.push("entityId");
    if (prev.floorId !== next.floorId) attrFields.push("floorId");
    if (Boolean(prev.hasNote) !== Boolean(next.hasNote))
      attrFields.push("hasNote");

    const isProtected = protectedSeats.has(next.id);
    if (moveFields.length > 0) {
      seatMoved.push(next.id);
      if (isProtected) {
        pushConflict({
          target: "seat",
          id: next.id,
          kind: "moved",
          fields: moveFields,
        });
      }
    }
    if (labelFields.length > 0) {
      seatRelabelled.push(next.id);
      if (isProtected) {
        pushConflict({
          target: "seat",
          id: next.id,
          kind: "relabelled",
          fields: labelFields,
        });
      }
    }
    if (attrFields.length > 0) {
      seatAttributeChanged.push({
        seatId: next.id,
        entityId: next.entityId,
        floorId: next.floorId,
        fields: attrFields,
      });
      if (isProtected) {
        pushConflict({
          target: "seat",
          id: next.id,
          kind: "attributeChanged",
          fields: attrFields,
        });
      }
    }
  }

  const beforeEntities = new Map<string, VenueEntity>(
    before.entities.map((entity) => [entity.id, entity]),
  );
  const afterEntities = new Map<string, VenueEntity>(
    after.entities.map((entity) => [entity.id, entity]),
  );

  const entityAdded: string[] = [];
  const entityRemoved: string[] = [];
  const entityUpdated: EntityDiffEntry[] = [];
  let entityRetained = 0;

  for (const prev of before.entities) {
    if (!afterEntities.has(prev.id)) {
      entityRemoved.push(prev.id);
      if (protectedEntities.has(prev.id) || minCapacityMap.has(prev.id)) {
        pushConflict({ target: "entity", id: prev.id, kind: "removed" });
      }
    }
  }

  for (const next of after.entities) {
    const prev = beforeEntities.get(next.id);
    if (!prev) {
      entityAdded.push(next.id);
      continue;
    }
    entityRetained++;
    const fields = diffEntityFields(prev, next, posEps, rotEps);
    if (fields.length > 0) {
      entityUpdated.push({
        entityId: next.id,
        floorId: next.floorId,
        fields,
      });
      const isProtectedEntity = protectedEntities.has(next.id);
      const minCap = minCapacityMap.get(next.id);
      if (fields.includes("capacity")) {
        if (minCap !== undefined) {
          if (next.capacity === undefined || next.capacity < minCap) {
            pushConflict({
              target: "entity",
              id: next.id,
              kind: "capacityChanged",
              fields: ["capacity"],
            });
          }
        } else if (isProtectedEntity) {
          pushConflict({
            target: "entity",
            id: next.id,
            kind: "capacityChanged",
            fields: ["capacity"],
          });
        }
      }
      if (isProtectedEntity) {
        const moveFields = fields.filter(
          (f) => f === "position" || f === "rotation",
        );
        if (moveFields.length > 0) {
          pushConflict({
            target: "entity",
            id: next.id,
            kind: "moved",
            fields: moveFields,
          });
        }
        const otherFields = fields.filter(
          (f) => f !== "capacity" && f !== "position" && f !== "rotation",
        );
        if (otherFields.length > 0) {
          pushConflict({
            target: "entity",
            id: next.id,
            kind: "attributeChanged",
            fields: otherFields,
          });
        }
      }
    }
  }

  const beforeFloors = new Map(before.floors.map((f) => [f.id, f]));
  const afterFloors = new Map(after.floors.map((f) => [f.id, f]));
  const floorAdded: string[] = [];
  const floorRemoved: string[] = [];
  const floorUpdated: FloorDiffEntry[] = [];
  let floorRetained = 0;

  for (const prev of before.floors) {
    if (!afterFloors.has(prev.id)) floorRemoved.push(prev.id);
  }
  for (const next of after.floors) {
    const prev = beforeFloors.get(next.id);
    if (!prev) {
      floorAdded.push(next.id);
      continue;
    }
    floorRetained++;
    const fields: FloorChangeField[] = [];
    if (prev.name !== next.name) fields.push("name");
    if (numChanged(prev.elevation, next.elevation, posEps))
      fields.push("elevation");
    if (fields.length > 0) {
      floorUpdated.push({ floorId: next.id, fields });
    }
  }

  const hasChanges =
    seatAdded.length > 0 ||
    seatRemoved.length > 0 ||
    seatMoved.length > 0 ||
    seatRelabelled.length > 0 ||
    seatAttributeChanged.length > 0 ||
    entityAdded.length > 0 ||
    entityRemoved.length > 0 ||
    entityUpdated.length > 0 ||
    floorAdded.length > 0 ||
    floorRemoved.length > 0 ||
    floorUpdated.length > 0;

  return {
    seats: {
      added: seatAdded,
      removed: seatRemoved,
      moved: seatMoved,
      relabelled: seatRelabelled,
      attributeChanged: seatAttributeChanged,
      retained: seatRetained,
    },
    entities: {
      added: entityAdded,
      removed: entityRemoved,
      updated: entityUpdated,
      retained: entityRetained,
    },
    floors: {
      added: floorAdded,
      removed: floorRemoved,
      updated: floorUpdated,
      retained: floorRetained,
    },
    conflicts,
    hasChanges,
  };
}
