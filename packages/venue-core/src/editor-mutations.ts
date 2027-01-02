import {
  VenueError,
  insidePolygon,
  polygonHolePoints,
  local,
  polygonPoints,
  world,
  type Block,
  type Override,
  type Plan,
  type Seat,
  type Shape,
} from "@itagan/venue-model";
import { validSeatAnnotations } from "@itagan/venue-model/seat-annotations";

export function assignBlock(b: Block, id: string): void {
  b.band = id;
  if (b.rowBands) b.rowBands = {};
  const next: Record<string, Override> = {};
  let changed = false;
  for (const [key, meta] of Object.entries(b.overrides)) {
    if ("band" in meta) {
      const copy = { ...meta };
      delete copy.band;
      next[key] = copy;
      changed = true;
    } else {
      next[key] = meta;
    }
  }
  if (changed) b.overrides = next;
}

export function paintShapes(
  shapes: readonly Shape[],
  touched: ReadonlySet<string>,
  brushMode: "seat" | "row" | "block",
  bandId: string,
): void {
  for (const { b, list } of shapes) {
    const hits = list.filter((s) => touched.has(s.id));
    if (!hits.length) continue;
    if (brushMode === "block") {
      assignBlock(b, bandId);
      continue;
    }
    if (brushMode === "row") {
      const rows = new Set(hits.map((s) => s.key.split("-")[0]));
      const bands = { ...b.rowBands };
      for (const r of rows) bands[r] = bandId;
      b.rowBands = bands;
      const next: Record<string, Override> = {};
      let changed = false;
      for (const [key, meta] of Object.entries(b.overrides)) {
        if (rows.has(key.split("-")[0]) && "band" in meta) {
          const copy = { ...meta };
          delete copy.band;
          next[key] = copy;
          changed = true;
        } else {
          next[key] = meta;
        }
      }
      if (changed) b.overrides = next;
      continue;
    }
    const patch: Record<string, Override> = {};
    for (const s of hits)
      if (s.band !== bandId)
        patch[s.key] = { ...b.overrides[s.key], band: bandId };
    if (Object.keys(patch).length) b.overrides = { ...b.overrides, ...patch };
  }
}

export function patchPickedSeats(
  picks: readonly { b: Block; s: Seat }[],
  change: Override,
): void {
  if (!validSeatAnnotations(change))
    throw new VenueError("INVALID_ARGUMENT", "座位禁用状态或标签无效");
  const patches = new Map<Block, Record<string, Override>>();
  for (const { s, b } of picks) {
    let patch = patches.get(b);
    if (!patch) {
      patch = { ...b.overrides };
      patches.set(b, patch);
    }
    patch[s.key] = {
      ...patch[s.key],
      ...change,
      ...(change.offset && { offset: { ...change.offset } }),
      ...(change.fit && { fit: { ...change.fit } }),
      ...(change.tags !== undefined && { tags: change.tags.slice() }),
    };
  }
  patches.forEach((ov, b) => (b.overrides = ov));
}

export function removeBandFromPlan(
  plan: Plan,
  droppedBandId: string,
  fallbackBandId: string,
): void {
  for (const a of plan.areas) {
    for (const b of a.blocks) {
      if (b.band === droppedBandId) b.band = fallbackBandId;
      if (b.rowBands) {
        b.rowBands = Object.fromEntries(
          Object.entries(b.rowBands).filter(([, v]) => v !== droppedBandId),
        );
      }
      const next: Record<string, Override> = {};
      let ovChanged = false;
      for (const [key, meta] of Object.entries(b.overrides)) {
        if (meta.band === droppedBandId) {
          const copy = { ...meta };
          delete copy.band;
          next[key] = copy;
          ovChanged = true;
        } else {
          next[key] = meta;
        }
      }
      if (ovChanged) b.overrides = next;
    }
  }
}

export function collectBoundarySeats(
  b: Block,
  shapes: readonly Shape[],
): string[] {
  if (b.kind !== "boundary") return [];
  const polygon = polygonPoints(b),
    holes = polygonHolePoints(b);
  return shapes.flatMap(({ b: block, list }) =>
    list
      .filter((s) => {
        const p = local(b, world(block, s));
        return polygon
          ? insidePolygon(polygon, p, holes)
          : Math.abs(p.x) <= b.w / 2 && Math.abs(p.y) <= b.h / 2;
      })
      .map((s) => s.id),
  );
}

export function expandSeatIds(
  scope: "row" | "block" | "section" | "style",
  picks: readonly { b: Block; s: Seat }[],
  shapes: readonly Shape[],
): string[] {
  function key(b: Block, s: Seat) {
    switch (scope) {
      case "row":
        return b.id + "/" + s.rowIndex;
      case "block":
        return b.id;
      case "section":
        return (b.section || b.name).trim();
      case "style":
        return s.band;
    }
  }
  const keys = new Set(picks.map(({ b, s }) => key(b, s)));
  return shapes.flatMap(({ b, list }) =>
    list.filter((s) => keys.has(key(b, s))).map((s) => s.id),
  );
}

export function computeSelectionRightEdge(
  shapes: readonly Shape[],
  chosen: ReadonlySet<string>,
): number {
  return Math.max(
    ...shapes
      .filter((o) => chosen.has(o.b.id))
      .map(({ b, w, h, cy }) => {
        const angle = (b.rotation * Math.PI) / 180;
        return (
          b.x -
          cy * Math.sin(angle) +
          (Math.abs(w * Math.cos(angle)) + Math.abs(h * Math.sin(angle))) / 2
        );
      }),
  );
}
