import { resolveRenderResolution } from "./cache-budget";
export type { CacheBudget } from "./cache-budget";
import { createViewerLayers, type LayerVisibility } from "./viewer-layers";
export type { LayerVisibility, WorldLayerOptions } from "./viewer-layers";
import { buildViewerTextureBudget, mountViewerCanvas } from "./viewer-mount";
import type { bindPointers } from "./pointers";
import { Application, Container, Graphics } from "pixi.js";
import type { CameraContainer } from "./camera";
import { createViewer, VenueError } from "@itagan/venue-model/viewer";
import {
  createSeatStateStore,
  type SeatVisualState,
} from "@itagan/venue-model/seat-state";
import type { VenueDocument, VenueSpatialFeature } from "@itagan/venue-model";
export type {
  VenueDocument,
  VenueSeat,
  VenueEntity,
} from "@itagan/venue-model";
export type {
  SeatOverlayIcon,
  SeatVisualState,
} from "@itagan/venue-model/seat-state";
export type {
  RenderBackendInfo,
  RenderBackendPreference,
  RenderBackendType,
  ViewerRenderAdapter,
} from "./render-adapter";
import { createOverlayIconCache } from "./icon-cache";
import {
  drawViewerGrid,
  createOverlayTiles,
  drawViewerRoutes,
} from "./viewer-overlays";
import { createViewerPointerEvents } from "./viewer-hover";
import { createViewerEvents } from "./viewer-events";
export { createSeatOverlaySync } from "./viewer-events";
import {
  groupRoutesByFloor,
  projectViewerLabels,
  projectViewerRowRail,
} from "./viewer-labels";
import { renderViewerFrame } from "./viewer-draw";
import { computeSceneWorldBounds } from "./layer";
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
import type {
  FitOptions,
  FocusEntityOptions,
  FocusSeatOptions,
  OverlayLabelMode,
  PixiViewerOptions,
  ProjectedLabel2D,
  ProjectedRowRailItem,
  ProjectLabelsOptions,
  ProjectRowRailOptions,
  RouteOverlay,
  SeatOverlay,
  ViewerBounds,
  ViewerMarqueeOptions,
  ViewerViewportMetrics,
  ViewerViewportState,
} from "./viewer-types";
export type {
  FitOptions,
  FocusEntityOptions,
  FocusSeatOptions,
  OverlayLabelMode,
  ProjectedLabel2D,
  ProjectedRowRailItem,
  ProjectLabelsOptions,
  ProjectRowRailOptions,
  RouteOverlay,
  SeatOverlay,
  ViewerBounds,
  ViewerMarqueeOptions,
  ViewerViewportMetrics,
  ViewerViewportState,
};
import { projectDocument } from "./project";
import type { bindViewerCamera } from "./viewer-camera";
import { createViewerPipeline } from "./viewer-pipeline";
import { createViewerSpace } from "./viewer-space";
import { createViewerMarquee } from "./viewer-marquee";
import { createCameraTweenRunner } from "./camera-tween";
import { createViewerFocus } from "./viewer-focus";
import { createViewerCache } from "./viewer-cache";

