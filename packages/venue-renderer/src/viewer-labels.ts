import type { VenueDocument, VenueSeat } from "@itagan/venue-model";
import type {
  FocusEntityOptions,
  ProjectedLabel2D,
  RouteOverlay,
  SeatOverlay,
} from "./viewer";

export interface LabelProjectionContext {
  floor: string;
  limit: number;
  screenWidth: number;
  screenHeight: number;
  metersPerUnit: number;
  visibleSeatOverlays: Iterable<readonly [string, SeatOverlay]>;
  getSeat: (id: string) => VenueSeat | undefined;
  placeOwner: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  features: VenueDocument["features"];
  entities: VenueDocument["entities"];
  entityIndex: ReadonlyMap<string, unknown>;
  toGlobal: (p: { x: number; y: number }) => { x: number; y: number };
}

/** Collect visible seat, feature, and entity labels projected into screen coordinates. */
export function projectViewerLabels(
  ctx: LabelProjectionContext,
): ProjectedLabel2D[] {
  const limit = Math.max(1, ctx.limit);
  const out: ProjectedLabel2D[] = [];
  const { screenWidth: w, screenHeight: h, metersPerUnit, floor } = ctx;
  for (const [id, ov] of ctx.visibleSeatOverlays) {
    if (out.length >= limit) break;
    if (!ov.label) continue;
    const seat = ctx.getSeat(id);
    if (!seat || !ctx.placeOwner.has(id) || seat.floorId !== floor) continue;
    const p = ctx.toGlobal({
      x: seat.position.x / metersPerUnit,
      y: seat.position.z / metersPerUnit,
    });
    if (p.x < -40 || p.x > w + 40 || p.y < -24 || p.y > h + 24) continue;
    out.push({ id, text: ov.label, kind: "seat", x: p.x, y: p.y });
  }
  for (const f of ctx.features ?? []) {
    if (out.length >= limit) break;
    if (f.floorId !== floor || !f.name) continue;
    const isZone = f.role === "zone";
    const fz = isZone ? f.position.z - f.depth / 2 : f.position.z;
    const p = ctx.toGlobal({
      x: f.position.x / metersPerUnit,
      y: fz / metersPerUnit,
    });
    const py = p.y + (isZone ? 14 : -14);
    if (p.x < -60 || p.x > w + 60 || py < -30 || py > h + 30) continue;
    out.push({
      id: f.id,
      text: f.name,
      kind: "feature",
      role: f.role,
      x: p.x,
      y: py,
    });
  }
  for (const e of ctx.entities) {
    if (out.length >= limit) break;
    if (
      !ctx.entityIndex.has(e.id) ||
      e.floorId !== floor ||
      !e.name ||
      e.kind === "boundary"
    )
      continue;
    const p = ctx.toGlobal({
      x: e.position.x / metersPerUnit,
      y: e.position.z / metersPerUnit,
    });
    if (p.x < -40 || p.x > w + 40 || p.y < -24 || p.y > h + 24) continue;
    out.push({ id: e.id, text: e.name, kind: "entity", x: p.x, y: p.y });
  }
  return out;
}

/** Compute target zoom scale and center point (world units) for framing a world-unit box. */
export function computeFocusFrame(
  box: { minX: number; maxX: number; minY: number; maxY: number },
  screenWidth: number,
  screenHeight: number,
  options?: FocusEntityOptions,
): { scale: number; cx: number; cy: number } {
  const pad = options?.padding ?? 48;
  const inset = Math.max(
    0,
    Math.min(screenHeight * 0.7, options?.bottomInset ?? 0),
  );
  const maxZoom = options?.maxZoom ?? 2.8;
  const w = Math.max(20, box.maxX - box.minX);
  const h = Math.max(20, box.maxY - box.minY);
  const availW = Math.max(40, screenWidth - pad * 2);
  const availH = Math.max(40, screenHeight - pad * 2 - inset);
  const scale = Math.min(
    maxZoom,
    Math.max(0.001, Math.min(availW / w, availH / h)),
  );
  return {
    scale,
    cx: (box.minX + box.maxX) / 2,
    cy: (box.minY + box.maxY) / 2 + inset / 2 / scale,
  };
}

/** Compute target zoom scale and center point (world units) for focusing a single seat. */
export function resolveFocusSeatFrame(
  position: { x: number; z: number },
  currentScale: number,
  screenHeight: number,
  metersPerUnit: number,
  options?: { bottomInset?: number; minScale?: number },
): { scale: number; cx: number; cy: number } {
  const scale = Math.max(currentScale, options?.minScale ?? 2);
  const inset = Math.max(
    0,
    Math.min(screenHeight * 0.7, options?.bottomInset ?? 0),
  );
  return {
    scale,
    cx: position.x / metersPerUnit,
    cy: position.z / metersPerUnit + inset / 2 / scale,
  };
}

/** Group valid route overlays (>= 2 points) by floor ID with cloned point arrays. */
export function groupRoutesByFloor(
  routes: readonly RouteOverlay[],
  fallbackFloor: string,
): Map<string, RouteOverlay[]> {
  const grouped = new Map<string, RouteOverlay[]>();
  for (const r of routes) {
    if (!r || r.points.length < 2) continue;
    const id = r.floorId ?? fallbackFloor;
    let list = grouped.get(id);
    if (!list) grouped.set(id, (list = []));
    list.push({
      ...r,
      floorId: id,
      points: r.points.map((p) => ({ x: p.x, z: p.z })),
    });
  }
  return grouped;
}
