import { MAX_PARAMETRIC_SEATS } from "@itagan/venue-geometry/rows";
import {
  capacity,
  fanCenter,
  placeFan,
  reshapeFan,
  overlapsFan,
  type Block,
} from "@itagan/venue-placement";
import {
  polygonBounds,
  pointerRotation,
  transform,
  type PointXY,
} from "@itagan/venue-geometry";
import { constrainDrag } from "./editor-input";
import { align, type Guide } from "./guides";
import type {
  BendGesture,
  CreateGesture,
  Gesture,
  GesturePose,
  MoveGesture,
  PointerInput,
  ResizeGesture,
  VertexGesture,
} from "./editor";

export function capturePose(b: Block): GesturePose {
  return {
    b,
    x: b.x,
    y: b.y,
    rotation: b.rotation,
    w: b.w,
    h: b.h,
    rows: b.rows,
    cols: b.cols,
    curve: b.curve,
    gap: b.gap,
    fanAngle: b.fanAngle,
    layout: b.layout,
    ...(b.polygon ? { polygon: b.polygon, holes: b.holes } : {}),
  };
}

export function applyBend(
  d: BendGesture,
  p: PointXY,
  dx: number,
  dy: number,
  shiftKey: boolean,
  blocks: Block[],
  chosen: ReadonlySet<string>,
): { tooltip: string; redraw: boolean } {
  const { b, ...start } = d.poses[0];
  const { curve } = start;
  const diff = transform({ x: dx, y: dy }, -b.rotation);
  if (d.grip) {
    try {
      const next = reshapeFan({ ...b, ...start }, d.grip, d.from, p, shiftKey);
      const updates = d.poses.map(({ b: target, ...pose }, i) => {
        if (!i) return next;
        const projected = {
          ...target,
          ...pose,
          rows: next.rows,
          cols: next.cols,
        };
        placeFan(
          projected,
          fanCenter(next),
          pose.rotation + next.rotation - start.rotation,
        );
        return projected;
      });
      const others = blocks.filter((other) => !chosen.has(other.id));
      if (
        updates.some((candidate) =>
          others.some((other) => overlapsFan(candidate, other)),
        )
      ) {
        return { tooltip: "已到相邻看台边界", redraw: false };
      }
      updates.forEach((update, i) => Object.assign(d.poses[i].b, update));
      return {
        tooltip:
          (d.grip === "turn"
            ? "旋转 " + b.rotation.toFixed(1)
            : "扇形 · " + Number((b.fanAngle ?? 90).toFixed(2))) +
          "° · " +
          b.rows +
          " 排 · 首排 " +
          b.cols +
          " 座 · 共 " +
          capacity(b) * updates.length +
          " 座",
        redraw: true,
      };
    } catch (error) {
      return { tooltip: (error as Error).message, redraw: true };
    }
  }
  b.curve = Math.max(-200, Math.min(200, Math.round(curve - diff.y)));
  if (diff.y || b.layout !== undefined) b.layout = b.curve ? "arc" : "linear";
  return { tooltip: "弧深 " + b.curve, redraw: true };
}

/** 返回 `stop: true` 表示本次拖拽应立即结束，不再执行后续分支与重绘。 */
export function applyVertex(
  d: VertexGesture,
  dx: number,
  dy: number,
): { stop: boolean; tooltip: string } {
  const { b, x, y, w, h, polygon, holes } = d.poses[0];
  const direction = b.mirrored ? -1 : 1;
  const vertices = polygon!.map((v) => ({ x: v.x * w, y: v.y * h }));
  const delta = transform({ x: dx, y: dy }, -b.rotation);
  vertices[d.vertex].x += delta.x * direction;
  vertices[d.vertex].y += delta.y;
  const bounds = polygonBounds(vertices);
  if (!bounds) {
    return { stop: true, tooltip: "边线不能交叉，保留最近的有效位置" };
  }
  const shift = transform({ x: bounds.x * direction, y: bounds.y }, b.rotation);
  if (holes)
    b.holes = holes.map((ring) =>
      ring.map((p) => ({
        x: (p.x * w - bounds.x) / bounds.w,
        y: (p.y * h - bounds.y) / bounds.h,
      })),
    );
  Object.assign(b, bounds, { x: x + shift.x, y: y + shift.y });
  return { stop: false, tooltip: "" };
}