// This adapter has no editing tools, command history or document mutation API.
export function createPixiViewer(
  data: VenueDocument,
  options: PixiViewerOptions = {},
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
  const { floors, scale: metersPerUnit } = projectDocument(
    data,
    options.entityRegistry,
  );
  const space = createViewerSpace(
    data,
    floors,
    size,
    model,
    options,
    metersPerUnit,
  );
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
  const renderHooks = options.entityRegistry
    ? options.entityRegistry.toRenderHooks(options.renderHooks)
    : options.renderHooks;
  const lodOverviewMinSeats = options.lod?.overviewMinSeats ?? 2000;
  const lodOverviewMaxScale = options.lod?.overviewMaxScale ?? 0.42;
  const lodDetailLabelMinScale = options.lod?.detailLabelMinScale ?? 1.65;
  const lodOverlayLabelMinScale = options.lod?.overlayLabelMinScale ?? 0.85;
  const lodRasterMaxScale = options.lod?.rasterMaxScale ?? 4;
  const overlayLabelMode: OverlayLabelMode =
    options.overlayLabelMode ?? "canvas";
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
  const marquee = createViewerMarquee({
    app,
    view: () => view,
    floor: () => floor,
    options: options.marquee,
    query: (f, ax, ay, bx, by) => space.querySeatsInRect(f, ax, ay, bx, by),
    onSelect: options.onMarqueeSelect,
  });
  const iconCache = createOverlayIconCache(() => {
    if (!closed) {
      overlays.invalidate();
      redraw();
    }
  });
  const overlays = createOverlayTiles(
    overlayLayer,
    metersPerUnit,
    (id) => (placeOwner.has(id) ? model.getSeat(id) : undefined),
    iconCache,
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

  const pointerEvents = createViewerPointerEvents(
    (event) => hitTest(event),
    () => closed,
  );
  let peakBytes = 0,
    pressure = false;
  const pipeline = createViewerPipeline(compact, {
    paint: draw,
    afterPaint: trackTextures,
    viewport: emitViewport,
    trim: trimCaches,
    error: (error) => events.emitError(error),
    resetInput() {
      pointers?.cancel();
      marquee.clear();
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
  const { redraw, state } = pipeline;
  const events = createViewerEvents(pipeline.lost, pipeline.restored);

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
  let cameraOptions: ViewerCameraOptions = { ...options.camera };
  let activeBackend: import("./render-adapter").RenderBackendType | undefined;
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
    if (!view || !events.hasViewportListeners) return;
    const center = view.center;
    const snapshot: ViewerViewportState = {
      zoom: camera?.zoom ?? 100,
      scale: view.scale.x,
      center: {
        x: center.x * metersPerUnit,
        z: center.y * metersPerUnit,
      },
    };
    events.emitViewport(snapshot);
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
      ({ renderedGridKey, renderedRouteKey, renderedSpatialKey } =
        renderViewerFrame({
          app,
          view,
          data,
          floor,
          shapes,
          colors,
          selected,
          compact,
          overscan,
          metersPerUnit,
          paletteVersion,
          contentRevision,
          theme,
          themeVersion,
          labels,
          renderHooks,
          lodOverviewMinSeats,
          lodOverviewMaxScale,
          lodDetailLabelMinScale,
          lodOverlayLabelMinScale,
          lodRasterMaxScale,
          overlayLabelMode,
          floorSeatCount,
          placeOwner,
          getSeat: model.getSeat,
          cache,
          layer,
          marks,
          gridLayer,
          roomLayer,
          featuresLayer,
          routeLayer,
          overlayLayer,
          overlays,
          layers,
          showGrid,
          routes,
          routeVersion,
          renderedGridKey,
          renderedRouteKey,
          renderedSpatialKey,
          drawGrid: drawViewerGrid,
          drawRoutes: drawViewerRoutes,
          screenOverlay: options.screenOverlay,
        }));
    }
  }

  function fit(fitOptions?: FitOptions) {
    focusTween.cancel();
    camera?.fit(fitOptions);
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
    focusTween.cancel();
    camera?.destroy();
    camera = undefined;
    pipeline.destroy();
    pointerEvents.destroy();
    pointers?.destroy();
    events.clear();
    model.destroy();
    stateStore.clear();
    cache.destroy();
    space.clear();
    shapes = [];
    floors.clear();
    selected.clear();
    overlays.clear();
    iconCache.clear();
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
    featureId?: string;
    featureRole?: VenueSpatialFeature["role"];
  } {
    if (!view) return {};
    const rect = app.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return {};
    const p = view.toWorld(
      ((event.clientX - rect.left) * app.screen.width) / rect.width,
      ((event.clientY - rect.top) * app.screen.height) / rect.height,
    );
    const canPickFeatures =
      !!options.pickableFeatures && featuresLayer.renderable;
    return space.hit(floor, p, theme, canPickFeatures);
  }

  async function mount(element: HTMLElement) {
    if (closed || host)
      throw new VenueError(
        closed ? "DISPOSED" : "CONFLICT",
        "Viewer already mounted or disposed",
      );
    host = element;
    try {
      const mounted = await mountViewerCanvas({
        app,
        element,
        compact,
        maxResolution: options.maxResolution,
        renderBackend: options.renderBackend,
        onRenderBackendChange: options.onRenderBackendChange,
        canvasAriaLabel: labels?.canvasAriaLabel,
        background: theme.background,
        screenOverlayLayer: options.screenOverlay?.layer,
        marquee,
        cameraOptions,
        getCameraOptions: () => cameraOptions,
        gestureOptions: options.gesture,
        attachLayers: (v) => layers.attach(v),
        attachCanvas: (el) => {
          initialized = true;
          canvasEl = el;
          pipeline.attach(el);
          pointerEvents.attach(el);
        },
        getShapes: () => shapes,
        dropVisible: () => cache.dropVisible(),
        redraw,
        onTap(e) {
          const hit = hitTest(e);
          if (options.onBeforePick?.(hit, e) === false) return;
          events.emitTap(hit);
        },
        isClosed: () => closed,
      });
      if (!mounted) return;
      view = mounted.view;
      pointers = mounted.pointers;
      camera = mounted.camera;
      activeBackend = mounted.backendInfo.backend;
    } catch (error) {
      events.emitError(error);
      destroy();
      throw error;
    }
  }

  const focusTween = createCameraTweenRunner(
    () => ({ width: app.screen.width, height: app.screen.height }),
    (force) => redraw(force),
  );
  const focus = createViewerFocus({
    app,
    view: () => view,
    closed: () => closed,
    floor: () => floor,
    metersPerUnit,
    tween: focusTween,
    redraw,
    placeOwner,
    entityIndex,
    model,
  });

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
      return buildViewerTextureBudget({
        compact,
        closed,
        lost: state.lost,
        recovering: state.recovering,
        initialized,
        draws: state.draws,
        losses: state.losses,
        restores: state.restores,
        peakBytes,
        warningBytes: warning,
        canvas: canvasEl,
        usage: cache.usage(),
      });
    },
    onPick: events.onPick,
    onPickEntity: events.onPickEntity,
    onPickFeature: events.onPickFeature,
    onHover: pointerEvents.onHover,
    onHoverEntity: pointerEvents.onHoverEntity,
    onDoubleClick: pointerEvents.onDoubleClick,
    onContextMenu: pointerEvents.onContextMenu,
    getCustomLayer() {
      return customLayer;
    },
    onViewportChange: events.onViewportChange,
    onContextRestored: events.onContextRestored,
    onContextLost: events.onContextLost,
    onRenderError: events.onRenderError,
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
      marquee.configure(next);
      if (!marquee.enabled) {
        pointers?.cancel();
        marquee.clear();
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
    projectLabels(opts?: ProjectLabelsOptions): ProjectedLabel2D[] {
      if (!view) return [];
      const w = app.screen.width;
      const h = app.screen.height;
      return projectViewerLabels({
        floor,
        limit: opts?.limit,
        priorityIds: opts?.priorityIds,
        priority: opts?.priority,
        reservedAreas: opts?.reservedAreas,
        scale: view.scale.x,
        avoidOverlap: opts?.avoidOverlap,
        gap: opts?.gap,
        minSeatLabelScale: opts?.minSeatLabelScale,
        kinds: opts?.kinds,
        measure: opts?.measure,
        screenWidth: w,
        screenHeight: h,
        metersPerUnit,
        visibleSeatOverlays:
          overlayLayer.renderable && overlayLabelMode !== "none"
            ? overlays.visibleLabels(floor, view, w, h)
            : [],
        getSeat: (id) => model.getSeat(id),
        placeOwner,
        features: featuresLayer.renderable ? data.features : undefined,
        entities: data.entities,
        entityIndex,
        toGlobal: (p) => view!.toGlobal(p),
      });
    },
    setCameraOptions(next: Partial<ViewerCameraOptions>) {
      cameraOptions = { ...cameraOptions, ...next };
      camera?.setCameraOptions(cameraOptions);
    },
    getCameraOptions(): Readonly<ViewerCameraOptions> {
      return { ...cameraOptions };
    },
    getRenderBackend() {
      return activeBackend;
    },
    getViewportMetrics(opts?: {
      padding?: number;
      bottomInset?: number;
    }): ViewerViewportMetrics {
      const screenW = view ? app.screen.width : (host?.clientWidth ?? 0);
      const screenH = view ? app.screen.height : (host?.clientHeight ?? 0);
      const pad = Math.max(0, opts?.padding ?? 0);
      const inset = Math.max(
        0,
        Math.min(screenH * 0.7, opts?.bottomInset ?? 0),
      );
      const availW = Math.max(0, screenW - pad * 2);
      const availH = Math.max(0, screenH - pad * 2 - inset);
      const scale = view?.scale.x ?? 1;
      const baseScale = camera?.baseScale ?? scale;
      const zoom = camera?.zoom ?? 100;
      const raw = computeSceneWorldBounds(shapes);
      const hasContent = Number.isFinite(raw.minX);
      const worldBounds: ViewerBounds = hasContent
        ? {
            minX: raw.minX * metersPerUnit,
            maxX: raw.maxX * metersPerUnit,
            minZ: raw.minY * metersPerUnit,
            maxZ: raw.maxY * metersPerUnit,
          }
        : { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
      let screenBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
      if (hasContent && view) {
        const tl = view.toGlobal({ x: raw.minX, y: raw.minY });
        const br = view.toGlobal({ x: raw.maxX, y: raw.maxY });
        screenBounds = {
          minX: Math.min(tl.x, br.x),
          maxX: Math.max(tl.x, br.x),
          minY: Math.min(tl.y, br.y),
          maxY: Math.max(tl.y, br.y),
        };
      } else if (hasContent) {
        screenBounds = {
          minX: 0,
          maxX: (raw.maxX - raw.minX) * scale,
          minY: 0,
          maxY: (raw.maxY - raw.minY) * scale,
        };
      }
      const contentW = Math.max(0, screenBounds.maxX - screenBounds.minX);
      const contentH = Math.max(0, screenBounds.maxY - screenBounds.minY);
      const overflowsX =
        contentW > availW + 0.5 ||
        (view !== undefined &&
          (screenBounds.minX < pad - 0.5 ||
            screenBounds.maxX > screenW - pad + 0.5));
      const overflowsY =
        contentH > availH + 0.5 ||
        (view !== undefined &&
          (screenBounds.minY < pad - 0.5 ||
            screenBounds.maxY > screenH - pad - inset + 0.5));
      return {
        zoom,
        scale,
        baseScale,
        screen: { width: screenW, height: screenH },
        availableScreen: { width: availW, height: availH },
        content: {
          worldBounds,
          screenBounds,
          screenWidth: contentW,
          screenHeight: contentH,
        },
        overflowsX,
        overflowsY,
        overflows: overflowsX || overflowsY,
      };
    },
    projectRowRail(opts?: ProjectRowRailOptions): ProjectedRowRailItem[] {
      if (!view) return [];
      return projectViewerRowRail({
        floor: opts?.floorId ?? floor,
        entityId: opts?.entityId,
        filter: opts?.filter,
        formatRowLabel: opts?.formatRowLabel,
        seatPitchMeters: opts?.seatPitchMeters,
        minHeight: opts?.minHeight,
        maxHeight: opts?.maxHeight,
        scale: view.scale.x,
        screenHeight: app.screen.height,
        metersPerUnit,
        seats: data.seats,
        placeOwner,
        toGlobal: (p) => view!.toGlobal(p),
      });
    },
    ...focus,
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

export {
  easeOutCubic,
  interpolateCamera2D,
  type CameraState2D,
} from "./camera-tween";
export {
  createEntityRegistry,
  type EntityRegistry,
  type EntitySpec,
} from "./entity-registry";
