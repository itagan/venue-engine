import { VenueError } from "./errors";
import {
  createSpatialIndex,
  inside,
  world,
  type PointXY,
} from "@itagan/venue-geometry";
import type { VenueDocumentView } from "./scene";

export interface StandingOverlapIssue {
  standingEntityId: string;
  standingName: string;
  floorId: string;
  seatCount: number;
  seatIds: string[];
  message: string;
}

export interface VenueEntitySummary {
  entityId: string;
  floorId: string;
  floorName: string;
  name: string;
  kind: "stand" | "standing";
  styleId: string;
  totalCount: number;
  representativePlaceId: string;
}

// 轮廓点已在世界空间，矩形先变换四角。圆与边相切也算重叠。
function touchesEdge(points: PointXY[], p: PointXY, radius: number) {
  return points.some((a, i) => {
    const b = points[(i + 1) % points.length],
      dx = b.x - a.x,
      dy = b.y - a.y;
    const t = Math.min(
      1,
      Math.max(
        0,
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
      ),
    );
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= radius + 1e-9;
  });
}

export function findStandingOverlaps(
  doc: VenueDocumentView,
  seatRadius = 0.22,
): StandingOverlapIssue[] {
  if (!Number.isFinite(seatRadius) || seatRadius < 0)
    throw new VenueError("INVALID_ARGUMENT", "非法座位半径");
  const issues: StandingOverlapIssue[] = [];
  const groups = new Map<string, (typeof doc.seats)[number][]>();
  for (const e of doc.entities)
    if (e.kind === "standing") groups.set(e.floorId, []);
  if (!groups.size) return issues;
  for (const s of doc.seats) groups.get(s.floorId)?.push(s);
  const indices = new Map(
    [...groups].map(([id, seats]) => [
      id,
      createSpatialIndex(
        seats.map((value) => {
          const { x, z } = value.position;
          return { value, bounds: { minX: x, minY: z, maxX: x, maxY: z } };
        }),
        2,
      ),
    ]),
  );
  for (const entity of doc.entities) {
    if (entity.kind !== "standing") continue;
    const center = {
      x: entity.position.x,
      y: entity.position.z,
      rotation: entity.rotation,
    };
    const points =
      entity.outline?.map(({ x, z }) => ({ x, y: z })) ??
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, y]) =>
        world(center, { x: (x * entity.width) / 2, y: (y * entity.depth) / 2 }),
      );
    const holes = entity.holes?.map((ring) =>
      ring.map(({ x, z }) => ({ x, y: z })),
    );
    const bounds = {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
    };
    const r = seatRadius + 1e-9;
    for (const { x, y } of points) {
      bounds.minX = Math.min(bounds.minX, x - r);
      bounds.maxX = Math.max(bounds.maxX, x + r);
      bounds.minY = Math.min(bounds.minY, y - r);
      bounds.maxY = Math.max(bounds.maxY, y + r);
    }
    const seatIds = indices
      .get(entity.floorId)!
      .queryRect(bounds)
      .filter(({ position }) => {
        const p = { x: position.x, y: position.z };
        return (
          (inside(points, p) || touchesEdge(points, p, seatRadius)) &&
          !holes?.some(
            (ring) => inside(ring, p) && !touchesEdge(ring, p, seatRadius),
          )
        );
      })
      .map((s) => s.id);
    const seatCount = seatIds.length;
    if (seatCount > 0) {
      const standingName = entity.section || entity.name || entity.id;
      issues.push({
        standingEntityId: entity.id,
        standingName,
        floorId: entity.floorId,
        seatCount,
        seatIds,
        message: `站立区「${standingName}」与同楼层 ${seatCount} 个座位存在几何重叠`,
      });
    }
  }
  return issues;
}

/**
 * Summarizes seated stands/tables and standing zones for macro overview navigation
 * for host navigation.
 */
export function summarizeVenueEntities(
  doc: VenueDocumentView,
): VenueEntitySummary[] {
  const floorNames = new Map(doc.floors.map((f) => [f.id, f.name]));
  const seatsByEntity = new Map<string, (typeof doc.seats)[number][]>();
  for (const s of doc.seats) {
    const list = seatsByEntity.get(s.entityId) ?? [];
    list.push(s);
    seatsByEntity.set(s.entityId, list);
  }

  const summaries: VenueEntitySummary[] = [];
  for (const entity of doc.entities) {
    if (entity.kind === "standing") {
      if (!Number.isSafeInteger(entity.capacity) || entity.capacity! < 1)
        throw new VenueError("INVALID_ARGUMENT", "站区容量无效");
      summaries.push({
        entityId: entity.id,
        floorId: entity.floorId,
        floorName: floorNames.get(entity.floorId) ?? entity.floorId,
        name: entity.section || entity.name || entity.id,
        kind: "standing",
        styleId: entity.styleId ?? "",
        totalCount: entity.capacity!,
        representativePlaceId: entity.id,
      });
      continue;
    }

    const seats = seatsByEntity.get(entity.id);
    if (!seats?.length) continue;
    const mid = seats[Math.floor(seats.length / 2)];
    summaries.push({
      entityId: entity.id,
      floorId: entity.floorId,
      floorName: floorNames.get(entity.floorId) ?? entity.floorId,
      name: entity.section || entity.name || entity.id,
      kind: "stand",
      styleId: mid.styleId ?? entity.styleId ?? "",
      totalCount: seats.length,
      representativePlaceId: mid.id,
    });
  }
  return summaries;
}
