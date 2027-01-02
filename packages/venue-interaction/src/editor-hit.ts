import {
  fanControls,
  fanTips,
  type FanGrip,
  type Shape,
  type Seat,
  type Block,
} from "@itagan/venue-placement";
import {
  insidePolygon,
  polygonHolePoints,
  local,
  polygonPoints,
  type PointXY,
} from "@itagan/venue-geometry";
import type { HitResult, InteractionHost } from "./editor";

export type HitContext = {
  shapes: Shape[];
  chosen: ReadonlySet<string>;
  selected: Block[];
  ringSelection: unknown;
  tool: InteractionHost["tool"]["value"];
  scale: number;
  seatAt: (o: Shape, q: PointXY) => Seat | undefined;
};

export function hitTest(p: PointXY, ctx: HitContext): HitResult | undefined {
  const stack = [...ctx.shapes].reverse();
  // Handles stay reachable even where two groups overlap.
  for (const o of stack) {
    if (o.geometryLocked || o.b.locked || !ctx.chosen.has(o.b.id)) continue;
    const q = local(o.b, p);
    if (o.b.ellipse) {
      if (
        Math.hypot(q.x, q.y - (o.b.rows - 1) * o.b.step - 14 / ctx.scale) <
        10 / ctx.scale
      )
        return { o, corner: { x: 0, y: 1 } };
      if (Math.hypot(q.x, q.y + 26 / ctx.scale) < 10 / ctx.scale)
        return { o, rotate: true };
      continue;
    }
    if (o.b.layout === "fan") {
      if (
        ctx.tool === "select" &&
        (ctx.chosen.size === 1 ||
          (ctx.ringSelection &&
            ctx.selected[0] === o.b &&
            !ctx.shapes.some(
              (s) => ctx.chosen.has(s.b.id) && (s.geometryLocked || s.b.locked),
            )))
      ) {
        const controls = fanControls(o.b, 1 / ctx.scale);
        const grip = (Object.keys(controls) as FanGrip[]).find(
          (k) =>
            (ctx.chosen.size === 1 || (k !== "left" && k !== "right")) &&
            Math.hypot(q.x - controls[k].x, q.y - controls[k].y) <
              10 / ctx.scale,
        );
        if (grip) return { o, grip, bend: true };
      }
      continue;
    }
    if (
      o.handle &&
      Math.hypot(q.x - o.handle.x, q.y - o.handle.y) <
        Math.max(10, 9 / ctx.scale)
    )
      return { o, bend: true };
    const vertex = polygonPoints(o.b)?.findIndex(
      (v) => Math.hypot(v.x - q.x, v.y - q.y) < 8 / ctx.scale,
    );
    if (vertex !== undefined && vertex >= 0) return { o, vertex };
    if (Math.hypot(q.x, q.y - o.cy + o.h / 2 + 19) < 10)
      return { o, rotate: true };
    if (
      !o.b.path &&
      !o.b.boundaryId &&
      Math.abs(Math.abs(q.x) - o.w / 2) < 7 &&
      Math.abs(Math.abs(q.y - o.cy) - o.h / 2) < 7
    )
      return { o, corner: { x: Math.sign(q.x), y: Math.sign(q.y - o.cy) } };
  }
  for (const o of stack) {
    const q = local(o.b, p);
    if (Math.abs(q.x) > o.w / 2 || Math.abs(q.y - o.cy) > o.h / 2) continue;
    const polygon = polygonPoints(o.b);
    if (polygon && !insidePolygon(polygon, q, polygonHolePoints(o.b))) continue;
    const seat = ctx.seatAt(o, q);
    if (!seat && o.clipped) continue;
    if (
      !seat &&
      (o.b.layout === "fan" || o.b.ellipse) &&
      o.list.length &&
      !o.list.some(
        (s) =>
          Math.hypot(s.x - q.x, s.y - q.y) < Math.max(o.b.gap, o.b.step) * 0.8,
      )
    )
      continue;
    if ((ctx.tool !== "seat" && ctx.tool !== "brush") || seat)
      return { o, seat, rotate: false };
  }
}

export type HoverFeedbackContext = {
  bands: { id: string; name: string }[];
  tool: InteractionHost["tool"]["value"];
  preview: boolean;
  space: boolean;
  seatMove: boolean;
};

export function hoverFeedback(
  h: HitResult | undefined,
  ctx: HoverFeedbackContext,
): { tip: string; cursor: string } {
  if (
    h?.o.geometryLocked &&
    ctx.tool === "select" &&
    !ctx.preview &&
    !ctx.space
  )
    return { tip: "对象几何已锁定", cursor: "pointer" };
  const s = h?.seat;
  const tip = h?.grip
    ? fanTips[h.grip]
    : s && h
      ? [
          h.o.b.section || h.o.b.name,
          (s.row ? s.row + " 排 " : "") + s.num + " 座",
          ctx.bands.find((v) => v.id === s.band)?.name,
          s.companion ? "陪同座位" : s.accessible ? "轮椅位" : "",
          s.note,
        ]
          .filter(Boolean)
          .join(" · ")
      : "";
  const cursor =
    ctx.preview || ctx.space || ctx.tool === "pan"
      ? "grab"
      : s && ctx.tool === "seat" && ctx.seatMove
        ? "move"
        : ctx.tool !== "select"
          ? "crosshair"
          : h?.grip
            ? "grab"
            : h?.bend
              ? "ns-resize"
              : h?.vertex !== undefined
                ? "crosshair"
                : h?.corner
                  ? h.corner.x === h.corner.y
                    ? "nwse-resize"
                    : "nesw-resize"
                  : h?.rotate
                    ? "crosshair"
                    : h
                      ? "move"
                      : "default";
  return { tip, cursor };
}
