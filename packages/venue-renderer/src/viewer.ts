import { bindPointers } from "./pointers";
import { Application, Container, Graphics, Text } from "pixi.js";
import { CameraContainer } from "./camera";
import { createViewer } from "@ep/venue-model/viewer";
import {
  createSeatStateStore,
  type SeatVisualState,
} from "@ep/venue-model/seat-state";
import {
  createSeatLookup,
  createSpatialIndex,
  inside,
  local,
  polygonPoints,
  world,
  type SpatialIndex,
} from "@ep/venue-geometry";
import type { VenueDocument } from "@ep/venue-model";
export type {
  VenueDocument,
  VenueSeat,
  VenueEntity,
} from "@ep/venue-model";
export type { SeatVisualState } from "@ep/venue-model/seat-state";
import type { DrawShape, Palette } from "./shape";
import { projectDocument } from "./project";
import { createLayer, fitScene } from "./layer";
import { createOverview } from "./overview";

export interface ViewerViewportState {
  /** 相对适屏倍率的百分比（100 = 适屏） */
  zoom: number;
  /** 原始视口缩放比例 */
  scale: number;
  /** 视口中心世界坐标（米） */
  center: { x: number; z: number };
}

export interface FocusEntityOptions {
  /** 适屏四周留白像素，默认 48 */
  padding?: number;
  /** 最大缩放比例上限，默认 2.8 */
  maxZoom?: number;
}

/**
 * 轻量座位覆盖层：在不修改 VenueDocument 或占用 styleId 的前提下，
 * 按 seatId 附加外圈高亮、角标圆点与短文本标签（如姓名、票价、分组标记）。
 */
export interface SeatOverlay {
  /** 短标签文本（放大后显示） */
  label?: string;
  /** 标签文字颜色，默认 #17314d */
  labelColor?: string;
  /** 外圈高亮描边颜色 */
  ringColor?: string;
  /** 右上角角标圆点颜色 */
  badgeColor?: string;
}

type EntityRef = {
  floorId: string;
  index: number;
  shape: DrawShape;
};

