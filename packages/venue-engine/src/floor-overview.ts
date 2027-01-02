import type { VenueDocumentView, EntityKind } from "@itagan/venue-model";
import { VenueError } from "@itagan/venue-geometry";
import type { Solid } from "./solid";
import { solids, occupiedBounds } from "./entity-solids";

export interface FloorOverviewOptions {
  floorId: string;
  /** Exclude entities on hidden layers. Defaults to false like querySeats. */
  visibleOnly?: boolean;
  kinds?: readonly EntityKind[];
  /** Inclusive XZ bounding box intersection per component. Does not clip shapes. */
  range?: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** Metres added on each side. */
  padding?: number;
}
export interface FloorOverviewItem {
  entityId: string;
  name: string;
  kind: EntityKind;
  styleId?: string;
  /** A circle uses center and radius; its polygon is the bounding square. */
  shape: Solid;
}

/** Entity footprints in document order. Does not expand seats or infer curved boundaries. */
export function projectFloorOverview(
  document: Pick<VenueDocumentView, "entities" | "layers">,
  { floorId, visibleOnly, kinds, range, padding = 0 }: FloorOverviewOptions,
) {
  if (
    !Number.isFinite(padding) ||
    padding < 0 ||
    (range &&
      (![range.minX, range.minZ, range.maxX, range.maxZ].every(
        Number.isFinite,
      ) ||
        range.minX > range.maxX ||
        range.minZ > range.maxZ))
  )
    throw new VenueError("INVALID_ARGUMENT", "楼层投影范围或留白无效");
  const hidden = visibleOnly
    ? new Set(
        document.layers?.filter((l) => l.visible === false).map((l) => l.id),
      )
    : undefined;
  const items: FloorOverviewItem[] = [];
  let x = Infinity,
    z = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const e of document.entities) {
    if (
      e.floorId !== floorId ||
      (e.layerId && hidden?.has(e.layerId)) ||
      (kinds && !kinds.includes(e.kind))
    )
      continue;
    for (const shape of solids(e)) {
      const b = occupiedBounds(shape);
      if (
        range &&
        (b.minX > range.maxX ||
          b.maxX < range.minX ||
          b.minY > range.maxZ ||
          b.maxY < range.minZ)
      )
        continue;
      x = Math.min(x, b.minX);
      z = Math.min(z, b.minY);
      right = Math.max(right, b.maxX);
      bottom = Math.max(bottom, b.maxY);
      items.push({
        entityId: e.id,
        kind: e.kind,
        name: e.name,
        styleId: e.styleId,
        shape,
      });
    }
  }
  const viewBox = items.length
    ? {
        x: x - padding,
        z: z - padding,
        width: right - x + padding * 2,
        depth: bottom - z + padding * 2,
      }
    : null;
  if (viewBox && !Object.values(viewBox).every(Number.isFinite))
    throw new VenueError("INVALID_ARGUMENT", "楼层投影范围溢出");
  return { items, viewBox };
}
