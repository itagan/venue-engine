import type { Plan } from "./index";
import type { VenueDocument, VenueEntity, VenueSeat } from "./scene";
import { sameValue, snapshot } from "./plain-data";
import {
  checkPlanInputs,
  inputs,
  projectBlock,
  revisions,
  toVenueDocument,
} from "./projection";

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
  const styles = checkPlanInputs(plan);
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
