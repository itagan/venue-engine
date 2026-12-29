import { Container } from "pixi.js";
import { VenueError } from "@itagan/venue-model/viewer";
import type { MarkerViewport } from "@itagan/venue-model/markers";

const slots = [
  "underlay",
  "grid",
  "room",
  "features",
  "venue",
  "routes",
  "custom",
  "overlays",
] as const;
type Slot = (typeof slots)[number];
export type LayerVisibility = Partial<Record<Exclude<Slot, "venue">, boolean>>;
export interface WorldLayerFrame extends MarkerViewport {
  /** Metres represented by one drawing unit. */
  readonly metersPerUnit: number;
  /** Convert world metres to drawing coordinates inside the layer container. */
  toDraw(xMeters: number, zMeters: number): { x: number; y: number };
  /** Convert a desired CSS-pixel stroke width to drawing units. */
  worldStrokeWidth(cssPixels: number): number;
}
export interface WorldLayerOptions {
  before?: Slot;
  visible?: boolean;
  /** World coordinates. The host owns external textures, the viewer owns the container. */
  draw?: (layer: Container, frame: Readonly<WorldLayerFrame>) => void;
}
type Entry = {
  id: string;
  nodes: Container[];
  draw?: WorldLayerOptions["draw"];
  dirty: boolean;
};

export function validateLayers(config: LayerVisibility) {
  if (
    !config ||
    typeof config !== "object" ||
    Array.isArray(config) ||
    Object.entries(config).some(
      ([k, v]) =>
        !slots.includes(k as Slot) || k === "venue" || typeof v !== "boolean",
    )
  )
    throw new VenueError("INVALID_ARGUMENT", "图层配置无效");
}

/** Keep LOD representations in one indivisible slot. Screen UI is outside the world stack. */
export function createViewerLayers(
  nodes: Record<Slot, Container[]>,
  visibility: LayerVisibility,
  redraw: () => void,
  metersPerUnit: number,
) {
  validateLayers(visibility);
  let parent: Container | undefined;
  const stack: Entry[] = slots.map((id) => ({
    id,
    nodes: nodes[id],
    dirty: true,
  }));
  let disposed = false;
  let previous: MarkerViewport | undefined;
  const toDraw: WorldLayerFrame["toDraw"] = (x, z) => ({
    x: x / metersPerUnit,
    y: z / metersPerUnit,
  });
  function requireActive() {
    if (disposed) throw new VenueError("DISPOSED", "图层已释放");
  }
  function visible(id: string, show: boolean) {
    requireActive();
    const entry = stack.find((e) => e.id === id);
    if (!entry || id === "venue" || typeof show !== "boolean")
      throw new VenueError("INVALID_ARGUMENT", "图层不可切换");
    if (!entry.nodes.length || entry.nodes[0].renderable === show) return;
    for (const node of entry.nodes) node.renderable = show;
    entry.dirty = true;
    redraw();
  }
  for (const [id, value] of Object.entries(visibility)) visible(id, value);
  function attach(view: Container) {
    parent = view;
    for (const entry of stack)
      for (const node of entry.nodes) view.addChild(node);
  }
  function registerLayer(id: string, options: WorldLayerOptions = {}) {
    requireActive();
    const before = options.before ?? "overlays";
    const index = stack.findIndex((e) => e.id === before);
    if (
      typeof id !== "string" ||
      !id.trim() ||
      stack.some((e) => e.id === id) ||
      !slots.includes(before) ||
      (options.visible !== undefined && typeof options.visible !== "boolean") ||
      (options.draw !== undefined && typeof options.draw !== "function")
    )
      throw new VenueError("INVALID_ARGUMENT", "图层注册参数无效");
    const container = new Container();
    container.eventMode = "none";
    container.renderable = options.visible ?? true;
    const entry: Entry = {
      id,
      nodes: [container],
      draw: options.draw,
      dirty: true,
    };
    stack.splice(index, 0, entry);
    if (parent) {
      const next = stack.slice(index + 1).find((e) => e.nodes.length)!;
      parent.addChildAt(container, parent.getChildIndex(next.nodes[0]));
    }
    redraw();
    return {
      container,
      invalidate() {
        if (!stack.includes(entry)) return;
        entry.dirty = true;
        if (container.renderable) redraw();
      },
      dispose() {
        const i = stack.indexOf(entry);
        if (i < 0) return;
        stack.splice(i, 1);
        container.destroy({ children: true });
        redraw();
      },
    };
  }
  return {
    attach,
    api: {
      registerLayer,
      setLayerVisible: visible,
      layerOrder: () => stack.map((e) => e.id),
    },
    invalidate() {
      previous = undefined;
    },
    draw(frame: MarkerViewport) {
      if (stack.length === slots.length) return;
      const changed =
        !previous ||
        previous.floorId !== frame.floorId ||
        previous.scale !== frame.scale ||
        previous.originX !== frame.originX ||
        previous.originY !== frame.originY ||
        previous.width !== frame.width ||
        previous.height !== frame.height;
      previous = frame;
      let worldStrokeWidth: WorldLayerFrame["worldStrokeWidth"] | undefined;
      for (const entry of stack.slice()) {
        if (
          entry.draw &&
          (entry.dirty || changed) &&
          !entry.nodes[0].destroyed &&
          entry.nodes[0].renderable
        ) {
          entry.dirty = false;
          try {
            worldStrokeWidth ??= (px) => px / frame.scale;
            entry.draw(entry.nodes[0], {
              ...frame,
              metersPerUnit,
              toDraw,
              worldStrokeWidth,
            });
          } catch (error) {
            entry.dirty = true;
            previous = undefined;
            throw error;
          }
        }
      }
    },
    destroy() {
      disposed = true;
      if (!parent)
        for (const e of stack)
          for (const n of e.nodes)
            if (!n.destroyed) n.destroy({ children: true });
      stack.length = 0;
      parent = undefined;
    },
  };
}
