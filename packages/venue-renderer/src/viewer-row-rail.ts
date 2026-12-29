import { VenueError } from "@itagan/venue-model/viewer";
import type { VenueSeat } from "@itagan/venue-model";
import type {
  ProjectedRowRailItem,
  ProjectRowRailOptions,
} from "./viewer-types";

export interface RowRailProjectionContext extends ProjectRowRailOptions {
  screenWidth: number;
  floor: string;
  scale: number;
  screenHeight: number;
  metersPerUnit: number;
  seats: readonly VenueSeat[];
  placeOwner: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  toGlobal: (p: { x: number; y: number }) => { x: number; y: number };
}

/** Keep grouping in world space. Only the screen anchor follows the visible seats. */
export function projectViewerRowRail(
  ctx: RowRailProjectionContext,
  opts: ProjectRowRailOptions = ctx,
): ProjectedRowRailItem[] {
  const { floor, scale, screenHeight, screenWidth, metersPerUnit, seats } = ctx;
  const { anchor = "row-center", entityId, minGapPx, seatPitchMeters } = opts;
  if (minGapPx !== undefined && (!Number.isFinite(minGapPx) || minGapPx < 0))
    throw new VenueError("INVALID_ARGUMENT", "无效的排号最小间距");
  const target =
    anchor === "row-center"
      ? undefined
      : anchor === "viewport-left"
        ? 0
        : anchor === "viewport-right"
          ? screenWidth
          : anchor?.screenX;
  if (anchor !== "row-center" && !Number.isFinite(target))
    throw new VenueError("INVALID_ARGUMENT", "无效的排号锚点");
  // Seat positions already include entity rotation. The camera only pans
  // and zooms. Avoid a Pixi transform and temporary Point for every seat.
  const origin = ctx.toGlobal({ x: 0, y: 0 });
  const pxPerMeter = scale / metersPerUnit;
  const groups = new Map<
    string,
    {
      point?: { x: number; y: number };
      sumX: number;
      sumZ: number;
      minX: number;
      maxX: number;
      count: number;
      entityIds: Set<string>;
    }
  >();
  let firstEntity: string | undefined;
  let multipleEntities = false;
  for (const s of seats) {
    if (s.floorId !== floor || !ctx.placeOwner.has(s.id)) continue;
    firstEntity ??= s.entityId;
    multipleEntities ||= firstEntity !== s.entityId;
    if (entityId !== undefined && s.entityId !== entityId) continue;
    if (opts.filter && !opts.filter(s)) continue;
    const rawLabel = opts.formatRowLabel ? opts.formatRowLabel(s) : s.rowLabel;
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
    if (target !== undefined) {
      const x = origin.x + s.position.x * pxPerMeter;
      if (
        x < 0 ||
        x > screenWidth ||
        (g.point && Math.abs(x - target) >= Math.abs(g.point.x - target))
      )
        continue;
      const y = origin.y + s.position.z * pxPerMeter;
      if (y >= 0 && y <= screenHeight) g.point = { x, y };
    }
  }
  if (!groups.size) return [];
  const pitch =
    seatPitchMeters !== undefined &&
    Number.isFinite(seatPitchMeters) &&
    seatPitchMeters > 0
      ? seatPitchMeters
      : 0.55;
  const minH = opts.minHeight ?? 16;
  const maxH = Math.max(minH, opts.maxHeight ?? 44);
  const height = Math.max(
    minH,
    Math.min(maxH, (pitch / Math.max(1e-6, metersPerUnit)) * scale),
  );
  const out: ProjectedRowRailItem[] = [];
  const bandH = Math.max(1, height);
  const yBand = (y: number) => Math.floor(y / bandH);
  const seatBands = multipleEntities
    ? new Map<number, { entityId: string; x: number; y: number }[]>()
    : undefined;
  if (seatBands) {
    for (const s of seats) {
      if (s.floorId !== floor || !ctx.placeOwner.has(s.id)) continue;
      if (entityId !== undefined && s.entityId === entityId) continue;
      const y = origin.y + s.position.z * pxPerMeter;
      if (y < -height || y > screenHeight + height) continue;
      const b = yBand(y);
      let row = seatBands.get(b);
      if (!row) seatBands.set(b, (row = []));
      row.push({
        entityId: s.entityId,
        x: origin.x + s.position.x * pxPerMeter,
        y,
      });
    }
  }
  for (const [rowLabel, g] of groups) {
    const worldCenter = { x: g.sumX / g.count, z: g.sumZ / g.count };
    if (target !== undefined && !g.point) continue;
    const p = g.point ?? {
      x: origin.x + worldCenter.x * pxPerMeter,
      y: origin.y + worldCenter.z * pxPerMeter,
    };
    if (p.y < -height || p.y > screenHeight + height) continue;
    const minScreenX = origin.x + g.minX * pxPerMeter;
    const maxScreenX = origin.x + g.maxX * pxPerMeter;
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
  if (minGapPx === undefined) return out;
  let visible = 0;
  const halfHeight = height / 2;
  const step = height + minGapPx;
  let minY = -Infinity;
  for (const item of out) {
    const y = item.screenY;
    if (y <= -halfHeight || y >= screenHeight + halfHeight || y < minY)
      continue;
    out[visible++] = item;
    minY = y + step;
  }
  out.length = visible;
  return out;
}
