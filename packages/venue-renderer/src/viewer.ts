import { resolveRenderResolution, type CacheBudget } from "./cache-budget";
export type { CacheBudget } from "./cache-budget";
import { createViewerLayers, type LayerVisibility } from "./viewer-layers";
export type { LayerVisibility, WorldLayerOptions } from "./viewer-layers";
import { bindPointers } from "./pointers";
import { Application, Container, Graphics } from "pixi.js";
import { CameraContainer } from "./camera";
import { createViewer, VenueError } from "@itagan/venue-model/viewer";
import {
  createSeatStateStore,
  type SeatVisualState,
} from "@itagan/venue-model/seat-state";
import type { VenueDocument } from "@itagan/venue-model";
export type {
  VenueDocument,
  VenueSeat,
  VenueEntity,
} from "@itagan/venue-model";
export type { SeatVisualState } from "@itagan/venue-model/seat-state";
import {
  drawMarqueeRect,
  drawViewerGrid,
  createOverlayTiles,
  drawViewerRoutes,
} from "./viewer-overlays";
import { drawDocumentSpatialLayers } from "./spatial-layer";
import { createViewerPointerEvents } from "./viewer-hover";
import {
  computeFocusFrame,
  groupRoutesByFloor,
  projectViewerLabels,
  resolveFocusSeatFrame,
} from "./viewer-labels";
import type { DrawShape, Palette } from "./shape";
import {
  mergeViewerTheme,
  type EntityRenderContext,
  type SeatRenderContext,
  type ViewerCameraOptions,
  type ViewerGestureOptions,
  type ViewerLabels,
  type ViewerLodOptions,
  type ViewerRenderHooks,
  type ViewerTheme,
} from "./theme";
export type {
  EntityRenderContext,
  SeatRenderContext,
  ViewerCameraOptions,
  ViewerGestureOptions,
  ViewerLabels,
  ViewerLodOptions,
  ViewerRenderHooks,
  ViewerTheme,
};
import { projectDocument } from "./project";
import { bindViewerCamera } from "./viewer-camera";
import { createViewerPipeline } from "./viewer-pipeline";
import { createViewerSpace, shapeWorldBounds } from "./viewer-space";
import { createViewerCache } from "./viewer-cache";

export interface ViewerMarqueeOptions {
  /** 是否开启矩形框选模式（默认 false，零破坏现有平移/点击行为） */
  enabled?: boolean;
  /** 触发框选的修饰键，默认 "shift"；设为 "none" 时主按键拖拽直接框选 */
  modifier?: "shift" | "none";
  /** 视为有效框选的最小拖拽像素距离，默认 4 */
  minDistance?: number;
  fill?: string;
  fillAlpha?: number;
  stroke?: string;
  strokeWidth?: number;
}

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
  /** 底部预留安全像素（如移动端底抽屉高度），居中时会向上避让 */
  bottomInset?: number;
}

export interface ViewerBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RouteOverlay {
  /** Defaults to the active floor when set. */
  floorId?: string;
  id: string;
  /** 世界米制折线点列 */
  points: readonly { x: number; z: number }[];
  color?: string;
  width?: number;
  dashed?: boolean;
  startMarker?: boolean;
  endMarker?: boolean;
}

