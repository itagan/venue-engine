import type { Editor, EditorTransaction } from "@itagan/venue-core";
import type { VenueSpatialFeature } from "@itagan/venue-model";

import {
  local,
  world,
  polygonBounds,
  VenueError,
} from "@itagan/venue-geometry";

import type { PointXZ as Point } from "./space";
/** Derive oriented bounds without rotating the world outline twice. */
export function featurePolygon(
  points: readonly Point[],
  elevation = 0,
  rotation = 0,
) {
  if (points.length < 3 || ![elevation, rotation].every(Number.isFinite))
    return;
  const origin = { x: points[0].x, y: points[0].z, rotation };
  // polygonBounds uses drawing units. Millimetres retain sub-metre details.
  const corners = [];
  const outline = [];
  for (const { x, z } of points) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const q = local(origin, { x, y: z });
    corners.push({ x: q.x * 1000, y: q.y * 1000 });
    outline.push({ x, y: elevation, z });
  }
  const bounds = polygonBounds(corners);
  if (!bounds) return;
  const center = world(origin, { x: bounds.x / 1000, y: bounds.y / 1000 });
  return {
    outline,
    position: { x: center.x, y: elevation, z: center.y },
    width: bounds.w / 1000,
    depth: bounds.h / 1000,
    rotation,
  };
}
export type FeatureToolOptions =
  | {
      mode: "draw";
      create: () => Pick<
        VenueSpatialFeature,
        "id" | "name" | "role" | "style" | "edgeOnly" | "height"
      >;
    }
  | { mode: "move"; id: string }
  | { mode: "resize"; id: string; minSizeMeters?: number }
  | {
      mode: "vertex";
      id: string;
      /** Default pick radius is 10 CSS pixels in createScene. */
      radiusMeters?: number;
      radiusPixels?: number;
    };

/** Optional adapter for createScene().toolkit. Input points and extents use metres.
 * Resize follows the dragged corner in local axes, fixing its opposite corner. */
export function createFeatureTool(editor: Editor, options: FeatureToolOptions) {
  options =
    options.mode === "draw"
      ? { mode: "draw", create: options.create.bind(options) }
      : { ...options };
  const minimum =
    options.mode === "resize" ? (options.minSizeMeters ?? 0.001) : 0.001;
  const pixels = options.mode === "vertex" ? (options.radiusPixels ?? 10) : 10;
  const meters = options.mode === "vertex" ? options.radiusMeters : undefined;
  if (
    !Number.isFinite(minimum) ||
    minimum <= 0 ||
    ![pixels, meters ?? 0].every((n) => Number.isFinite(n) && n >= 0)
  )
    throw new VenueError("INVALID_ARGUMENT", "编辑手柄尺寸无效");
  let tx: EditorTransaction | undefined;
  let vertex = -1;
  let start: Point, initial: VenueSpatialFeature, index: number;
  const current = () => editor.plan.value.features ?? [];
  function cancel() {
    const old = tx;
    tx = undefined;
    old?.cancel();
  }
  function checkPoint(p: Point) {
    if (Number.isFinite(p?.x) && Number.isFinite(p?.z)) return;
    cancel();
    throw new VenueError("INVALID_ARGUMENT", "需要有限的 XZ 米制坐标", {
      reason: "point.xz",
      featureId: options.mode === "draw" ? undefined : options.id,
    });
  }
  function preview(p: Point) {
    if (!tx?.active) return;
    checkPoint(p);
    if (initial.floorId !== editor.area.value.id) {
      cancel();
      return;
    }
    const dx = p.x - start.x,
      dz = p.z - start.z;
    const { position } = initial;
    let { width, depth } = initial;
    let { x, z } = position;
    let outline = initial.outline;
    if (options.mode === "vertex" && outline) {
      if (!dx && !dz) return false;
      const next = featurePolygon(
        outline.map((v, i) =>
          i === vertex ? { x: v.x + dx, z: v.z + dz } : v,
        ),
        position.y,
        initial.rotation,
      );
      if (!next) return false;
      ({ width, depth, outline } = next);
      ({ x, z } = next.position);
    } else if (options.mode === "draw") {
      width = Math.abs(dx);
      depth = Math.abs(dz);
      x += dx / 2;
      z += dz / 2;
      if (!width || !depth) return;
    } else if (options.mode === "move") {
      x += dx;
      z += dz;
      outline = outline?.map((v) => ({ ...v, x: v.x + dx, z: v.z + dz }));
    } else {
      const a = (initial.rotation * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a);
      const sx = (start.x - x) * c + (start.z - z) * s < 0 ? -1 : 1;
      const sz = (start.z - z) * c - (start.x - x) * s < 0 ? -1 : 1;
      const du = Math.max(minimum - width, sx * (dx * c + dz * s));
      const dv = Math.max(minimum - depth, sz * (dz * c - dx * s));
      width += du;
      depth += dv;
      x += (sx * du * c - sz * dv * s) / 2;
      z += (sx * du * s + sz * dv * c) / 2;
      if (outline) {
        const rotation = initial.rotation;
        outline = outline.map((v) => {
          const q = local(
            { x: position.x, y: position.z, rotation },
            { x: v.x, y: v.z },
          );
          const n = world(
            { x, y: z, rotation },
            {
              x: (q.x * width) / initial.width,
              y: (q.y * depth) / initial.depth,
            },
          );
          return { ...v, x: n.x, z: n.y };
        });
      }
    }
    tx.preview(() => {
      const list = current().slice();
      list[index] = {
        ...initial,
        ...(outline && { outline }),
        position: { ...position, x, z },
        width,
        depth,
      };
      editor.plan.value.features = list;
    });
  }
  return {
    handles() {
      if (options.mode === "vertex")
        return current()
          .find(
            (f) =>
              f.floorId === editor.area.value.id &&
              f.id === options.id &&
              !f.locked,
          )
          ?.outline?.map((v) => ({ ...v }));
    },
    start(point: Point & { metersPerPixel?: number }) {
      cancel();
      checkPoint(point);
      const floor = editor.area.value;
      const list = current();
      if (options.mode === "draw") {
        const seed = options.create();
        if (list.some((f) => f.id === seed.id)) return;
        initial = {
          ...seed,
          ...(seed.style && { style: { ...seed.style } }),
          floorId: floor.id,
          position: { x: point.x, y: floor.elevation, z: point.z },
          width: 0,
          depth: 0,
          rotation: 0,
        };
        index = list.length;
      } else {
        index = list.findIndex(
          (f) => f.id === options.id && f.floorId === floor.id && !f.locked,
        );
        if (index < 0) return;
        initial = list[index];
        if (options.mode === "vertex") {
          let best = meters ?? (point.metersPerPixel ?? 0.025) * pixels;
          vertex = -1;
          initial.outline?.forEach((v, i) => {
            const d = Math.hypot(point.x - v.x, point.z - v.z);
            if (d <= best) {
              vertex = i;
              best = d;
            }
          });
          if (vertex < 0) return;
        }
      }
      start = { x: point.x, z: point.z };
      tx = editor.beginTransaction("feature:" + options.mode);
    },
    move(point: Point) {
      preview(point);
    },
    end(point: Point) {
      if (!tx?.active) return;
      checkPoint(point);
      if (
        options.mode === "draw" &&
        (point.x === start.x || point.z === start.z)
      ) {
        cancel();
        return;
      }
      if (preview(point) === false) return cancel();
      tx?.commit();
      tx = undefined;
    },
    cancel,
    dispose: cancel,
  };
}
