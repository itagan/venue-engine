import { Color, type Graphics } from "pixi.js";
import { world, type PointXY } from "@itagan/venue-geometry";
import { VenueError } from "@itagan/venue-model/viewer";

/** 样式字段：颜色为 CSS 颜色串，线宽/虚线单位为屏幕 CSS 像素。 */
export interface ObjectPreviewStyle {
  /** 仅在该楼层显示；省略时在所有楼层显示。不匹配当前楼层的图形会被静默跳过（不抛错）。 */
  floorId?: string;
  /** 填充色，默认 `#156bea`。传 `null` 表示不填充。 */
  fill?: string | null;
  /** 填充不透明度 0–1，默认 0.18。 */
  fillAlpha?: number;
  /** 描边色，默认同填充色。传 `null` 表示不描边。 */
  stroke?: string | null;
  /** 描边宽度（px），默认 1.5。 */
  strokeWidth?: number;
  /** 描边不透明度 0–1，默认 0.9。 */
  strokeAlpha?: number;
  /** 虚线描边：`true` 使用 `[6, 4]`，或显式 `[dash, gap]`（px）。默认实线。 */
  dash?: boolean | readonly [number, number];
}

/**
 * 通用只读幽灵轮廓。所有坐标均为世界米制（XZ 平面），`rotation` 为顺时针角度。
 * 预览层不可拾取，也不会修改 snapshot 或命令历史。
 */
export type ObjectPreviewShape = ObjectPreviewStyle &
  (
    | {
        kind: "rect";
        /** 中心点。 */
        x: number;
        z: number;
        width: number;
        depth: number;
        rotation?: number;
      }
    | { kind: "circle"; x: number; z: number; radius: number }
    | { kind: "polygon"; points: readonly { x: number; z: number }[] }
  );

const DEFAULT_COLOR = "#156bea";
const CIRCLE_SEGMENTS = 48;

function fail(message: string): never {
  throw new VenueError("INVALID_ARGUMENT", message);
}

const finite = (...v: unknown[]) =>
  v.every((n) => typeof n === "number" && Number.isFinite(n));
const unit = (v: unknown) =>
  v === undefined || (finite(v) && (v as number) >= 0 && (v as number) <= 1);
function colorLike(v: string) {
  try {
    new Color(v);
    return true;
  } catch {
    return false;
  }
}
const color = (v: unknown) =>
  v === undefined || v === null || (typeof v === "string" && colorLike(v));

/** Validate and deep-copy host input. Nothing is stored when any item is invalid. */
export function normalizePreviewShapes(
  shapes: readonly ObjectPreviewShape[],
): ObjectPreviewShape[] {
  if (!Array.isArray(shapes)) fail("预览图形必须是数组");
  return shapes.map((s) => {
    if (
      !s ||
      typeof s !== "object" ||
      !color(s.fill) ||
      !color(s.stroke) ||
      !unit(s.fillAlpha) ||
      !unit(s.strokeAlpha) ||
      (s.strokeWidth !== undefined &&
        (!finite(s.strokeWidth) || s.strokeWidth < 0)) ||
      (s.floorId !== undefined && typeof s.floorId !== "string") ||
      (s.dash !== undefined &&
        typeof s.dash !== "boolean" &&
        (!Array.isArray(s.dash) ||
          s.dash.length !== 2 ||
          !finite(...s.dash) ||
          s.dash[0] <= 0 ||
          s.dash[1] < 0))
    )
      fail("预览图形样式无效");
    const style: ObjectPreviewStyle = {
      floorId: s.floorId,
      fill: s.fill,
      fillAlpha: s.fillAlpha,
      stroke: s.stroke,
      strokeWidth: s.strokeWidth,
      strokeAlpha: s.strokeAlpha,
      dash: Array.isArray(s.dash)
        ? ([s.dash[0], s.dash[1]] as const)
        : (s.dash as boolean | undefined),
    };
    if (s.kind === "rect") {
      if (
        !finite(s.x, s.z, s.width, s.depth, s.rotation ?? 0) ||
        s.width < 0 ||
        s.depth < 0
      )
        fail("预览矩形无效");
      return {
        ...style,
        kind: "rect",
        x: s.x,
        z: s.z,
        width: s.width,
        depth: s.depth,
        rotation: s.rotation,
      };
    }
    if (s.kind === "circle") {
      if (!finite(s.x, s.z, s.radius) || s.radius < 0) fail("预览圆形无效");
      return { ...style, kind: "circle", x: s.x, z: s.z, radius: s.radius };
    }
    if (s.kind === "polygon") {
      if (
        !Array.isArray(s.points) ||
        s.points.length < 3 ||
        s.points.some((p: { x: number; z: number }) => !p || !finite(p.x, p.z))
      )
        fail("预览多边形至少需要三个有效顶点");
      return {
        ...style,
        kind: "polygon",
        points: s.points.map((p: { x: number; z: number }) => ({
          x: p.x,
          z: p.z,
        })),
      };
    }
    return fail("未知的预览图形类型");
  });
}

