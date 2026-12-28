import type { Graphics } from "pixi.js";
import { world, type PointXY } from "@itagan/venue-geometry";
import { objectHandle, type EditObject } from "@itagan/venue-interaction";

export interface ObjectOverlayContext {
  ids: readonly string[];
  chosen: ReadonlySet<string>;
  projected: ReadonlyMap<
    string,
    { id: string; x: number; y: number; rotation: number }
  >;
  byId: ReadonlyMap<string, EditObject>;
  zoom: number;
  marquee?: { x: number; y: number; w: number; h: number };
  guides?: readonly { from: PointXY; to: PointXY; gap?: number }[];
  showGuides: boolean;
}

/** Draws object selection frames, rotation handle, marquee box, and alignment guides. */
export function drawObjectSelectionOverlay(
  overlay: Graphics,
  ctx: ObjectOverlayContext,
) {
  overlay.clear();
  const stroke = { color: 0x156bea, width: 1.8 / ctx.zoom };
  for (const id of ctx.chosen) {
    const b = ctx.projected.get(id);
    if (!b) continue;
    const base = ctx.byId.get(b.id)!;
    const o = { ...base, x: b.x, y: b.y, rotation: b.rotation };
    const w = o.w / 2,
      h = o.h / 2,
      cy = o.cy ?? 0;
    const corners = [
      [-w, -h],
      [w, -h],
      [w, h],
      [-w, h],
    ].map(([x, y]) => world(o, { x, y: y + cy }));
    overlay
      .poly(corners)
      .stroke({ ...stroke, color: base.locked ? 0xb7791f : stroke.color });
    if (ctx.ids[0] === o.id && !ctx.ids.some((i) => ctx.byId.get(i)?.locked)) {
      const edge = world(o, { x: 0, y: cy - h }),
        p = objectHandle(o, ctx.zoom);
      overlay.moveTo(edge.x, edge.y).lineTo(p.x, p.y).stroke(stroke);
      overlay
        .circle(p.x, p.y, 7 / ctx.zoom)
        .fill(0xffffff)
        .stroke(stroke);
    }
  }
  const rect = ctx.marquee;
  if (rect)
    overlay
      .rect(rect.x, rect.y, rect.w, rect.h)
      .fill({ color: stroke.color, alpha: 0.1 })
      .stroke(stroke);
  if (ctx.showGuides)
    for (const { from, to, gap } of ctx.guides ?? [])
      if (gap === undefined)
        overlay
          .moveTo(from.x, from.y)
          .lineTo(to.x, to.y)
          .stroke({ color: 0xe05280, width: 1.5 / ctx.zoom });
}
