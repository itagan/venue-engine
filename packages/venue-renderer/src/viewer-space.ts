import type { ReadView } from "@itagan/venue-model";
import { splitDrawShape } from "./chunks";
import {
  createSeatLookup,
  createSpatialIndex,
  insidePolygon,
  local,
  polygonHolePoints,
  polygonPoints,
  world,
  type SpatialIndex,
} from "@itagan/venue-geometry";
import type {
  VenueDocumentView,
  VenueSeat,
  VenueSpatialFeature,
} from "@itagan/venue-model";
import type { DrawShape } from "./shape";
import type { ViewerTheme } from "./theme";
import type { ViewerBounds } from "./viewer-types";

type EntityRef = {
  floorId: string;
  index: number;
  shape: DrawShape;
};

export function shapeWorldBounds(shape: DrawShape) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const x of [-shape.w / 2, shape.w / 2]) {
    for (const y of [shape.cy - shape.h / 2, shape.cy + shape.h / 2]) {
      const p = world(shape.b, { x, y });
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Reverse-draw-order polygon or OBB hit test for `doc.features` on a floor.
 * World-unit point `p` is converted to meters via `metersPerUnit`.
 */
export function hitSpatialFeature(
  features: readonly ReadView<VenueSpatialFeature>[] | undefined,
  floor: string,
  p: { x: number; y: number },
  metersPerUnit: number,
): { featureId: string; featureRole: VenueSpatialFeature["role"] } | undefined {
  if (
    !features?.length ||
    !Number.isFinite(metersPerUnit) ||
    metersPerUnit <= 0
  )
    return undefined;
  const mx = p.x * metersPerUnit;
  const mz = p.y * metersPerUnit;
  for (let i = features.length - 1; i >= 0; i--) {
    const f = features[i];
    if (f.floorId !== floor) continue;
    if (f.outline) {
      let inside = false,
        edge = false;
      const margin = f.edgeOnly
        ? Math.max(0.25, Math.min(f.width, f.depth) * 0.05)
        : 1e-9;
      let a = f.outline[f.outline.length - 1];
      for (const b of f.outline) {
        const x = mx - a.x,
          z = mz - a.z,
          u = b.x - a.x,
          v = b.z - a.z;
        if (a.z > mz !== b.z > mz && x < (u * z) / v) inside = !inside;
        const t = Math.max(0, Math.min(1, (x * u + z * v) / (u * u + v * v)));
        if (Math.hypot(x - t * u, z - t * v) < margin) edge = true;
        a = b;
      }
      if (edge || (!f.edgeOnly && inside))
        return { featureId: f.id, featureRole: f.role };
      continue;
    }
    const dx = mx - f.position.x;
    const dz = mz - f.position.z;
    const rad = -(f.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const halfW = f.width / 2;
    const halfD = f.depth / 2;
    if (Math.abs(lx) <= halfW && Math.abs(lz) <= halfD) {
      if (f.edgeOnly) {
        const margin = Math.max(0.25, Math.min(halfW, halfD) * 0.1);
        if (Math.abs(lx) < halfW - margin && Math.abs(lz) < halfD - margin) {
          continue;
        }
      }
      return { featureId: f.id, featureRole: f.role };
    }
  }
  return undefined;
}

/** Immutable spatial membership is shared by painting, pointer queries and keyboard navigation. */
export function createViewerSpace(
  data: VenueDocumentView,
  floors: Map<string, DrawShape[]>,
  size: number,
  model: { getSeat(id: string): VenueSeat | undefined },
  options: {
    isSelectableArea?: (
      entity: ReadView<VenueDocumentView["entities"][number]>,
    ) => boolean;
    label?: (seat: ReadView<VenueSeat>) => string | undefined;
  },
  metersPerUnit = data.presentation?.metersPerUnit ?? 0.03,
  dense = false,
  seatIndex: ReadonlyMap<string, number> = new Map(
    data.seats.map((s, i) => [s.id, i]),
  ),
) {
  const rowSize = dense ? 13 : size;
  const drawFloors = new Map<string, DrawShape[]>();
  const drawIndices = new Map<string, SpatialIndex<DrawShape>>();

  const isSelectableArea =
    options.isSelectableArea ?? ((e) => e.kind === "standing");
  const selectableAreas = new Set(
    data.entities.filter((e) => isSelectableArea(e)).map((e) => e.id),
  );

  // Map seatId / standing entityId -> owning { floorId, entityId } for dirty-block patching
  // and keep original immutable base band per seat/standing so clearing state restores colorKey.
  type Owner = {
    floorId: string;
    band: string;
    draw: DrawShape;
    target: DrawShape["b"] | DrawShape["list"][number];
  };
  const areas = new Map<string, Owner>();
  // Common case: input and draw order agree. Layer ordering and interleaved
  // seats use the same ID index as immutable queries instead of a second Map.
  const owners: Owner[] = [];
  let cursor = 0;
  function owner(id: string) {
    const i = seatIndex.get(id);
    return i === undefined ? areas.get(id) : owners[i];
  }
  const placeOwner = { get: owner, has: (id: string) => !!owner(id) };
  const entityIndex = new Map<string, EntityRef>();
  const floorSpatial = new Map<string, SpatialIndex<number>>();

  for (const [floorId, list] of floors) {
    const blocks: DrawShape[] = [];
    drawFloors.set(floorId, blocks);
    const entries = list.map((shape, index) => {
      const chunks = splitDrawShape(
        shape,
        shape.b.kind === "rows" ? rowSize : size,
      );
      for (const chunk of chunks) blocks.push(chunk);
      entityIndex.set(shape.b.id, { floorId, index, shape });
      if (selectableAreas.has(shape.b.id)) {
        areas.set(shape.b.id, {
          floorId,
          band: shape.b.band,
          draw: shape,
          target: shape.b,
        });
      }
      for (const draw of chunks)
        for (const s of draw.list) {
          if (options.label)
            s.num = options.label(model.getSeat(s.id)!) ?? s.num;
          const slot =
            data.seats[cursor]?.id === s.id ? cursor : seatIndex.get(s.id)!;
          cursor = slot + 1;
          owners[slot] = {
            floorId,
            band: s.band,
            draw,
            target: s,
          };
        }
      return { bounds: shapeWorldBounds(shape), value: index };
    });
    floorSpatial.set(floorId, createSpatialIndex(entries));
    if (blocks.length > 64)
      drawIndices.set(
        floorId,
        createSpatialIndex(
          blocks.map((value) => ({
            value,
            bounds: value.chunk?.bounds ?? shapeWorldBounds(value),
          })),
        ),
      );
  }

  const floorSeatCount = new Map<string, number>();
  for (const [fId, list] of floors) {
    let total = 0;
    for (const s of list) total += s.list.length;
    floorSeatCount.set(fId, total);
  }

  const seatAt = createSeatLookup();
  function hit(
    floor: string,
    p: { x: number; y: number },
    theme: ViewerTheme,
    featuresEnabled = false,
    minHitRadiusWorld = 0,
  ): {
    placeId?: string;
    entityId?: string;
    kind?: string;
    featureId?: string;
    featureRole?: VenueSpatialFeature["role"];
  } {
    const shapes = floors.get(floor)!;
    const spatial = floorSpatial.get(floor);
    const minWorld =
      Number.isFinite(minHitRadiusWorld) && minHitRadiusWorld > 0
        ? minHitRadiusWorld
        : 0;
    const baseHalf = Math.max(9, (theme.seat?.size ?? 0) / 2);
    const expanded = minWorld > baseHalf;
    const half = Math.max(baseHalf, minWorld);
    const circle = theme.seat?.shape === "circle";
    const reach = half * Math.SQRT2;
    const pad = half > 9 ? reach : 0;
    const candidates = spatial
      ? pad
        ? spatial.queryRect({
            minX: p.x - pad,
            maxX: p.x + pad,
            minY: p.y - pad,
            maxY: p.y + pad,
          })
        : spatial.queryPoint(p.x, p.y)
      : shapes.map((_, idx) => idx);
    let fallbackEntity: { entityId: string; kind: string } | undefined;
    let nearest:
      { placeId: string; entityId: string; kind: string } | undefined;
    let distance = Infinity;
    for (let c = candidates.length - 1; c >= 0; c--) {
      const shape = shapes[candidates[c]];
      const b = shape.b;
      if (b.pickable === false) continue;
      const q = local(b, p);
      const dx = Math.abs(q.x) - shape.w / 2;
      const dy = Math.abs(q.y - shape.cy) - shape.h / 2;
      if (dx > pad || dy > pad) continue;
      const polygon = polygonPoints(b);
      if (polygon && !insidePolygon(polygon, q, polygonHolePoints(b))) continue;
      // Only an enlarged target needs distance ranking. Compare in local units
      // (rigid transforms) across chunks and blocks, retaining draw order on ties.
      const consider = (part: DrawShape) => {
        const seat = seatAt(part, q, half, circle, expanded);
        if (!seat) return;
        const d = (q.x - seat.x) ** 2 + (q.y - seat.y) ** 2;
        if (d < distance) {
          nearest = { placeId: seat.id, entityId: b.id, kind: b.kind };
          distance = d;
        }
      };
      const chunks = drawIndices.get(floor);
      if (chunks && shape.list.length > rowSize && b.kind === "rows") {
        for (const chunk of chunks.queryRect({
          minX: p.x - reach,
          maxX: p.x + reach,
          minY: p.y - reach,
          maxY: p.y + reach,
        })) {
          if (chunk.b !== b) continue;
          consider(chunk);
          if (nearest && (!expanded || distance === 0)) return nearest;
        }
      } else {
        consider(shape);
        if (nearest && (!expanded || distance === 0)) return nearest;
      }
      if (dx > 0 || dy > 0) continue;
      if (selectableAreas.has(b.id)) {
        return nearest ?? { placeId: b.id, entityId: b.id, kind: b.kind };
      }
      if (!fallbackEntity) {
        fallbackEntity = { entityId: b.id, kind: b.kind };
      }
    }
    if (nearest) return nearest;
    if (fallbackEntity) return fallbackEntity;
    if (featuresEnabled) {
      return hitSpatialFeature(data.features, floor, p, metersPerUnit) ?? {};
    }
    return {};
  }

  return {
    hit,
    /** Only inspect chunks inside the current view, on keyboard requests. */
    visitTargets(
      floor: string,
      originX: number,
      originY: number,
      width: number,
      height: number,
      scale: number,
      offer: (
        x: number,
        y: number,
        target: import("@itagan/venue-model/markers").SceneTarget,
      ) => void,
    ) {
      const blocks =
        drawIndices.get(floor)?.queryRect({
          minX: -originX / scale,
          minY: -originY / scale,
          maxX: (width - originX) / scale,
          maxY: (height - originY) / scale,
        }) ??
        drawFloors.get(floor) ??
        [];
      for (const { b, list } of blocks) {
        if (b.pickable === false) continue;
        if (!list.length && b.kind !== "boundary" && b.kind !== "rows") {
          offer(originX + b.x * scale, originY + b.y * scale, {
            kind: "entity",
            id: b.id,
            entityKind: b.kind,
          });
        }
        for (const seat of list) {
          const pt = world(b, seat);
          offer(originX + pt.x * scale, originY + pt.y * scale, {
            kind: "seat",
            id: seat.id,
            entityId: b.id,
          });
        }
      }
    },
    /** Reuse draw chunks to prefilter, then compare authoritative metre coordinates. */
    querySeatsInRect(
      floor: string,
      bounds: ViewerBounds,
      pickableOnly = true,
    ): string[] {
      const loX = Math.min(bounds.minX, bounds.maxX);
      const hiX = Math.max(bounds.minX, bounds.maxX);
      const loZ = Math.min(bounds.minZ, bounds.maxZ);
      const hiZ = Math.max(bounds.minZ, bounds.maxZ);
      const index = drawIndices.get(floor);
      let blocks = drawFloors.get(floor) ?? [];
      if (index) {
        // The draw index has rotated, normalized coordinates. Expand its
        // prefilter only, so rounding cannot drop a seat on a closed edge.
        const pad =
          Math.max(
            1,
            Math.abs(loX),
            Math.abs(hiX),
            Math.abs(loZ),
            Math.abs(hiZ),
          ) * 1e-12;
        const rect = {
          minX: (loX - pad) / metersPerUnit,
          maxX: (hiX + pad) / metersPerUnit,
          minY: (loZ - pad) / metersPerUnit,
          maxY: (hiZ + pad) / metersPerUnit,
        };
        if (Object.values(rect).every(Number.isFinite))
          blocks = index.queryRect(rect);
      }
      const ids: string[] = [];
      for (const { b, list } of blocks) {
        if (pickableOnly && b.pickable === false) continue;
        for (const { id } of list) {
          const { x, z } = model.getSeat(id)!.position;
          if (x >= loX && x <= hiX && z >= loZ && z <= hiZ) ids.push(id);
        }
      }
      return ids;
    },
    placeOwner,
    entityIndex,
    drawFloors,
    drawIndices,
    floorSeatCount,
    selectableAreas,
    clear() {
      drawFloors.clear();
      drawIndices.clear();
      floorSeatCount.clear();
      entityIndex.clear();
      floorSpatial.clear();
      areas.clear();
      owners.length = 0;
      selectableAreas.clear();
    },
  };
}