export function applyResize(
  d: ResizeGesture,
  dx: number,
  dy: number,
): { stop: boolean; redraw: boolean; tooltip?: string } {
  const { b, w, h, rows, cols, x, y } = d.poses[0];
  const delta = transform({ x: dx, y: dy }, -b.rotation);
  const sx = d.corner.x,
    sy = d.corner.y;
  if (b.kind === "rows") {
    const n = Math.min(
      150,
      Math.max(1, cols + Math.round((delta.x * sx) / b.gap)),
    );
    const r = Math.min(
      100,
      Math.max(1, rows + Math.round((delta.y * sy) / b.step)),
    );
    if (capacity({ ...b, cols: n, rows: r }) > MAX_PARAMETRIC_SEATS) {
      return {
        stop: true,
        redraw: false,
        tooltip: "单组座位超过 15,000，请分区绘制",
      };
    }
    b.cols = n;
    b.rows = r;
    if (b.ellipse) {
      return {
        stop: true,
        redraw: true,
        tooltip: "椭圆 · " + r + " 排 · " + capacity(b) + " 座",
      };
    }
    const tooltip =
      b.layout === "fan"
        ? r + " 排 · 首排 " + n + " 座 · 共 " + capacity(b) + " 座"
        : r + " 排 × " + n + " 座";
    const offset = transform(
      {
        x: ((n - cols) * b.gap * sx) / 2,
        y: ((r - rows) * b.step * sy) / 2,
      },
      b.rotation,
    );
    b.x = x + offset.x;
    b.y = y + offset.y;
    return { stop: false, redraw: false, tooltip };
  }
  if (b.kind === "table" && b.tableShape !== "rect") {
    b.w = Math.min(
      500,
      Math.max(32, Math.round(w + delta.x * sx + delta.y * sy)),
    );
    return { stop: false, redraw: false };
  }
  b.w = Math.min(5000, Math.max(24, Math.round(w + delta.x * sx)));
  b.h = Math.min(5000, Math.max(24, Math.round(h + delta.y * sy)));
  const offset = transform(
    { x: ((b.w - w) * sx) / 2, y: ((b.h - h) * sy) / 2 },
    b.rotation,
  );
  b.x = x + offset.x;
  b.y = y + offset.y;
  return { stop: false, redraw: false };
}