function shapeWorldBounds(shape: DrawShape) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const x of [-shape.w / 2, shape.w / 2]) {
    for (const y of [shape.cy - shape.h / 2, shape.cy + shape.h / 2]) {
      const p = world(shape.b, { x, y });
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

// This adapter has no editing tools, command history or document mutation API.
export function createPixiViewer(data: VenueDocument) {
  const model = createViewer(data);
  const { floors, scale: metersPerUnit } = projectDocument(data);
  const stateStore = createSeatStateStore();

  // Map seatId / standing entityId -> owning { floorId, entityId } for dirty-block patching
  // and keep original immutable base band per seat/standing so clearing state restores colorKey.
  const placeOwner = new Map<string, { floorId: string; entityId: string }>();
  const entityIndex = new Map<string, EntityRef>();
  const floorSpatial = new Map<string, SpatialIndex<number>>();
  const baseBand = new Map<string, string>();

  for (const [floorId, list] of floors) {
    const entries = list.map((shape, index) => {
      entityIndex.set(shape.b.id, { floorId, index, shape });
      if (shape.b.kind === "standing") {
        placeOwner.set(shape.b.id, { floorId, entityId: shape.b.id });
        baseBand.set(shape.b.id, shape.b.band);
      }
      for (const s of shape.list) {
        placeOwner.set(s.id, { floorId, entityId: shape.b.id });
        baseBand.set(s.id, s.band);
      }
      return { bounds: shapeWorldBounds(shape), value: index };
    });
    floorSpatial.set(floorId, createSpatialIndex(entries));
  }

  const app = new Application();
  const layer = new Container();
  const overlayLayer = new Container();
  const overlayGfx = new Graphics();
  const overlayLabels = new Container();
  overlayLayer.addChild(overlayGfx, overlayLabels);
  overlayLayer.eventMode = "none";
  overlayLayer.visible = false;
  const overlays = new Map<string, SeatOverlay>();
  let overlayVersion = 0;
  let renderedOverlayKey = "";
  const painted = createLayer(layer);
  const overview = createOverview();
  const seatAt = createSeatLookup();
  let paletteVersion = 0;

  const picks = new Set<(id: string) => void>();
  const entityPicks = new Set<(entityId: string, kind: string) => void>();
  const viewportListeners = new Set<(state: ViewerViewportState) => void>();
  const contextLostListeners = new Set<() => void>();
  const errorListeners = new Set<(error: unknown) => void>();

  let pointers: ReturnType<typeof bindPointers> | undefined;
  let view: CameraContainer | undefined;
  let host: HTMLElement | undefined;
  let observer: ResizeObserver | undefined;
  let canvasEl: HTMLCanvasElement | undefined;
  let shapes: DrawShape[] = [];
  let colors: Palette = data.presentation?.palette.map((c) => ({ ...c })) ?? [];
  let frame = 0;
  let viewportDirty = false;
  let closed = false;
  let initialized = false;
  let floor = model.floorId;
  let base = 1;

  const activeShapesByFloor = new Map<string, DrawShape[]>();
  for (const [fId, list] of floors) {
    activeShapesByFloor.set(fId, list.slice());
  }

  function resolveColorKey(id: string): string {
    const st = stateStore.get(id);
    if (st?.colorKey !== undefined) return st.colorKey;
    return baseBand.get(id) ?? "";
  }

  function rebuildShape(source: DrawShape): DrawShape {
    let changed = false;
    let nextB = source.b;
    if (source.b.kind === "standing") {
      const band = resolveColorKey(source.b.id);
      if (band !== source.b.band) {
        nextB = { ...source.b, band };
        changed = true;
      }
    }
    let nextList = source.list;
    for (let i = 0; i < source.list.length; i++) {
      const s = source.list[i];
      const band = resolveColorKey(s.id);
      if (band !== s.band) {
        if (nextList === source.list) nextList = source.list.slice();
        nextList[i] = { ...s, band };
        changed = true;
      }
    }
    return changed ? { ...source, b: nextB, list: nextList } : source;
  }

  function applyDirtyPlaces(dirty: Set<string>) {
    if (dirty.size === 0) return;
    const dirtyEntities = new Set<string>();
    for (const id of dirty) {
      const owner = placeOwner.get(id);
      if (owner) dirtyEntities.add(owner.entityId);
    }
    let activeChanged = false;
    for (const entityId of dirtyEntities) {
      const ref = entityIndex.get(entityId);
      if (!ref) continue;
      const floorList = activeShapesByFloor.get(ref.floorId);
      if (!floorList) continue;
      const updated = rebuildShape(ref.shape);
      if (updated !== floorList[ref.index]) {
        floorList[ref.index] = updated;
        if (ref.floorId === floor) activeChanged = true;
      }
    }
    if (activeChanged) {
      shapes = activeShapesByFloor.get(floor) ?? [];
      redraw();
    }
  }

  function emitViewport() {
    if (!view || viewportListeners.size === 0) return;
    const center = view.center;
    const snapshot: ViewerViewportState = {
      zoom: Math.round((view.scale.x / base) * 100),
      scale: view.scale.x,
      center: {
        x: center.x * metersPerUnit,
        z: center.y * metersPerUnit,
      },
    };
    viewportListeners.forEach((fn) => fn(snapshot));
  }

  const floorSeatCount = new Map<string, number>();
  for (const [fId, list] of floors) {
    let total = 0;
    for (const s of list) total += s.list.length;
    floorSeatCount.set(fId, total);
  }

  function drawOverlays() {
    if (!view || overlays.size === 0) {
      overlayLayer.visible = false;
      renderedOverlayKey = "";
      return;
    }
    const scaleX = view.scale.x || 1;
    const showLabels = scaleX >= 0.85;
    // Quantize overscan rect so small pans don't trigger unnecessary text rebuilds.
    const unitSize = 192 / scaleX;
    const edge = (px: number) => Math.floor(px / 192) * unitSize;
    const minX = edge(-view.x) - unitSize;
    const minY = edge(-view.y) - unitSize;
    const maxX = edge(app.screen.width - view.x) + 2 * unitSize;
    const maxY = edge(app.screen.height - view.y) + 2 * unitSize;
    const key = `${floor}|${overlayVersion}|${showLabels ? 1 : 0}|${minX}|${minY}|${maxX}|${maxY}`;
    if (key === renderedOverlayKey) {
      overlayLayer.visible = true;
      return;
    }
    renderedOverlayKey = key;
    overlayLayer.visible = true;
    overlayGfx.clear();
    for (const child of overlayLabels.removeChildren()) {
      child.destroy();
    }
    const px = 1 / scaleX;
    const strokeW = Math.min(3, Math.max(1.2, 2 * px));
    for (const [id, ov] of overlays) {
      const seat = model.getSeat(id);
      if (!seat || seat.floorId !== floor) continue;
      const sx = seat.position.x / metersPerUnit;
      const sy = seat.position.z / metersPerUnit;
      if (sx < minX || sx > maxX || sy < minY || sy > maxY) continue;
      if (ov.ringColor) {
        overlayGfx
          .circle(sx, sy, 11)
          .stroke({ color: ov.ringColor, width: strokeW });
      }
      if (ov.badgeColor) {
        overlayGfx
          .circle(sx + 7, sy - 7, 3.5)
          .fill(ov.badgeColor);
      }
      if (showLabels && ov.label) {
        const text = new Text({
          text: ov.label,
          style: {
            fontFamily: "system-ui, -apple-system, sans-serif",
            fontSize: 9,
            fill: ov.labelColor ?? "#17314d",
          },
        });
        text.anchor.set(0.5, 0);
        text.position.set(sx, sy + 11);
        overlayLabels.addChild(text);
      }
    }
  }

  function draw() {
    frame = 0;
    if (!closed && view) {
      const selSet = new Set(model.selection);
      const useOverview =
        (floorSeatCount.get(floor) ?? 0) >= 2000 && view.scale.x < 0.42;
      if (useOverview) {
        const vectorBlocks: DrawShape[] = [];
        const vectorIds = new Set<string>();
        if (selSet.size > 0) {
          for (const shape of shapes) {
            if (
              selSet.has(shape.b.id) ||
              shape.list.some((s) => selSet.has(s.id))
            ) {
              vectorBlocks.push(shape);
              vectorIds.add(shape.b.id);
            }
          }
        }
        overview.draw(
          shapes,
          colors,
          vectorIds,
          `${floor}|${paletteVersion}|${stateStore.version}`,
        );
        overview.sprite.visible = true;
        painted.draw(app, view, vectorBlocks, colors, selSet, false, undefined, true);
      } else {
        overview.sprite.visible = false;
        painted.draw(
          app,
          view,
          shapes,
          colors,
          selSet,
          view.scale.x >= 1.65,
        );
      }
      drawOverlays();
      if (viewportDirty) {
        viewportDirty = false;
        emitViewport();
      }
    }
  }

  function redraw(notifyViewport = false) {
    if (notifyViewport) viewportDirty = true;
    if (view && !closed && !frame) frame = requestAnimationFrame(draw);
  }

  function fit() {
    if (view) {
      base = fitScene(app, view, shapes);
      redraw(true);
    }
  }

  function syncFloorShapes() {
    shapes = activeShapesByFloor.get(floor) ?? [];
  }

  syncFloorShapes();

  model.onChange(() => {
    if (floor !== model.floorId) {
      floor = model.floorId;
      syncFloorShapes();
      fit();
    } else {
      redraw();
    }
  });

  let lastWidth = 0;
  let lastHeight = 0;
  function resize() {
    if (!host || !view) return;
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h || (lastWidth === w && lastHeight === h)) return;
    const isFirst = lastWidth === 0 || lastHeight === 0;
    const prevCenter = isFirst ? undefined : view.center;
    const prevScale = view.scale.x;
    const wasOverview = !isFirst && Math.abs(prevScale - base) / Math.max(base, 0.001) < 0.05;
    lastWidth = w;
    lastHeight = h;
    app.renderer.resize(w, h);
    view.resize(w, h);
    if (isFirst || wasOverview) {
      fit();
    } else if (prevCenter) {
      view.setZoom(prevScale, false);
      view.moveCenter(prevCenter.x, prevCenter.y);
      redraw(true);
    }
  }

  function handleContextLost(e: Event) {
    e.preventDefault();
    if (closed) return;
    contextLostListeners.forEach((fn) => fn());
  }

  function emitError(error: unknown) {
    errorListeners.forEach((fn) => fn(error));
  }

  function destroy() {
    if (closed) return;
    closed = true;
    if (canvasEl) {
      canvasEl.removeEventListener("webglcontextlost", handleContextLost);
      canvasEl = undefined;
    }
    observer?.disconnect();
    cancelAnimationFrame(frame);
    pointers?.destroy();
    picks.clear();
    entityPicks.clear();
    viewportListeners.clear();
    contextLostListeners.clear();
    errorListeners.clear();
    model.destroy();
    painted.clear();
    overview.destroy();
    shapes = [];
    floors.clear();
    floorSeatCount.clear();
    activeShapesByFloor.clear();
    entityIndex.clear();
    floorSpatial.clear();
    placeOwner.clear();
    baseBand.clear();
    overlays.clear();
    renderedOverlayKey = "";
    host = undefined;
    view = undefined;
    if (initialized) app.destroy(true, { children: true });
    else overlayLayer.destroy({ children: true });
  }

  function hitTest(event: { clientX: number; clientY: number }): {
    placeId?: string;
    entityId?: string;
    kind?: string;
  } {
    if (!view) return {};
    const rect = app.canvas.getBoundingClientRect();
    const p = view.toWorld(
      event.clientX - rect.left,
      event.clientY - rect.top,
    );
    const spatial = floorSpatial.get(floor);
    const candidates = spatial
      ? spatial.queryPoint(p.x, p.y)
      : shapes.map((_, idx) => idx);
    let fallbackEntity: { entityId: string; kind: string } | undefined;
    for (let c = candidates.length - 1; c >= 0; c--) {
      const shape = shapes[candidates[c]];
      const b = shape.b;
      const q = local(b, p);
      if (
        Math.abs(q.x) > shape.w / 2 ||
        Math.abs(q.y - shape.cy) > shape.h / 2
      ) {
        continue;
      }
      const polygon = polygonPoints(b);
      if (polygon && !inside(polygon, q)) continue;
      const seat = seatAt(shape, q);
      if (seat) {
        return { placeId: seat.id, entityId: b.id, kind: b.kind };
      }
      if (b.kind === "standing") {
        return { placeId: b.id, entityId: b.id, kind: b.kind };
      }
      if (!fallbackEntity) {
        fallbackEntity = { entityId: b.id, kind: b.kind };
      }
    }
    return fallbackEntity ?? {};
  }

  async function mount(element: HTMLElement) {
    if (closed || host) throw new Error("Viewer already mounted or disposed");
    host = element;
    try {
      await app.init({
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(devicePixelRatio, 2),
        preference: "webgl",
      });
      if (closed) {
        app.destroy(true);
        return;
      }
      initialized = true;
      canvasEl = app.canvas;
      canvasEl.addEventListener("webglcontextlost", handleContextLost);
      host.appendChild(app.canvas);
      view = new CameraContainer();
      app.stage.addChild(view);
      view.addChild(overview.sprite);
      view.addChild(layer);
      view.addChild(overlayLayer);
      view
        .wheel(app.canvas, { trackpadPinch: true })
        .clampZoom({ minScale: 0.001, maxScale: 10 });
      pointers = bindPointers(app.canvas, view, () => redraw(true), {
        tap(e) {
          const hit = hitTest(e);
          if (hit.placeId) {
            picks.forEach((fn) => fn(hit.placeId!));
          }
          if (hit.entityId && hit.kind) {
            entityPicks.forEach((fn) => fn(hit.entityId!, hit.kind!));
          }
        },
      });
      view.on("zoomed", () => redraw(true));
      view.on("moved", () => redraw(true));
      resize();
      redraw(true);
      observer = new ResizeObserver(resize);
      observer.observe(host);
    } catch (error) {
      emitError(error);
      destroy();
      throw error;
    }
  }

  const api = {
    onPick(fn: (id: string) => void) {
      picks.add(fn);
      return () => {
        picks.delete(fn);
      };
    },
    onPickEntity(fn: (entityId: string, kind: string) => void) {
      entityPicks.add(fn);
      return () => {
        entityPicks.delete(fn);
      };
    },
    onViewportChange(fn: (state: ViewerViewportState) => void) {
      viewportListeners.add(fn);
      return () => {
        viewportListeners.delete(fn);
      };
    },
    onContextLost(fn: () => void) {
      contextLostListeners.add(fn);
      return () => {
        contextLostListeners.delete(fn);
      };
    },
    onRenderError(fn: (error: unknown) => void) {
      errorListeners.add(fn);
      return () => {
        errorListeners.delete(fn);
      };
    },
    get zoom() {
      return view ? Math.round((view.scale.x / base) * 100) : 100;
    },
    panBy(dx: number, dy: number) {
      if (view && Number.isFinite(dx) && Number.isFinite(dy)) {
        view.position.set(view.x + dx, view.y + dy);
        redraw(true);
      }
    },
    mount,
    destroy,
    fit,
    select: model.select,
    getSeat: model.getSeat,
    switchFloor: model.switchFloor,
    get selection() {
      return model.selection;
    },
    setPalette(palette: Palette) {
      colors = palette.map((c) => ({ ...c }));
      paletteVersion++;
      overview.invalidate();
      redraw();
    },
    setSeatStates(
      states:
        | ReadonlyMap<string, SeatVisualState>
        | Record<string, SeatVisualState>,
    ) {
      applyDirtyPlaces(stateStore.set(states));
    },
    patchSeatStates(
      changes: Iterable<readonly [string, SeatVisualState | null]>,
    ) {
      applyDirtyPlaces(stateStore.patch(changes));
    },
    setSeatOverlays(
      next: ReadonlyMap<string, SeatOverlay> | Record<string, SeatOverlay>,
    ) {
      overlays.clear();
      const entries =
        next instanceof Map ? next.entries() : Object.entries(next);
      for (const [id, ov] of entries) {
        if (ov) overlays.set(id, { ...ov });
      }
      overlayVersion++;
      redraw();
    },
    patchSeatOverlays(
      changes: Iterable<readonly [string, SeatOverlay | null]>,
    ) {
      let changed = false;
      for (const [id, ov] of changes) {
        if (ov === null) {
          if (overlays.delete(id)) changed = true;
        } else {
          overlays.set(id, { ...ov });
          changed = true;
        }
      }
      if (changed) {
        overlayVersion++;
        redraw();
      }
    },
    focusSeat(id: string) {
      if (!view) throw new Error("Viewer is not mounted");
      const p = model.focusSeat(id);
      view.setZoom(Math.max(view.scale.x, 2), false);
      view.moveCenter(p.x / metersPerUnit, p.z / metersPerUnit);
      redraw(true);
    },
    moveCenter(x: number, z: number) {
      if (!view || !Number.isFinite(x) || !Number.isFinite(z)) return;
      view.moveCenter(x / metersPerUnit, z / metersPerUnit);
      redraw(true);
    },
    focusEntity(entityId: string, options?: FocusEntityOptions) {
      if (!view) throw new Error("Viewer is not mounted");
      const ref = entityIndex.get(entityId);
      if (!ref) throw new RangeError("空间对象不存在");
      if (ref.floorId !== floor) {
        model.switchFloor(ref.floorId);
      }
      const b = shapeWorldBounds(ref.shape);
      const pad = options?.padding ?? 48;
      const maxZoom = options?.maxZoom ?? 2.8;
      const w = Math.max(20, b.maxX - b.minX);
      const h = Math.max(20, b.maxY - b.minY);
      const targetScale = Math.min(
        maxZoom,
        Math.max(
          0.001,
          Math.min(
            (app.screen.width - pad * 2) / w,
            (app.screen.height - pad * 2) / h,
          ),
        ),
      );
      view.setZoom(targetScale, false);
      view.moveCenter((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
      redraw(true);
    },
    scale(k: number) {
      if (view && Number.isFinite(k) && k > 0) {
        view.setZoom(view.scale.x * k, true);
        redraw(true);
      }
    },
    pick(event: { clientX: number; clientY: number }) {
      return hitTest(event).placeId;
    },
    pickEntity(event: { clientX: number; clientY: number }) {
      const hit = hitTest(event);
      return hit.entityId && hit.kind
        ? { entityId: hit.entityId, kind: hit.kind }
        : undefined;
    },
  };
  return api;
}
