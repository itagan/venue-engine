import type { VenueDocument, VenueSeat } from "./document";

export interface StandingOverlapIssue {
  standingEntityId: string;
  standingName: string;
  floorId: string;
  seatCount: number;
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

/**
 * Pure spatial overlap detector working on any VenueDocument.
 * Checks whether any standing entity bounding box overlaps fixed seats on the same floor.
 */
export function findStandingOverlaps(
  doc: VenueDocument,
  seatRadius = 0.22,
): StandingOverlapIssue[] {
  const issues: StandingOverlapIssue[] = [];
  for (const entity of doc.entities) {
    if (entity.kind !== "standing") continue;
    const hw = Math.max(0.1, entity.width / 2);
    const hd = Math.max(0.1, entity.depth / 2);
    const cx = entity.position.x;
    const cz = entity.position.z;

    let seatCount = 0;
    for (const seat of doc.seats) {
      if (seat.floorId !== entity.floorId) continue;
      if (
        Math.abs(seat.position.x - cx) <= hw + seatRadius &&
        Math.abs(seat.position.z - cz) <= hd + seatRadius
      ) {
        seatCount++;
      }
    }
    if (seatCount > 0) {
      const standingName = entity.section || entity.name || "站区";
      issues.push({
        standingEntityId: entity.id,
        standingName,
        floorId: entity.floorId,
        seatCount,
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
  doc: VenueDocument,
): VenueEntitySummary[] {
  const floorNames = new Map(doc.floors.map((f) => [f.id, f.name]));
  const seatsByEntity = new Map<string, VenueSeat[]>();
  for (const s of doc.seats) {
    const list = seatsByEntity.get(s.entityId) ?? [];
    list.push(s);
    seatsByEntity.set(s.entityId, list);
  }

  const summaries: VenueEntitySummary[] = [];
  for (const entity of doc.entities) {
    if (entity.kind === "standing") {
      summaries.push({
        entityId: entity.id,
        floorId: entity.floorId,
        floorName: floorNames.get(entity.floorId) ?? entity.floorId,
        name: entity.section || entity.name || "站区",
        kind: "standing",
        styleId: entity.styleId ?? "",
        totalCount: entity.capacity ?? 100,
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
      name: entity.section || entity.name || "看台",
      kind: "stand",
      styleId: mid.styleId ?? entity.styleId ?? "",
      totalCount: seats.length,
      representativePlaceId: mid.id,
    });
  }
  return summaries;
}