export function applyMove(
  d: MoveGesture,
  dx: number,
  dy: number,
  e: PointerInput,
  ctx: {
    snap: boolean;
    snapping: readonly [
      alignPx: number,
      joinPx: number,
      joinMaxUnits: number,
      joinStartPx: number,
    ];
    scale: number;
    metersPerUnit: number;
    screenAt: (x: number, y: number) => PointXY;
  },
): {
  stop: boolean;
  guides?: Guide[];
  distances?: { x: number; y: number; value: string }[];
  tooltip?: string;
} {
  const [alignPx, joinPx, joinMaxUnits, joinStartPx] = ctx.snapping;
  if (!d.moving || !d.targets) return { stop: false };
  d.last = e;
  const delta = constrainDrag(dx, dy, e.shiftKey);
  let tooltip: string | undefined;
  if (d.join) {
    const { b, x, y, rotation } = d.poses[0];
    const joint =
      ctx.snap &&
      !e.altKey &&
      !delta.axis &&
      Math.hypot(dx, dy) * ctx.scale > joinStartPx
        ? d.join(
            { x: x + dx, y: y + dy },
            Math.min(joinMaxUnits, joinPx / ctx.scale),
          )
        : null;
    tooltip = "";
    if (joint) {
      Object.assign(b, {
        x: joint.x,
        y: joint.y,
        rotation: joint.rotation,
      });
      return {
        stop: true,
        guides: [{ from: joint.from, to: joint.to, seam: true }],
        distances: [],
        tooltip: "已吸附 · " + joint.name + " · Alt 取消拼接",
      };
    }
    b.rotation = rotation;
  }
  const result =
    ctx.snap && !e.altKey && (dx || dy)
      ? align(
          d.moving,
          d.targets,
          { x: delta.x, y: delta.y },
          alignPx / ctx.scale,
          delta.axis,
        )
      : { delta, guides: [] };
  const distances = result.guides.flatMap((g) => {
    if (!g.gap) return [];
    const p = ctx.screenAt((g.from.x + g.to.x) / 2, (g.from.y + g.to.y) / 2);
    return [
      {
        x: p.x,
        y: p.y,
        value: (g.gap * ctx.metersPerUnit).toFixed(2) + " m",
      },
    ];
  });
  for (const { b, x, y } of d.poses) {
    b.x = x + result.delta.x;
    b.y = y + result.delta.y;
  }
  return {
    stop: false,
    guides: result.guides,
    distances,
    ...(tooltip !== undefined ? { tooltip } : {}),
  };
}

export function applyRotate(d: Gesture, p: PointXY, shiftKey: boolean) {
  for (const { b, x, y, rotation } of d.poses) {
    b.rotation =
      -Math.round(
        (pointerRotation(
          { x, z: y, rotationY: (-rotation * Math.PI) / 180 },
          { x: d.from.x, z: d.from.y },
          { x: p.x, z: p.y },
          shiftKey,
        ) *
          1800) /
          Math.PI,
      ) / 10;
  }
}

export function applyDraftShape(
  d: CreateGesture,
  rect: { x: number; y: number; w: number; h: number },
  dx: number,
  dy: number,
  shiftKey: boolean,
  freeRow: boolean,
): string | undefined {
  const b = d.draft;
  b.x = rect.x + rect.w / 2;
  b.y = rect.y + rect.h / 2;
  if (b.kind === "rows" && freeRow) {
    const angle = Math.atan2(dy, dx);
    const degrees = (angle * 180) / Math.PI;
    b.rotation = shiftKey
      ? Math.round(degrees / 15) * 15
      : Math.round(degrees * 10) / 10;
    b.cols = Math.min(150, 1 + Math.round(Math.hypot(dx, dy) / b.gap));
    const center = transform(
      { x: ((b.cols - 1) * b.gap) / 2, y: 0 },
      b.rotation,
    );
    b.x = d.from.x + center.x;
    b.y = d.from.y + center.y;
    return b.cols + " 座 · " + b.rotation + "°";
  }
  if (b.kind === "rows") {
    b.cols = Math.min(150, 1 + Math.floor(rect.w / b.gap));
    b.rows = Math.min(100, 1 + Math.floor(rect.h / b.step));
    if (b.layout === "fan") while (capacity(b) > MAX_PARAMETRIC_SEATS) b.rows--;
    // Snap the opposite edge to the pitch, keeping the pressed seat fixed.
    else if (!b.curve) {
      b.x = d.from.x + (Math.sign(dx) * (b.cols - 1) * b.gap) / 2;
      b.y = d.from.y + (Math.sign(dy) * (b.rows - 1) * b.step) / 2;
    }
    return b.layout === "fan"
      ? b.rows + " 排 · " + b.cols + " 起 · " + capacity(b) + " 座"
      : b.rows + " 排 × " + b.cols + " 座";
  }
  b.w = Math.min(
    b.kind === "table" ? 500 : 5000,
    Math.max(
      38,
      Math.round(b.kind === "table" ? Math.max(rect.w, rect.h) : rect.w),
    ),
  );
  b.h = Math.min(5000, Math.max(24, Math.round(rect.h)));
  return undefined;
}
