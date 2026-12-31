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
  space?: "world";
  position?: never;
  before?: Slot;
  visible?: boolean;
  /** World coordinates. The host owns external textures, the viewer owns the container. */
  draw?: (layer: Container, frame: Readonly<WorldLayerFrame>) => void;
}
/** CSS pixels relative to the canvas, independent of camera and pixel ratio. */
export type ScreenLayerFrame = Pick<
  MarkerViewport,
  "floorId" | "width" | "height"
>;
export interface ScreenLayerOptions {
  space: "screen";
  position?: "background" | "foreground";
  before?: never;
  visible?: boolean;
  draw?: (layer: Container, frame: Readonly<ScreenLayerFrame>) => void;
}
export type LayerOptions = WorldLayerOptions | ScreenLayerOptions;
export interface LayerHandle {
  readonly container: Container;
  invalidate(): void;
  dispose(): void;
}
/** Keep contextual typing for legacy calls with only a draw callback. */
export interface RegisterLayer {
  (id: string, options?: WorldLayerOptions): LayerHandle;
  (id: string, options: ScreenLayerOptions): LayerHandle;
  (id: string, options: LayerOptions): LayerHandle;
}
type Entry = {
  id: string;
  nodes: Container[];
  dirty: boolean;
} & (
  | { screen?: undefined; draw?: WorldLayerOptions["draw"] }
  | {
      screen: NonNullable<ScreenLayerOptions["position"]>;
      draw?: ScreenLayerOptions["draw"];
    }
);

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
export function createSceneLayers(
  nodes: Partial<Record<Slot, Container[]>>,
  visibility: LayerVisibility,
  redraw: () => void,
  getUnits: () => number,
  report?: (error: unknown) => void,
) {
  validateLayers(visibility);
  let parent: Container | undefined;
  let foregroundEnd: Container | undefined;
  let custom: Entry[] = [];
  const stack: Entry[] = slots.map((id) => ({
    id,
    nodes: nodes[id] ?? [],
    dirty: true,
  }));
  let disposed = false;
  let lastFloor: string | undefined,
    lastWidth = 0,
    lastHeight = 0,
    lastScale = 0,
    lastX = 0,
    lastY = 0;
  let units = 0;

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
  // The stage already contains the camera followed by optional system UI.
  // Insert each host plane before its fixed boundary, retaining registration order.
  function insert(entry: Entry, index: number) {
    if (!parent) return;
    const target = entry.screen ? parent.parent! : parent;
    const anchor =
      entry.screen === "background"
        ? parent
        : entry.screen
          ? foregroundEnd
          : stack.slice(index + 1).find((e) => !e.screen && e.nodes.length)
              ?.nodes[0];
    if (anchor) target.addChildAt(entry.nodes[0], target.getChildIndex(anchor));
    else target.addChild(entry.nodes[0]);
  }
  function attach(view: Container) {
    parent = view;
    const stage = view.parent!;
    foregroundEnd = stage.children[stage.getChildIndex(view) + 1];
    stack.forEach((entry, index) => {
      if (entry.screen) insert(entry, index);
      else for (const node of entry.nodes) view.addChild(node);
    });
  }
  // Snapshot only at registration/removal. A draw can safely remove a later layer.
  function update() {
    custom = stack.filter((e) => !!e.draw);
    redraw();
  }
  const registerLayer: RegisterLayer = (
    id: string,
    options: LayerOptions = {},
  ) => {
    requireActive();
    const {
      space = "world",
      before,
      position,
      visible = true,
      draw,
    } = options ?? {};
    const screen = space === "screen";
    if (
      !options ||
      typeof options !== "object" ||
      Array.isArray(options) ||
      typeof id !== "string" ||
      !id.trim() ||
      stack.some((e) => e.id === id) ||
      (screen
        ? before !== undefined ||
          (position !== undefined &&
            position !== "background" &&
            position !== "foreground")
        : space !== "world" ||
          position !== undefined ||
          (before !== undefined && !slots.includes(before))) ||
      typeof visible !== "boolean" ||
      (draw !== undefined && typeof draw !== "function")
    )
      throw new VenueError("INVALID_ARGUMENT", "图层注册参数无效");
    const index = screen
      ? position === "background"
        ? stack.findIndex((e) => e.id === "underlay")
        : stack.length
      : stack.findIndex((e) => e.id === (before ?? "overlays"));
    const container = new Container();
    container.eventMode = "none";
    container.renderable = visible;
    const entry: Entry = {
      id,
      nodes: [container],
      ...(options.space === "screen"
        ? { draw: options.draw, screen: position ?? "foreground" }
        : { draw: options.draw }),
      dirty: true,
    };
    stack.splice(index, 0, entry);
    insert(entry, index);
    update();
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
        update();
      },
    };
  };
  return {
    attach,
    api: {
      registerLayer,
      setLayerVisible: visible,
      layerOrder: () => stack.map((e) => e.id),
    },
    invalidate() {
      lastFloor = undefined;
    },
    draw(
      floorId: string,
      { width, height }: { width: number; height: number },
    ) {
      if (!custom.length || !parent) return;
      // Keep scalar state only. Static screen layers allocate no frames on pan.
      const { x: originX, y: originY } = parent,
        scale = parent.scale.x;
      const resized =
        lastFloor !== floorId || lastWidth !== width || lastHeight !== height;
      const metersPerUnit = getUnits();
      const changed =
        resized ||
        units !== metersPerUnit ||
        scale !== lastScale ||
        originX !== lastX ||
        originY !== lastY;
      lastFloor = floorId;
      lastWidth = width;
      lastHeight = height;
      units = metersPerUnit;
      lastScale = scale;
      lastX = originX;
      lastY = originY;
      for (const entry of custom) {
        const node = entry.nodes[0];
        if (
          !entry.draw ||
          !(entry.dirty || (entry.screen ? resized : changed)) ||
          node.destroyed ||
          !node.renderable
        )
          continue;
        entry.dirty = false;
        try {
          if (entry.screen)
            entry.draw(node, {
              floorId,
              width,
              height,
            });
          else
            entry.draw(node, {
              floorId,
              width,
              height,
              originX,
              originY,
              scale,
              metersPerUnit,
              toDraw: (x, z) => ({
                x: x / metersPerUnit,
                y: z / metersPerUnit,
              }),
              worldStrokeWidth: (px) => px / scale,
            });
        } catch (error) {
          entry.dirty = true;
          report?.(error);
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
      custom = [];
      parent = foregroundEnd = undefined;
    },
  };
}