/** Closed ring in drawing units. */
function ring(s: ObjectPreviewShape, scale: number): PointXY[] {
  if (s.kind === "polygon")
    return s.points.map((p) => ({ x: p.x / scale, y: p.z / scale }));
  if (s.kind === "circle") {
    const r = s.radius / scale;
    return Array.from({ length: CIRCLE_SEGMENTS }, (_, i) => {
      const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
      return {
        x: s.x / scale + Math.cos(a) * r,
        y: s.z / scale + Math.sin(a) * r,
      };
    });
  }
  const o = { x: s.x / scale, y: s.z / scale, rotation: s.rotation ?? 0 };
  const w = s.width / scale / 2,
    h = s.depth / scale / 2;
  return [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ].map(([x, y]) => world(o, { x, y }));
}

function dashed(
  g: Graphics,
  points: readonly PointXY[],
  dash: number,
  gap: number,
) {
  // Walk the closed outline and restart the pen at every dash boundary.
  let draw = true,
    left = dash;
  const n = points.length;
  g.moveTo(points[0].x, points[0].y);
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % n];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    let at = 0;
    while (at < length) {
      const step = Math.min(left, length - at);
      at += step;
      left -= step;
      const x = a.x + ((b.x - a.x) * at) / length,
        y = a.y + ((b.y - a.y) * at) / length;
      if (draw) g.lineTo(x, y);
      else g.moveTo(x, y);
      if (left <= 1e-9) {
        draw = !draw;
        left = draw ? dash : gap;
        if (!draw && gap === 0) {
          draw = true;
          left = dash;
        }
      }
    }
  }
}

/** Read-only ghost outlines drawn above entities and below selection handles. */
export function createObjectPreview(layer: Graphics) {
  layer.eventMode = "none";
  let shapes: ObjectPreviewShape[] = [];
  let dirty = false;
  let version = 0;
  let lastKey = "";
  return {
    /** Replace all ghosts. Invalid input throws and keeps the previous set. */
    set(next: readonly ObjectPreviewShape[]) {
      shapes = normalizePreviewShapes(next);
      version++;
      dirty = true;
    },
    get size() {
      return shapes.length;
    },
    draw(floorId: string, scale: number, zoom: number) {
      if (!shapes.length) {
        if (dirty) layer.clear();
        dirty = false;
        lastKey = "";
        return;
      }
      const key = `${version}|${floorId}|${scale}|${zoom}`;
      if (!dirty && key === lastKey) return;
      dirty = false;
      lastKey = key;
      layer.clear();
      for (const s of shapes) {
        if (s.floorId !== undefined && s.floorId !== floorId) continue;
        const points = ring(s, scale);
        if (points.length < 3) continue;
        const base = s.fill === undefined ? DEFAULT_COLOR : s.fill;
        const line =
          s.stroke === undefined ? (base ?? DEFAULT_COLOR) : s.stroke;
        if (base !== null)
          layer.poly(points).fill({ color: base, alpha: s.fillAlpha ?? 0.18 });
        const width = (s.strokeWidth ?? 1.5) / zoom;
        if (line === null || width <= 0) continue;
        const style = { color: line, alpha: s.strokeAlpha ?? 0.9, width };
        if (!s.dash) {
          layer.poly(points).stroke(style);
          continue;
        }
        const [dash, gap] = Array.isArray(s.dash) ? s.dash : [6, 4];
        dashed(layer, points, dash / zoom, gap / zoom);
        layer.stroke(style);
      }
    },
    clear() {
      shapes = [];
      version++;
      dirty = false;
      lastKey = "";
      layer.clear();
    },
  };
}
