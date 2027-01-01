export { drawDashedPolygon } from "./dashes";
export type {
  TextStyle,
  TextRole,
  TextInput,
  TextFormatter,
  ProjectedText,
  TextProjectionOptions,
  TextInvalidation,
} from "./text";
import { projectViewerRowRail, type RowRailCache } from "./viewer-row-rail";
export type { Palette as ViewerPalette } from "./shape";
import { resolveRenderResolution } from "./cache-budget";
export type { RowCacheSkipReason } from "./row-raster";
export type { CacheBudget } from "./cache-budget";
export type {
  ViewerRenderDiagnostics,
  PixiViewerOptions,
} from "./viewer-types";
export type {
  ViewerPointerHit,
  HoverListener,
  HoverEntityListener,
  PointerHitListener,
} from "./viewer-hover";
export type { SeatCanvasContext, SpatialFeatureStyle } from "./theme";
export type { AdapterInitOptions } from "./render-adapter";
export type { VenueSpatialFeature, Position3 } from "@itagan/venue-model";
export type {
  MarkerAnchor,
  MarkerViewport,
  SceneTarget,
} from "@itagan/venue-model/markers";
import { createSceneLayers, type LayerVisibility } from "./viewer-layers";
export type {
  LayerVisibility,
  LayerOptions,
  LayerHandle,
  RegisterLayer,
  ScreenLayerFrame,
  ScreenLayerOptions,
  WorldLayerOptions,
  WorldLayerFrame,
} from "./viewer-layers";
import { buildViewerTextureBudget, mountViewerCanvas } from "./viewer-mount";
import type { bindPointers } from "./pointers";
import { Application, Container, Graphics } from "pixi.js";
import type { CameraContainer } from "./camera";
import { createIndexedViewer, VenueError } from "@itagan/venue-model/viewer";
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
import { groupRoutesByFloor, projectViewerLabels } from "./viewer-labels";
import { resolvePitch, indexPitch, pitchVisible } from "./seat-pitch";
import { seatLabelMotion, paintBudget } from "./viewer-motion";
import { renderViewerFrame, type ViewerDiagnosticsState } from "./viewer-draw";
import { applyPlaceVisual } from "./viewer-visual";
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
  ViewerRenderDiagnostics,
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
import { projectDocument, validateRegistration } from "./project";
import {
  computeViewportMetrics,
  sanitizeFitOptions,
  type bindViewerCamera,
} from "./viewer-camera";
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
  const overscan = compact
    ? options.lod?.seatLabelPolicy === "settle"
      ? 48
      : 96
    : 192;
  // Bound dense runs without fragmenting ordinary straight rows.
  const dense =
    compact &&
    data.seats.length >= 10000 &&
    options.lod?.seatLabelPolicy === "settle";
  const size = options.chunkSize ?? 256;
  if (!Number.isSafeInteger(size) || size < 1)
    throw new VenueError("INVALID_ARGUMENT", "分块大小无效");
  const labelMotion = seatLabelMotion(options.lod);
  const diagnostics: ViewerDiagnosticsState | undefined = options.diagnostics
    ? {}
    : undefined;
  const railSeats = new Map<string, VenueDocument["seats"][number]>();
  const model = createIndexedViewer(data, railSeats);
  const issues = options.validate?.(data);
  if (issues?.length) throw new VenueError("CONFLICT", issues.join(", "));
  const {
    floors,
    scale: metersPerUnit,
    allSeats,
  } = projectDocument(data, options.entityRegistry, options.lod?.showRowLabels);
  const chunkPaintBudgetMs =
    options.lod?.chunkPaintBudgetMs == null
      ? undefined
      : paintBudget(options.lod.chunkPaintBudgetMs);
  // Only Viewer projects local seat pitch. Keep its indexing and hysteresis
  // out of the shared layer consumed by both editor entry points.
  const thresholds = resolvePitch(options.lod?.seatLabelPitch);
  const pitch =
    thresholds &&
    ((shape: DrawShape, scale: number, fallback: number) =>
      pitchVisible(shape, scale, thresholds, fallback));
  if (pitch)
    for (const shapes of floors.values())
      for (const shape of shapes) indexPitch(shape.list, model.getSeat);
  const space = createViewerSpace(
    data,
    floors,
    size,
    model,
    options,
    metersPerUnit,
    dense && options.chunkSize === undefined,
  );
  const { placeOwner, entityIndex, floorSeatCount } = space;
  let rail: RowRailCache | undefined;
  // Allocate only references on the first rail request. Validation guarantees unique IDs.
  let orderedSeats: VenueDocument["seats"] | undefined;
  let measuredPitch: WeakSet<DrawShape> | undefined;
  const stateStore = createSeatStateStore();
  const app = new Application();
  const layer = new Container();
  // Selection is independent of the low-resolution atlas: never promote an entire stand.
  const marks = new Graphics();
  marks.eventMode = "none";
  let selected = new Set<string>();
  let contentRevision = 0;
  let theme = mergeViewerTheme(undefined, options.theme);
  let themeVersion = 0;
  const labels = options.labels;
  const renderHooks = options.entityRegistry
    ? options.entityRegistry.toRenderHooks(options.renderHooks)
    : options.renderHooks;
  const lodOverviewMinSeats = options.lod?.overviewMinSeats ?? 2000;
  const lodOverviewMaxScale = options.lod?.overviewMaxScale ?? 0.42;
  const lodDetailLabelMinScale = options.lod?.detailLabelMinScale ?? 1.65;
  const deferDetail = options.lod?.deferDetailDuringTransition ?? true;
  let gesture: "idle" | "pan" | "zoom" = "idle";
  let renderedScale: number | undefined;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  function finishGesture() {
    clearTimeout(settleTimer);
    settleTimer = undefined;
    gesture = "idle";
  }
  function gestureMotion(event?: WheelEvent) {
    if (!view) return;
    // Two touches move in separate DOM events. Compare the net scale to the
    // previous rendered frame so a two-finger translation stays a pan.
    const zoom =
      renderedScale !== undefined &&
      Math.abs(view.scale.x - renderedScale) > 1e-8;
    if (event && (!event.defaultPrevented || !zoom)) return;
    gesture = zoom ? "zoom" : "pan";
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      finishGesture();
      redraw();
    }, 100);
  }
  function cameraMoved() {
    options.screenOverlay?.resetInput?.();
  }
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
    query: (floorId, ax, ay, bx, by) =>
      space.querySeatsInRect(floorId, {
        minX: ax * metersPerUnit,
        minZ: ay * metersPerUnit,
        maxX: bx * metersPerUnit,
        maxZ: by * metersPerUnit,
      }),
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
    options.formatText,
    (error) => events.emitError(error),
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
  const { redraw, state, onSettle } = pipeline;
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
  const text = painted.bindText(
    () =>
      view && !state.lost
        ? {
            floor,
            x: view.x,
            y: view.y,
            scale: view.scale.x,
            width: app.screen.width,
            height: app.screen.height,
          }
        : undefined,
    () => {
      contentRevision++;
      redraw();
    },
    events.emitError,
    (id) => placeOwner.get(id)?.draw,
  );
  let cameraOptions: ViewerCameraOptions = { ...options.camera };
  let backendInfo: import("./render-adapter").RenderBackendInfo | undefined;
  let activeBackend: import("./render-adapter").RenderBackendType | undefined;
  const initialLayerVisibility: LayerVisibility = {
    ...(options.showRoom === false ? { room: false } : {}),
    ...(options.showFeatures === false ? { features: false } : {}),
    ...options.layers,
  };
  const layers = createSceneLayers(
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
    () => metersPerUnit,
    events.emitError,
  );

  let retryStyle: Set<string> | undefined;
  // Only mutate our private projection. Preserve geometry and the WeakMap hit index.
  function applyDirtyPlaces(dirty: Set<string>) {
    // The state store has already coalesced IDs. A failed style callback
    // must remain retryable even if the exact same batch is sent again.
    if (retryStyle) for (const id of retryStyle) dirty.add(id);
    if (!dirty.size) return;
    let styles: Map<string, SeatVisualState> | undefined;
    if (options.style) {
      retryStyle = dirty;
      for (const id of dirty) {
        const state = stateStore.get(id);
        if (state && placeOwner.has(id)) {
          const styled = options.style(id, state);
          // Store records are already frozen. Only detach host-owned styles.
          if (styled && styled !== state)
            (styles ??= new Map()).set(id, { ...styled });
        }
      }
    }
    retryStyle = undefined;
    const visibleSet = overview.sprite.visible ? undefined : cache.visible;
    let visibleDirty = false;
    for (const id of dirty) {
      const owner = placeOwner.get(id);
      if (!owner) continue;
      const visual = styles?.get(id) ?? stateStore.get(id);
      const target = owner.target;
      // Custom hooks can also depend on flags outside the built-in appearance.
      if (!applyPlaceVisual(target, owner.band, visual) && !renderHooks)
        continue;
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
      const motion = focusTween.active ? "transition" : gesture;
      const moving = motion !== "idle";
      renderedScale = view.scale.x;
      ({ renderedGridKey, renderedRouteKey, renderedSpatialKey } =
        renderViewerFrame({
          diagnostics,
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
          pitch,
          requestFrame: redraw,
          moving,
          dense,
          settleNumbers: labelMotion.independent,
          deferNumbers:
            options.lod?.seatLabelPolicy === "settle" &&
            (motion === "zoom" || motion === "transition"),
          holdOverview:
            moving &&
            motion !== "pan" &&
            deferDetail &&
            overview.sprite.visible,
          hideNumbers: labelMotion.hidden(motion),
          lodOverlayLabelMinScale,
          lodRasterMaxScale,
          chunkPaintBudgetMs,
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
      text.commit(floor);
      return !moving;
    }
  }

  function fit(fitOptions?: FitOptions | Event) {
    finishGesture();
    focusTween.cancel();
    camera?.fit(sanitizeFitOptions(fitOptions));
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
  const unsubscribe = options.entityRegistry?.subscribe(() => {
    for (const e of data.entities)
      validateRegistration(e, options.entityRegistry);
    cache.reset();
    layers.invalidate();
    overlays.invalidate();
    contentRevision++;
    redraw(true);
  });
  function destroy() {
    if (closed) return;
    closed = true;
    unsubscribe?.();
    finishGesture();
    view?.off("zoomed", cameraMoved);
    view?.off("moved", cameraMoved);
    if (canvasEl) {
      canvasEl.removeEventListener("wheel", gestureMotion);
      canvasEl.removeEventListener("pointerdown", interrupt, true);
      canvasEl.removeEventListener("wheel", interrupt, true);
      pointerEvents.detach(canvasEl);
      canvasEl = undefined;
    }
    focusTween.cancel();
    camera?.destroy();
    camera = undefined;
    pipeline.destroy();
    pointerEvents.destroy();
    pointers?.destroy();
    pointers = undefined;
    events.clear();
    model.destroy();
    stateStore.clear();
    rail = undefined;
    orderedSeats = undefined;
    retryStyle = undefined;
    text.dispose();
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
    if (!marquee.layer.parent) marquee.layer.destroy();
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
    const minHitPx = options.minHitRadiusPx;
    const minHitRadiusWorld =
      minHitPx !== undefined &&
      Number.isFinite(minHitPx) &&
      minHitPx > 0 &&
      view.scale.x > 0
        ? Math.min(80, minHitPx / view.scale.x)
        : 0;
    return space.hit(floor, p, theme, canPickFeatures, minHitRadiusWorld);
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
        tween: focusTween,
        gestureMotion,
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
          // Pixi stage events are not guaranteed on a passive Canvas. Interrupt
          // focus and fit from native input before a pending RAF moves the target.
          el.addEventListener("pointerdown", interrupt, true);
          el.addEventListener("wheel", interrupt, true);
          pipeline.attach(el);
          pointerEvents.attach(el);
        },
        getShapes: () => shapes,
        metersPerUnit,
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
      // A microtask may dispose the viewer between the two async mounts.
      if (closed) {
        mounted.camera.destroy();
        mounted.pointers.destroy();
        return;
      }
      view = mounted.view;
      // Observe the wheel after the camera has accepted and applied its delta.
      app.canvas.addEventListener("wheel", gestureMotion, { passive: true });
      view.on("zoomed", cameraMoved);
      view.on("moved", cameraMoved);
      pointers = mounted.pointers;
      camera = mounted.camera;
      backendInfo = mounted.backendInfo;
      activeBackend = mounted.backendInfo.backend;
    } catch (error) {
      try {
        events.emitError(error);
      } finally {
        destroy();
      }
      throw error;
    }
  }

  const focusTween = createCameraTweenRunner(
    () => ({ width: app.screen.width, height: app.screen.height }),
    (force) => redraw(force),
  );
  function interrupt() {
    if (focusTween.active) {
      focusTween.cancel();
      redraw();
    }
  }
  const focus = createViewerFocus({
    diagnostics: !!diagnostics,
    app,
    view: () => view,
    closed: () => closed,
    floor: () => floor,
    metersPerUnit,
    tween: focusTween,
    finishGesture,
    redraw,
    placeOwner,
    entityIndex,
    model,
  });

  const api = {
    ...layers.api,
    ...text.api,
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
    /** Read the last completed frame without redrawing. */
    getRenderDiagnostics(): ViewerRenderDiagnostics | undefined {
      return closed ? undefined : diagnostics?.lastFrame;
    },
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
    /** Reports a successful idle CPU frame with no queued redraw. */
    onSettle,
    onContextRestored: events.onContextRestored,
    onContextLost: events.onContextLost,
    onRenderError: events.onRenderError,
    get zoom() {
      return camera?.zoom ?? 100;
    },
    panBy(dx: number, dy: number) {
      if (view && Number.isFinite(dx) && Number.isFinite(dy)) {
        cameraMoved();
        if (dx || dy) gestureMotion();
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
    /** Return projected seat IDs inside a closed world-metre rectangle. */
    querySeatIdsInBounds(
      bounds: ViewerBounds,
      opts?: { floorId?: string; pickableOnly?: boolean },
    ): string[] {
      if (closed) return [];
      if (
        !bounds ||
        ![bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ].every(
          Number.isFinite,
        )
      )
        throw new VenueError("INVALID_ARGUMENT", "座位查询范围无效");
      const floorId = opts?.floorId ?? floor;
      if (!floors.has(floorId))
        throw new VenueError("UNKNOWN_FLOOR", "楼层不存在", { floorId });
      return space.querySeatsInRect(floorId, bounds, opts?.pickableOnly);
    },
    /** Local same-row seat spacing in metres, if an adjacent seat exists. */
    getSeatPitchMeters(seatId: string): number | undefined {
      const owner = placeOwner.get(seatId);
      if (!owner || !("num" in owner.target)) return;
      const { target } = owner;
      if (!pitch) {
        const { shape } = entityIndex.get(owner.draw.b.id)!;
        const measured = (measuredPitch ??= new WeakSet());
        if (!measured.has(shape)) {
          indexPitch(shape.list, model.getSeat);
          measured.add(shape);
        }
      }
      return target.numberPitch === undefined
        ? undefined
        : target.numberPitch * metersPerUnit;
    },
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
      cache.dropVisible();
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
    getRenderBackendInfo() {
      return backendInfo
        ? {
            ...backendInfo,
            requested: options.renderBackend ?? "auto",
            fallbackFrom: backendInfo.fallbackFrom?.slice(),
          }
        : undefined;
    },
    getRenderBackend() {
      return activeBackend;
    },
    getViewportMetrics(opts?: {
      padding?: number;
      bottomInset?: number;
    }): ViewerViewportMetrics {
      const scale = view?.scale.x ?? 1;
      return computeViewportMetrics({
        screenWidth: view ? app.screen.width : (host?.clientWidth ?? 0),
        screenHeight: view ? app.screen.height : (host?.clientHeight ?? 0),
        shapes,
        metersPerUnit,
        scale,
        baseScale: camera?.baseScale ?? scale,
        zoom: camera?.zoom ?? 100,
        toGlobal: view ? (p) => view!.toGlobal(p) : undefined,
        padding: opts?.padding,
        bottomInset: opts?.bottomInset,
      });
    },
    projectRowRail(opts?: ProjectRowRailOptions): ProjectedRowRailItem[] {
      if (!view) return [];
      return projectViewerRowRail(
        {
          cache: (rail ??= {}),
          screenWidth: app.screen.width,
          floor: opts?.floorId ?? floor,
          scale: view.scale.x,
          screenHeight: app.screen.height,
          metersPerUnit,
          seats: (orderedSeats ??= Array.from(railSeats.values())),
          source: data.seats,
          placeOwner: allSeats ? undefined : placeOwner,
          toGlobal: (p) => view!.toGlobal(p),
        },
        opts,
      );
    },
    ...focus,
    scale(k: number) {
      if (view && Number.isFinite(k) && k > 0) {
        const before = view.scale.x;
        view.setZoom(before * k, true);
        if (before !== view.scale.x) gestureMotion();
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
