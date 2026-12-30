import type { Editor, EditorTransaction } from "@itagan/venue-core";
import type { VenueSpatialFeature } from "@itagan/venue-model";

type Point = { x: number; z: number };
export type FeatureToolOptions =
  | {
      mode: "draw";
      create: () => Pick<
        VenueSpatialFeature,
        "id" | "name" | "role" | "style" | "edgeOnly" | "height"
      >;
    }
  | { mode: "move" | "resize"; id: string };

/** Optional adapter for createScene().toolkit. Input points and extents use metres.
 * Resize follows the dragged corner in local axes, fixing its opposite corner. */
export function createFeatureTool(editor: Editor, options: FeatureToolOptions) {
  let tx: EditorTransaction | undefined;
  let start: Point, initial: VenueSpatialFeature, index: number;
  const current = () => editor.plan.value.features ?? [];
  function cancel() {
    const old = tx;
    tx = undefined;
    old?.cancel();
  }
  function move(p: Point) {
    if (!tx?.active) return;
    if (initial.floorId !== editor.area.value.id) {
      cancel();
      return;
    }
    const dx = p.x - start.x,
      dz = p.z - start.z;
    const { position } = initial;
    let { width, depth } = initial;
    let { x, z } = position;
    if (options.mode === "draw") {
      width = Math.abs(dx);
      depth = Math.abs(dz);
      x += dx / 2;
      z += dz / 2;
      if (!width || !depth) return;
    } else if (options.mode === "move") {
      x += dx;
      z += dz;
    } else {
      const a = (initial.rotation * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a);
      const sx = (start.x - x) * c + (start.z - z) * s < 0 ? -1 : 1;
      const sz = (start.z - z) * c - (start.x - x) * s < 0 ? -1 : 1;
      const du = Math.max(0.001 - width, sx * (dx * c + dz * s));
      const dv = Math.max(0.001 - depth, sz * (dz * c - dx * s));
      width += du;
      depth += dv;
      x += (sx * du * c - sz * dv * s) / 2;
      z += (sx * du * s + sz * dv * c) / 2;
    }
    tx.preview(() => {
      const list = current().slice();
      list[index] = {
        ...initial,
        position: { ...position, x, z },
        width,
        depth,
      };
      editor.plan.value.features = list;
    });
  }
  return {
    start(point: Point) {
      cancel();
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
      }
      start = point;
      tx = editor.beginTransaction("feature:" + options.mode);
    },
    move,
    end(point: Point) {
      if (!tx?.active) return;
      if (
        options.mode === "draw" &&
        (point.x === start.x || point.z === start.z)
      ) {
        cancel();
        return;
      }
      move(point);
      tx?.commit();
      tx = undefined;
    },
    cancel,
    dispose: cancel,
  };
}
