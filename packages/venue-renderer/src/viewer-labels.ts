import type { VenueDocument, VenueSeat } from "@itagan/venue-model";
import type {
  FocusEntityOptions,
  ProjectedLabel2D,
  ProjectedRowRailItem,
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

export interface LabelProjectionContext extends ProjectLabelsOptions {
  floor: string;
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
  const limit =
    ctx.limit !== undefined && Number.isFinite(ctx.limit)
      ? Math.max(0, Math.floor(ctx.limit))
      : 120;
  if (!limit) return [];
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
  // Only bucket indices are clipped. AABB tests still use the measured size.
  // Merge offscreen rows and bound work even for extreme finite measurements.
  const lastBand = Math.min(1023, Math.ceil((h + 30) / bandSize));
  const band = (y: number) =>
    Math.max(0, Math.min(lastBand, Math.floor(y / bandSize)));
  const bands =
    avoidOverlap || ctx.reservedAreas?.length
      ? new Map<number, PlacedBox[]>()
      : undefined;
  function indexBox(box: PlacedBox) {
    if (!bands) return;
    const start = band(box.y - box.height / 2);
    const end = band(box.y + box.height / 2);
    for (let b = start; b <= end; b++) {
      let row = bands.get(b);
      if (!row) bands.set(b, (row = []));
      row.push(box);
    }
  }
  for (const box of ctx.reservedAreas ?? []) {
    if (
      [box.x, box.y, box.width, box.height].every(Number.isFinite) &&
      box.width > 0 &&
      box.height > 0
    )
      indexBox(box);
  }

  function tryPush(label: ProjectedLabel2D): boolean {
    if (!bands) {
      out.push(label);
      return out.length >= limit;
    }
    const size = measure(label);
    const width = Number.isFinite(size.width) ? Math.max(0, size.width) : 0;
    const height = Number.isFinite(size.height) ? Math.max(0, size.height) : 0;
    const minBand = band(label.y - height / 2 - gap);
    const maxBand = band(label.y + height / 2 + gap);
    for (let b = minBand; b <= maxBand; b++) {
      const row = bands.get(b);
      if (
        row?.some(
          (p) =>
            Math.abs(p.x - label.x) < p.width / 2 + width / 2 + gap &&
            Math.abs(p.y - label.y) < p.height / 2 + height / 2 + gap,
        )
      ) {
        return false;
      }
    }
    if (avoidOverlap) indexBox({ x: label.x, y: label.y, width, height });
    out.push(label);
    return out.length >= limit;
  }

  // Preserve streaming and early termination on the default path. Ranking
  // requires visiting every eligible candidate before applying the output cap.
  const preferred = ctx.priorityIds?.length
    ? new Set(ctx.priorityIds)
    : undefined;
  const kindOrder = ctx.priorityOrder?.length
    ? new Map(
        ctx.priorityOrder.map((k, i, arr) => [k, (arr.length - i) * 1000]),
      )
    : undefined;
  const ranked: { label: ProjectedLabel2D; score: number }[] | undefined =
    preferred || ctx.priority || kindOrder ? [] : undefined;
  function offer(label: ProjectedLabel2D) {
    // NaN passes viewport comparisons. Reject it before ranking or consuming a slot.
    if (!Number.isFinite(label.x) || !Number.isFinite(label.y)) return false;
    if (!ranked) return tryPush(label);
    const score = ctx.priority?.(label) ?? 0;
    if (score !== false) {
      const tier = kindOrder?.get(label.kind) ?? 0;
      const custom = Number.isFinite(score) ? score : 0;
      ranked.push({
        label,
        score: preferred?.has(label.id) ? Infinity : tier + custom,
      });
    }
    return false;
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
      if (offer({ id, text: ov.label, kind: "seat", x: p.x, y: p.y })) break;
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
        offer({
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
      if (offer({ id: e.id, text: e.name, kind: "entity", x: p.x, y: p.y }))
        break;
    }
  }
  if (ranked) {
    ranked.sort((a, b) => (a.score === b.score ? 0 : b.score - a.score));
    for (const { label } of ranked) if (tryPush(label)) break;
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

export interface RowRailProjectionContext {
  floor: string;
  entityId?: string;
  filter?: (seat: Readonly<VenueSeat>) => boolean;
  formatRowLabel?: (seat: Readonly<VenueSeat>) => string | undefined;
  seatPitchMeters?: number;
  minHeight?: number;
  maxHeight?: number;
  scale: number;
  screenHeight: number;
  metersPerUnit: number;
  seats: readonly VenueSeat[];
  placeOwner: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  toGlobal: (p: { x: number; y: number }) => { x: number; y: number };
}

/**
 * Project per-row vertical screen coordinates for a sticky left row-number rail
 * (e.g. cinema seat selection). Keeps rows aligned vertically with the zoomed/panned
 * canvas while the host pins the rail horizontally to the left edge.
 */
export function projectViewerRowRail(
  ctx: RowRailProjectionContext,
): ProjectedRowRailItem[] {
  const { floor, entityId, scale, screenHeight, metersPerUnit, seats } = ctx;
  const groups = new Map<
    string,
    {
      sumX: number;
      sumZ: number;
      minX: number;
      maxX: number;
      count: number;
      entityIds: Set<string>;
    }
  >();
  const floorEntityIds = new Set<string>();
  for (const s of seats) {
    if (s.floorId !== floor || !ctx.placeOwner.has(s.id)) continue;
    floorEntityIds.add(s.entityId);
    if (entityId !== undefined && s.entityId !== entityId) continue;
    if (ctx.filter && !ctx.filter(s)) continue;
    const rawLabel = ctx.formatRowLabel ? ctx.formatRowLabel(s) : s.rowLabel;
    const label = rawLabel?.trim();
    if (!label) continue;
    let g = groups.get(label);
    if (!g) {
      g = {
        sumX: 0,
        sumZ: 0,
        minX: s.position.x,
        maxX: s.position.x,
        count: 0,
        entityIds: new Set<string>(),
      };
      groups.set(label, g);
    }
    g.sumX += s.position.x;
    g.sumZ += s.position.z;
    if (s.position.x < g.minX) g.minX = s.position.x;
    if (s.position.x > g.maxX) g.maxX = s.position.x;
    g.count++;
    g.entityIds.add(s.entityId);
  }
  if (!groups.size) return [];
  const pitch =
    ctx.seatPitchMeters !== undefined &&
    Number.isFinite(ctx.seatPitchMeters) &&
    ctx.seatPitchMeters > 0
      ? ctx.seatPitchMeters
      : 0.55;
  const minH = ctx.minHeight ?? 16;
  const maxH = Math.max(minH, ctx.maxHeight ?? 44);
  const height = Math.max(
    minH,
    Math.min(maxH, (pitch / Math.max(1e-6, metersPerUnit)) * scale),
  );
  const out: ProjectedRowRailItem[] = [];
  const bandH = Math.max(1, height);
  const yBand = (y: number) => Math.floor(y / bandH);
  const seatBands =
    floorEntityIds.size > 1
      ? new Map<number, { entityId: string; x: number; y: number }[]>()
      : undefined;
  if (seatBands) {
    for (const s of seats) {
      if (s.floorId !== floor || !ctx.placeOwner.has(s.id)) continue;
      if (entityId !== undefined && s.entityId === entityId) continue;
      const sp = ctx.toGlobal({
        x: s.position.x / metersPerUnit,
        y: s.position.z / metersPerUnit,
      });
      if (sp.y < -height || sp.y > screenHeight + height) continue;
      const b = yBand(sp.y);
      let row = seatBands.get(b);
      if (!row) seatBands.set(b, (row = []));
      row.push({ entityId: s.entityId, x: sp.x, y: sp.y });
    }
  }
  for (const [rowLabel, g] of groups) {
    const worldCenter = { x: g.sumX / g.count, z: g.sumZ / g.count };
    const centerUnitY = worldCenter.z / metersPerUnit;
    const p = ctx.toGlobal({
      x: worldCenter.x / metersPerUnit,
      y: centerUnitY,
    });
    if (p.y < -height || p.y > screenHeight + height) continue;
    const pMin = ctx.toGlobal({
      x: g.minX / metersPerUnit,
      y: centerUnitY,
    });
    const pMax = ctx.toGlobal({
      x: g.maxX / metersPerUnit,
      y: centerUnitY,
    });
    const minScreenX = Math.min(pMin.x, pMax.x);
    const maxScreenX = Math.max(pMin.x, pMax.x);
    let clearLeft = Infinity;
    let clearRight = Infinity;
    if (seatBands) {
      const yTol = height * 0.75;
      const minB = yBand(p.y - yTol);
      const maxB = yBand(p.y + yTol);
      for (let b = minB; b <= maxB; b++) {
        const pts = seatBands.get(b);
        if (!pts) continue;
        for (const pt of pts) {
          if (g.entityIds.has(pt.entityId)) continue;
          if (Math.abs(pt.y - p.y) > yTol) continue;
          if (pt.x < minScreenX) {
            clearLeft = Math.min(clearLeft, minScreenX - pt.x);
          } else if (pt.x > maxScreenX) {
            clearRight = Math.min(clearRight, pt.x - maxScreenX);
          }
        }
      }
    }
    const clearLeftPx = Number.isFinite(clearLeft) ? clearLeft : undefined;
    const clearRightPx = Number.isFinite(clearRight) ? clearRight : undefined;
    const recommendedSide: "left" | "right" =
      clearLeftPx === undefined
        ? "left"
        : clearRightPx === undefined
          ? "right"
          : clearLeftPx >= clearRightPx
            ? "left"
            : "right";
    out.push({
      rowLabel,
      screenX: p.x,
      screenY: p.y,
      minScreenX,
      maxScreenX,
      height,
      seatCount: g.count,
      entityIds: [...g.entityIds],
      worldCenter,
      floorId: floor,
      ...(clearLeftPx !== undefined ? { clearLeftPx } : {}),
      ...(clearRightPx !== undefined ? { clearRightPx } : {}),
      recommendedSide,
    });
  }
  out.sort((a, b) => a.screenY - b.screenY);
  return out;
}
