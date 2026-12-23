import type { VenueDocument, VenueSeat } from "@itagan/venue-model";
import type {
  FocusEntityOptions,
  ProjectedLabel2D,
  ProjectLabelsOptions,
  RouteOverlay,
  SeatOverlay,
} from "./viewer";

const DEFAULT_LABEL_HEIGHT = 22;
const DEFAULT_LABEL_GAP = 4;

/** Pure-math label bounding box estimate (zero DOM / Canvas dependency). */
function estimateLabelSize(text: string): { width: number; height: number } {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // Treat CJK and full-width code points as wider glyphs than ASCII.
    w += code > 0x7f ? 12 : 7;
  }
  return { width: w + 16, height: DEFAULT_LABEL_HEIGHT };
}

interface PlacedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LabelProjectionContext extends Omit<
  ProjectLabelsOptions,
  "limit"
> {
  floor: string;
  limit: number;
  scale?: number;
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
  const allowKind = ctx.kinds ? new Set(ctx.kinds) : undefined;
  const allowSeat = !allowKind || allowKind.has("seat");
  const allowFeature = !allowKind || allowKind.has("feature");
  const allowEntity = !allowKind || allowKind.has("entity");
  const minSeatScale =
    ctx.minSeatLabelScale !== undefined &&
    Number.isFinite(ctx.minSeatLabelScale)
      ? ctx.minSeatLabelScale
      : undefined;
  const seatAllowedAtScale =
    allowSeat &&
    (minSeatScale === undefined ||
      ctx.scale === undefined ||
      ctx.scale >= minSeatScale);

  const avoidOverlap = ctx.avoidOverlap === true;
  const gap =
    ctx.gap !== undefined && Number.isFinite(ctx.gap)
      ? Math.max(0, ctx.gap)
      : DEFAULT_LABEL_GAP;
  const measure =
    ctx.measure ?? ((l: ProjectedLabel2D) => estimateLabelSize(l.text));
  const bandSize = Math.max(1, DEFAULT_LABEL_HEIGHT + gap);
  const bands = avoidOverlap ? new Map<number, PlacedBox[]>() : undefined;

  function tryPush(label: ProjectedLabel2D): boolean {
    if (!bands) {
      out.push(label);
      return out.length >= limit;
    }
    const size = measure(label);
    const width = Number.isFinite(size.width) ? Math.max(0, size.width) : 0;
    const height = Number.isFinite(size.height) ? Math.max(0, size.height) : 0;
    const minBand = Math.floor((label.y - height / 2 - gap) / bandSize);
    const maxBand = Math.floor((label.y + height / 2 + gap) / bandSize);
    for (let b = minBand; b <= maxBand; b++) {
      const row = bands.get(b);
      if (
        row?.some(
          (p) =>
            Math.abs(p.x - label.x) < (p.width + width) / 2 + gap &&
            Math.abs(p.y - label.y) < (p.height + height) / 2 + gap,
        )
      ) {
        return false;
      }
    }
    const placed: PlacedBox = { x: label.x, y: label.y, width, height };
    const placeMin = Math.floor((label.y - height / 2) / bandSize);
    const placeMax = Math.floor((label.y + height / 2) / bandSize);
    for (let b = placeMin; b <= placeMax; b++) {
      let row = bands.get(b);
      if (!row) bands.set(b, (row = []));
      row.push(placed);
    }
    out.push(label);
    return out.length >= limit;
  }

  if (seatAllowedAtScale) {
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
      if (tryPush({ id, text: ov.label, kind: "seat", x: p.x, y: p.y })) break;
    }
  }
  if (allowFeature && out.length < limit) {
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
      if (
        tryPush({
          id: f.id,
          text: f.name,
          kind: "feature",
          role: f.role,
          x: p.x,
          y: py,
        })
      )
        break;
    }
  }
  if (allowEntity && out.length < limit) {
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
      if (tryPush({ id: e.id, text: e.name, kind: "entity", x: p.x, y: p.y }))
        break;
    }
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