export interface ProjectedLabel2D {
  id: string;
  text: string;
  kind: "entity" | "seat" | "feature";
  role?: string;
  x: number;
  y: number;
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

// This adapter has no editing tools, command history or document mutation API.
export function createPixiViewer(
  data: VenueDocument,
  options: {
    /** Optional CSS-pixel layer, rendered after all world layers. */
    screenOverlay?: {
      background?: Container;
      resetInput?(): void;
      layer: Container;
      draw(
        frame: import("@itagan/venue-model/markers").MarkerViewport,
        canvas: HTMLCanvasElement,
      ): void;
    };
    layers?: LayerVisibility;
    chunkSize?: number;
    /** Compact caps the drawing buffer at CSS resolution and disables MSAA. */
    renderProfile?: "auto" | "quality" | "compact";
    /** Optional device pixel ratio cap (1–4). Defaults to 1 in compact mode, 2 otherwise. */
    maxResolution?: number;
    /** Notify once on crossing the estimated atlas + row texture budget. */
    textureWarningBytes?: number;
    cacheBudget?: CacheBudget;
    onTexturePressure?: (bytes: number) => void;
    onPaint?: (entityId: string, seatCount: number) => void;
    label?: (
      seat: Readonly<import("@itagan/venue-model").VenueSeat>,
    ) => string | undefined;
    validate?: (doc: VenueDocument) => readonly string[];
    style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
    /** Custom predicate for non-seat selectable areas (defaults to kind === "standing"). */
    isSelectableArea?: (
      entity: Readonly<import("@itagan/venue-model").VenueEntity>,
    ) => boolean;
    /** 显示自适应世界坐标网格（默认 false） */
    grid?: boolean;
    /** 原生绘制 `doc.room` 房间边界层（默认 true，不可拾取） */
    showRoom?: boolean;
    /** 原生绘制 `doc.features` 空间要素层（默认 true，不可拾取） */
    showFeatures?: boolean;
    /** 初始画布主题颜色、字体与座位几何 Token */
    theme?: ViewerTheme;
    /** 可覆盖的展示文案与无障碍标签 */
    labels?: ViewerLabels;
    /** LOD 切换与栅格化阈值 */
    lod?: ViewerLodOptions;
    /** 自定义座位与选中态绘制钩子 */
    renderHooks?: ViewerRenderHooks;
    /** 相机缩放范围与滚轮/捏合/平移开关 */
    camera?: ViewerCameraOptions;
    /** 手势点击容差配置 */
    gesture?: ViewerGestureOptions;
    /** 可选矩形框选模式（默认关闭） */
    marquee?: ViewerMarqueeOptions;
    /** 框选松手后的回调，返回当前楼层选框内可见且可拾取的座位 ID 列表 */
    onMarqueeSelect?: (seatIds: string[], event: PointerEvent) => void;
    /** 派发 onPick/onPickEntity 前的拦截钩子；返回 false 阻止默认派发 */
    onBeforePick?: (
      hit: { placeId?: string; entityId?: string; kind?: string },
      event: PointerEvent,
    ) => boolean | void;
  } = {},
) {
  const device = globalThis.navigator as Navigator & { deviceMemory?: number };
  const compact =
    options.renderProfile === "compact" ||
    ((options.renderProfile ?? "auto") === "auto" &&
      data.seats.length >= 10000 &&
      (device?.maxTouchPoints > 0 || (device?.deviceMemory ?? Infinity) <= 4));
  const warning =
    options.textureWarningBytes ?? (compact ? 20 : 56) * 1024 * 1024;
  resolveRenderResolution(options.maxResolution, compact, 1);
  if (!Number.isSafeInteger(warning) || warning < 1)
    throw new VenueError("INVALID_ARGUMENT", "纹理告警阈值无效");
  const overscan = compact ? 96 : 192;
  const size = options.chunkSize ?? 256;
  if (!Number.isSafeInteger(size) || size < 1)
    throw new VenueError("INVALID_ARGUMENT", "分块大小无效");
  const model = createViewer(data);
  const issues = options.validate?.(data);
  if (issues?.length) throw new VenueError("CONFLICT", issues.join(", "));
  const { floors, scale: metersPerUnit } = projectDocument(data);
  const space = createViewerSpace(data, floors, size, model, options);
  const { placeOwner, entityIndex, floorSeatCount } = space;
  const stateStore = createSeatStateStore();
  const app = new Application();
  const layer = new Container();
  // Selection is independent of the low-resolution atlas: never promote an entire stand.
  const marks = new Graphics();
  marks.eventMode = "none";
  let selected = new Set<string>();
  let contentRevision = 0;
  let theme: ViewerTheme = {
    ...options.theme,
    gridColor: options.theme?.gridColor ?? "#dce5f2",
  };
  let themeVersion = 0;
  const labels = options.labels;
  const renderHooks = options.renderHooks;
  const lodOverviewMinSeats = options.lod?.overviewMinSeats ?? 2000;
  const lodOverviewMaxScale = options.lod?.overviewMaxScale ?? 0.42;
  const lodDetailLabelMinScale = options.lod?.detailLabelMinScale ?? 1.65;
  const lodOverlayLabelMinScale = options.lod?.overlayLabelMinScale ?? 0.85;
  const lodRasterMaxScale = options.lod?.rasterMaxScale ?? 4;
  const customLayer = new Container();
  let showGrid = !!options.grid;
  const routes = new Map<string, RouteOverlay[]>();
  let routeVersion = 0;
  let renderedRouteKey = "";
  let renderedGridKey = "";
  let renderedSpatialKey = "";
  const gridLayer = new Graphics();
  const roomLayer = new Graphics();
  roomLayer.eventMode = "none";
  const featuresLayer = new Graphics();
  featuresLayer.eventMode = "none";
  const routeLayer = new Graphics();
  const overlayLayer = new Container();
  overlayLayer.eventMode = "none";
  const marqueeLayer = new Graphics();
  marqueeLayer.eventMode = "none";
  marqueeLayer.visible = false;
  let marqueeConfig: ViewerMarqueeOptions = { ...options.marquee };
  const overlays = createOverlayTiles(overlayLayer, metersPerUnit, (id) =>
    placeOwner.has(id) ? model.getSeat(id) : undefined,
  );
  const cache = createViewerCache(
    app,
    layer,
    space,
    compact,
    overscan,
    options.onPaint,
    options.cacheBudget,
  );
  const { painted, overview } = cache;

  let paletteVersion = 0;

  const picks = new Set<(id: string) => void>();
  const entityPicks = new Set<(entityId: string, kind: string) => void>();
  const pointerEvents = createViewerPointerEvents(
    (event) => hitTest(event),
    () => closed,
  );
  const viewportListeners = new Set<(state: ViewerViewportState) => void>();
  let peakBytes = 0,
    pressure = false;
  const pipeline = createViewerPipeline(compact, {
    paint: draw,
    afterPaint: trackTextures,
    viewport: emitViewport,
    trim: trimCaches,
    error: emitError,
    resetInput() {
      pointers?.cancel();
      drawMarqueeRect(marqueeLayer, undefined);
      pointerEvents.clearHover();
      options.screenOverlay?.resetInput?.();
    },
    rebuild() {
      pressure = false;
      cache.reset();
      overlays.invalidate();
      renderedSpatialKey = "";
      layers.invalidate();
    },
  });
  const {
    redraw,
    state,
    lost: contextLostListeners,
    restored: restoredListeners,
  } = pipeline;
  const errorListeners = new Set<(error: unknown) => void>();

  let pointers: ReturnType<typeof bindPointers> | undefined;
  let view: CameraContainer | undefined;
  let host: HTMLElement | undefined;
  let camera: ReturnType<typeof bindViewerCamera> | undefined;
  let canvasEl: HTMLCanvasElement | undefined;
  let shapes: DrawShape[] = [];
  let colors: Palette = data.presentation?.palette.map((c) => ({ ...c })) ?? [];
  let closed = false;
  let initialized = false;
  let floor = model.floorId;
  const initialLayerVisibility: LayerVisibility = {
    ...(options.showRoom === false ? { room: false } : {}),
    ...(options.showFeatures === false ? { features: false } : {}),
    ...options.layers,
  };
  const layers = createViewerLayers(
    {
      underlay: options.screenOverlay?.background
        ? [options.screenOverlay.background]
        : [],
      grid: [gridLayer],
      room: [roomLayer],
      features: [featuresLayer],
      venue: [overview.sprite, layer, marks],
      routes: [routeLayer],
      custom: [customLayer],
      overlays: [overlayLayer],
    },
    initialLayerVisibility,
    redraw,
  );

  // Only mutate our private projection. Preserve geometry and the WeakMap hit index.
  function applyDirtyPlaces(dirty: Set<string>) {
    if (!dirty.size) return;
    const visibleSet = overview.sprite.visible ? undefined : cache.visible;
    let visibleDirty = false;
    for (const id of dirty) {
      const owner = placeOwner.get(id);
      if (!owner) continue;
      const state = stateStore.get(id);
      const visual = state && (options.style?.(id, state) ?? state);
      const target = owner.target;
      target.band = visual?.colorKey ?? owner.band;
      target.tint =
        visual?.color ??
        (target.band && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(target.band)
          ? target.band
          : undefined);
      target.opacity = Number.isFinite(visual?.alpha)
        ? Math.max(0, Math.min(1, visual!.alpha!))
        : 1;
      const shape = owner.draw;
      shape.visualRevision = (shape.visualRevision ?? 0) + 1;
      if (owner.floorId === floor && (!visibleSet || visibleSet.has(shape)))
        visibleDirty = true;
      cache.changed(owner.floorId, id, shape, target);
    }

    if (visibleDirty) {
      contentRevision++;
      redraw();
    }
  }

  function emitViewport() {
    if (!view || viewportListeners.size === 0) return;
    const center = view.center;
    const snapshot: ViewerViewportState = {
      zoom: camera?.zoom ?? 100,
      scale: view.scale.x,
      center: {
        x: center.x * metersPerUnit,
        z: center.y * metersPerUnit,
      },
    };
    viewportListeners.forEach((fn) => fn(snapshot));
  }

  function drawGrid() {
    renderedGridKey = drawViewerGrid(
      gridLayer,
      view,
      showGrid,
      app.screen.width,
      app.screen.height,
      metersPerUnit,
      theme.gridColor ?? "#dce5f2",
      renderedGridKey,
    );
  }

  function drawRoutes() {
    renderedRouteKey = drawViewerRoutes(
      routeLayer,
      view,
      routes.get(floor) ?? [],
      routeVersion,
      metersPerUnit,
      renderedRouteKey,
      theme.routeColor,
    );
  }

  /** Prepaint the CPU atlas at the end of a gesture, without changing the camera. */
  function prepareOverview() {
    if (
      !view ||
      closed ||
      state.lost ||
      cache.limits.releaseInactive ||
      document.hidden ||
      view.scale.x < lodOverviewMaxScale ||
      (floorSeatCount.get(floor) ?? 0) < lodOverviewMinSeats
    )
      return false;
    cache.refreshOverview(
      floor,
      shapes,
      colors,
      theme,
      paletteVersion,
      themeVersion,
    );
    overview.sprite.visible = false;
    trackTextures();
    return true;
  }
  function trackTextures() {
    const bytes = (overview.pixels + painted.pixels()) * 4;
    peakBytes = Math.max(peakBytes, bytes);
    const notify = bytes >= warning && !pressure;
    pressure = bytes >= warning;
    if (notify && !closed) options.onTexturePressure?.(bytes);
  }
  function draw() {
    if (!closed && view && !state.lost) {
      const scale = view.scale.x;
      const overviewMode =
        (floorSeatCount.get(floor) ?? 0) >= lodOverviewMinSeats &&
        scale < lodOverviewMaxScale;
      const region = JSON.stringify([
        floor,
        scale,
        Math.floor(-view.x / overscan),
        Math.floor(-view.y / overscan),
        Math.floor((app.screen.width - view.x) / overscan),
        Math.floor((app.screen.height - view.y) / overscan),
      ]);
      const drawKey = region + "|" + paletteVersion + "|" + contentRevision;
      if (drawKey !== cache.lastDrawKey) {
        marks.clear();
        if (overviewMode) {
          cache.refreshOverview(
            floor,
            shapes,
            colors,
            theme,
            paletteVersion,
            themeVersion,
          );
          overview.sprite.visible = true;
          if ((compact || cache.limits.releaseInactive) && layer.visible) {
            cache.releaseDetail();
          }
          layer.visible = false;
          for (const id of selected) {
            const seat = model.getSeat(id);
            if (!seat || !placeOwner.has(id) || seat.floorId !== floor)
              continue;
            marks
              .circle(
                seat.position.x / metersPerUnit,
                seat.position.z / metersPerUnit,
                Math.max(10, 4 / scale),
              )
              .fill(theme.selectionStroke ?? "#132c37")
              .stroke({
                color: theme.selectionIconColor ?? "#ffffff",
                width: 1.5 / scale,
              });
          }
        } else {
          layer.visible = true;
          if (cache.limits.releaseInactive && overview.pixels)
            cache.releaseOverview();
          overview.sprite.visible = false;
          painted.draw(
            app,
            view,
            cache.visibleBlocks(floor, view, region),
            colors,
            selected,
            scale >= lodDetailLabelMinScale,
            undefined,
            false,
            theme,
            labels,
            renderHooks,
            lodRasterMaxScale,
            themeVersion,
          );
        }
        cache.lastDrawKey = drawKey;
      }
      if (gridLayer.renderable) drawGrid();
      if (roomLayer.renderable || featuresLayer.renderable) {
        renderedSpatialKey = drawDocumentSpatialLayers(
          roomLayer,
          featuresLayer,
          data,
          floor,
          metersPerUnit,
          scale,
          renderedSpatialKey,
          theme,
          themeVersion,
          roomLayer.renderable,
          featuresLayer.renderable,
        );
      }
      if (routeLayer.renderable) drawRoutes();
      if (overlayLayer.renderable)
        overlays.draw(
          view,
          floor,
          overscan,
          app.screen.width,
          app.screen.height,
          theme,
          lodOverlayLabelMinScale,
        );
      const frame = {
        floorId: floor,
        originX: view.x,
        originY: view.y,
        scale,
        width: app.screen.width,
        height: app.screen.height,
      };
      layers.draw(frame);
      options.screenOverlay?.draw(frame, app.canvas);
      app.render();
    }
  }

  function fit() {
    camera?.fit();
  }

  function syncFloorShapes() {
    shapes = floors.get(floor) ?? [];
    cache.dropVisible();
    renderedRouteKey = "";
    renderedSpatialKey = "";
    pointerEvents.clearHover();
    options.screenOverlay?.resetInput?.();
  }

  syncFloorShapes();

  model.onChange(() => {
    selected = new Set(model.selection);
    contentRevision++;
    if (floor !== model.floorId) {
      floor = model.floorId;
      syncFloorShapes();
      fit();
    } else {
      redraw();
    }
  });

  function emitError(error: unknown) {
    errorListeners.forEach((fn) => fn(error));
  }

  function trimCaches() {
    if (!closed) cache.trimCaches(document.hidden);
  }
  function destroy() {
    if (closed) return;
    closed = true;
    if (canvasEl) {
      pointerEvents.detach(canvasEl);
      canvasEl = undefined;
    }
    camera?.destroy();
    camera = undefined;
    pipeline.destroy();
    pointerEvents.destroy();
    pointers?.destroy();
    picks.clear();
    entityPicks.clear();
    viewportListeners.clear();
    errorListeners.clear();
    model.destroy();
    stateStore.clear();
    cache.destroy();
    space.clear();
    shapes = [];
    floors.clear();
    selected.clear();
    overlays.clear();
    routes.clear();
    renderedRouteKey = "";
    renderedGridKey = "";
    renderedSpatialKey = "";
    host = undefined;
    view = undefined;
    layers.destroy();
    if (initialized) app.destroy(true, { children: true });
  }

  function hitTest(event: { clientX: number; clientY: number }): {
    placeId?: string;
    entityId?: string;
    kind?: string;
  } {
    if (!view) return {};
    const rect = app.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return {};
    const p = view.toWorld(
      ((event.clientX - rect.left) * app.screen.width) / rect.width,
      ((event.clientY - rect.top) * app.screen.height) / rect.height,
    );
    return space.hit(floor, p, theme);
  }

  async function mount(element: HTMLElement) {
    if (closed || host)
      throw new VenueError(
        closed ? "DISPOSED" : "CONFLICT",
        "Viewer already mounted or disposed",
      );
    host = element;
    try {
      await app.init({
        autoStart: false,
        backgroundAlpha: 0,
        antialias: !compact,
        autoDensity: true,
        resolution: resolveRenderResolution(options.maxResolution, compact),
        preference: "webgl",
      });
      if (closed) {
        app.destroy(true);
        return;
      }
      initialized = true;
      canvasEl = app.canvas;
      pipeline.attach(canvasEl);
      pointerEvents.attach(canvasEl);
      if (labels?.canvasAriaLabel)
        canvasEl.setAttribute("aria-label", labels.canvasAriaLabel);
      host.appendChild(app.canvas);
      view = new CameraContainer();
      app.stage.addChild(view);
      if (options.screenOverlay)
        app.stage.addChild(options.screenOverlay.layer);
      app.stage.addChild(marqueeLayer);
      if (theme.background) app.renderer.background.color = theme.background;
      layers.attach(view);
      const clientToScreen = (clientX: number, clientY: number) => {
        const rect = app.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return { x: 0, y: 0 };
        return {
          x: ((clientX - rect.left) * app.screen.width) / rect.width,
          y: ((clientY - rect.top) * app.screen.height) / rect.height,
        };
      };
      pointers = bindPointers(app.canvas, view, () => redraw(true), {
        pan: options.camera?.pan,
        mouseTapSlop: options.gesture?.mouseTapSlop,
        touchTapSlop: options.gesture?.touchTapSlop,
        marquee: {
          isActive(e) {
            if (!marqueeConfig.enabled) return false;
            const mod = marqueeConfig.modifier ?? "shift";
            return mod === "none" ? true : e.shiftKey;
          },
          get minDistance() {
            return marqueeConfig.minDistance ?? 4;
          },
          move(from, to) {
            const a = clientToScreen(from.x, from.y);
            const b = clientToScreen(to.x, to.y);
            drawMarqueeRect(
              marqueeLayer,
              {
                x: Math.min(a.x, b.x),
                y: Math.min(a.y, b.y),
                width: Math.abs(b.x - a.x),
                height: Math.abs(b.y - a.y),
              },
              marqueeConfig,
            );
            app.render();
          },
          end(from, to, e) {
            drawMarqueeRect(marqueeLayer, undefined);
            app.render();
            if (!view || !marqueeConfig.enabled) return;
            const a = clientToScreen(from.x, from.y);
            const b = clientToScreen(to.x, to.y);
            const wa = view.toWorld(a.x, a.y);
            const wb = view.toWorld(b.x, b.y);
            const ids = space.querySeatsInRect(floor, wa.x, wa.y, wb.x, wb.y);
            options.onMarqueeSelect?.(ids, e);
          },
          cancel() {
            drawMarqueeRect(marqueeLayer, undefined);
            app.render();
          },
        },
        tap(e) {
          const hit = hitTest(e);
          if (options.onBeforePick?.(hit, e) === false) return;
          if (hit.placeId) {
            picks.forEach((fn) => fn(hit.placeId!));
          }
          if (hit.entityId && hit.kind) {
            entityPicks.forEach((fn) => fn(hit.entityId!, hit.kind!));
          }
        },
      });
      camera = bindViewerCamera(
        app,
        view,
        host,
        options.camera,
        () => shapes,
        () => cache.dropVisible(),
        () => redraw(true),
      );
      redraw(true);
    } catch (error) {
      emitError(error);
      destroy();
      throw error;
    }
  }

  const api = {
    ...layers.api,
    hitTest,
    visitTargets(offer: Parameters<typeof space.visitTargets>[6]) {
      if (view && !closed && !state.lost)
        space.visitTargets(
          floor,
          view.x,
          view.y,
          app.screen.width,
          app.screen.height,
          view.scale.x,
          offer,
        );
    },
    get floorId() {
      return floor;
    },
    invalidate() {
      redraw(true);
    },
    prepareOverview,
    trimCaches,
    /** RGBA8 base-level estimate, excluding buffers, canvas copies and driver overhead. */
    textureBudget() {
      return {
        compact,
        status: closed
          ? "disposed"
          : state.lost
            ? "lost"
            : state.recovering
              ? "restoring"
              : !initialized
                ? "idle"
                : "ready",
        draws: state.draws,
        losses: state.losses,
        restores: state.restores,
        peakBytes,
        warningBytes: warning,
        canvasBytes: (canvasEl?.width ?? 0) * (canvasEl?.height ?? 0) * 4,
        ...cache.usage(),
      };
    },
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
    onHover: pointerEvents.onHover,
    onHoverEntity: pointerEvents.onHoverEntity,
    onDoubleClick: pointerEvents.onDoubleClick,
    onContextMenu: pointerEvents.onContextMenu,
    getCustomLayer() {
      return customLayer;
    },
    onViewportChange(fn: (state: ViewerViewportState) => void) {
      viewportListeners.add(fn);
      return () => {
        viewportListeners.delete(fn);
      };
    },
    onContextRestored(fn: () => void) {
      restoredListeners.add(fn);
      return () => {
        restoredListeners.delete(fn);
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
      return camera?.zoom ?? 100;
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
    /** 动态开关或更新可选矩形框选配置 */
    setMarquee(next: boolean | Partial<ViewerMarqueeOptions>) {
      if (typeof next === "boolean") {
        marqueeConfig = { ...marqueeConfig, enabled: next };
      } else {
        marqueeConfig = { ...marqueeConfig, ...next };
      }
      if (!marqueeConfig.enabled) {
        pointers?.cancel();
        drawMarqueeRect(marqueeLayer, undefined);
        if (initialized && view) app.render();
      }
    },
    select: model.select,
    getSeat: model.getSeat,
    switchFloor: model.switchFloor,
    get selection() {
      return model.selection;
    },
    setPalette(palette: Palette) {
      colors = palette.map((c) => ({ ...c }));
      paletteVersion++;
      cache.invalidateAtlas();
      redraw();
    },
    setSeatStates(
      states:
        ReadonlyMap<string, SeatVisualState> | Record<string, SeatVisualState>,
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
      overlays.patch(entries);
      redraw();
    },
    patchSeatOverlays(
      changes: Iterable<readonly [string, SeatOverlay | null]>,
    ) {
      if (overlays.patch(changes) && overlayLayer.renderable) redraw();
    },
    setTheme(next: ViewerTheme) {
      theme = mergeViewerTheme(theme, next);
      themeVersion++;
      contentRevision++;
      if (initialized && next.background) {
        app.renderer.background.color = next.background;
      }
      renderedGridKey = "";
      redraw();
    },
    setGrid(enabled: boolean) {
      showGrid = !!enabled;
      renderedGridKey = "";
      redraw();
    },
    setRouteOverlays(next: readonly RouteOverlay[]) {
      routes.clear();
      for (const [id, list] of groupRoutesByFloor(next, floor))
        routes.set(id, list);
      routeVersion++;
      renderedRouteKey = "";
      redraw();
    },
    projectLabels(opts?: { limit?: number }): ProjectedLabel2D[] {
      if (!view) return [];
      const w = app.screen.width;
      const h = app.screen.height;
      return projectViewerLabels({
        floor,
        limit: opts?.limit ?? 120,
        screenWidth: w,
        screenHeight: h,
        metersPerUnit,
        visibleSeatOverlays: overlayLayer.renderable
          ? overlays.visibleLabels(floor, view, w, h)
          : [],
        getSeat: (id) => model.getSeat(id),
        placeOwner,
        features: data.features,
        entities: data.entities,
        entityIndex,
        toGlobal: (p) => view!.toGlobal(p),
      });
    },
    focusBounds(bounds: ViewerBounds, focusOpts?: FocusEntityOptions) {
      if (!view)
        throw new VenueError(
          closed ? "DISPOSED" : "INVALID_ARGUMENT",
          "Viewer is not mounted",
        );
      const frame = computeFocusFrame(
        {
          minX: bounds.minX / metersPerUnit,
          maxX: bounds.maxX / metersPerUnit,
          minY: bounds.minZ / metersPerUnit,
          maxY: bounds.maxZ / metersPerUnit,
        },
        app.screen.width,
        app.screen.height,
        focusOpts,
      );
      view.setZoom(frame.scale, false);
      view.moveCenter(frame.cx, frame.cy);
      redraw(true);
    },
    focusSeat(
      id: string,
      focusOpts?: { bottomInset?: number; minScale?: number },
    ) {
      if (!view)
        throw new VenueError(
          closed ? "DISPOSED" : "INVALID_ARGUMENT",
          "Viewer is not mounted",
        );
      if (!placeOwner.has(id))
        throw new VenueError("UNKNOWN_SEAT", "座位不存在或不可见", {
          seatId: id,
        });
      const frame = resolveFocusSeatFrame(
        model.focusSeat(id),
        view.scale.x,
        app.screen.height,
        metersPerUnit,
        focusOpts,
      );
      view.setZoom(frame.scale, false);
      view.moveCenter(frame.cx, frame.cy);
      redraw(true);
    },
    moveCenter(x: number, z: number) {
      if (!view || !Number.isFinite(x) || !Number.isFinite(z)) return;
      view.moveCenter(x / metersPerUnit, z / metersPerUnit);
      redraw(true);
    },
    focusEntity(entityId: string, options?: FocusEntityOptions) {
      if (!view)
        throw new VenueError(
          closed ? "DISPOSED" : "INVALID_ARGUMENT",
          "Viewer is not mounted",
        );
      const ref = entityIndex.get(entityId);
      if (!ref) throw new VenueError("UNKNOWN_ENTITY", "空间对象不存在");
      if (ref.floorId !== floor) {
        model.switchFloor(ref.floorId);
      }
      const frame = computeFocusFrame(
        shapeWorldBounds(ref.shape),
        app.screen.width,
        app.screen.height,
        options,
      );
      view.setZoom(frame.scale, false);
      view.moveCenter(frame.cx, frame.cy);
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
