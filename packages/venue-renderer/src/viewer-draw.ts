import { textMargin } from "./text";
import type { Application, Container, Graphics } from "pixi.js";
import type { VenueDocumentView } from "@itagan/venue-model";
import type { CameraContainer } from "./camera";
import type { DrawShape, Palette } from "./shape";
import type { ViewerLabels, ViewerRenderHooks, ViewerTheme } from "./theme";
import type { createViewerCache } from "./viewer-cache";
import type { createSceneLayers } from "./viewer-layers";
import type {
  createOverlayTiles,
  drawViewerGrid,
  drawViewerRoutes,
} from "./viewer-overlays";
import { drawDocumentSpatialLayers } from "./spatial-layer";
import type {
  OverlayLabelMode,
  RouteOverlay,
  ViewerRenderDiagnostics,
} from "./viewer-types";
import type { DetailDiagnostics } from "./layer";
import type { MarkerViewport } from "@itagan/venue-model/markers";

export interface ViewerDiagnosticsState {
  detail?: DetailDiagnostics;
  lastFrame?: ViewerRenderDiagnostics;
}

export interface ViewerFrameContext {
  diagnostics?: ViewerDiagnosticsState;
  app: Application;
  view: CameraContainer;
  data: VenueDocumentView;
  floor: string;
  shapes: DrawShape[];
  colors: Palette;
  selected: Set<string>;
  compact: boolean;
  overscan: number;
  metersPerUnit: number;
  paletteVersion: number;
  contentRevision: number;
  theme: ViewerTheme;
  themeVersion: number;
  labels?: ViewerLabels;
  renderHooks?: ViewerRenderHooks;
  lodOverviewMinSeats: number;
  lodOverviewMaxScale: number;
  moving: boolean;
  dense: boolean;
  settleNumbers: boolean;
  deferNumbers: boolean;
  holdOverview: boolean;
  requestFrame(): void;
  hideNumbers: boolean;
  pitch?: (shape: DrawShape, scale: number, fallback: number) => boolean;
  lodDetailLabelMinScale: number;
  lodOverlayLabelMinScale: number;
  lodRasterMaxScale: number;
  chunkPaintBudgetMs: number | undefined;
  overlayLabelMode?: OverlayLabelMode;
  floorSeatCount: ReadonlyMap<string, number>;
  placeOwner: { has(id: string): boolean };
  getSeat(
    id: string,
  ): { floorId: string; position: { x: number; z: number } } | undefined;
  cache: ReturnType<typeof createViewerCache>;
  layer: Container;
  marks: Graphics;
  gridLayer: Graphics;
  roomLayer: Graphics;
  featuresLayer: Graphics;
  routeLayer: Graphics;
  overlayLayer: Container;
  overlays: ReturnType<typeof createOverlayTiles>;
  layers: ReturnType<typeof createSceneLayers>;
  showGrid: boolean;
  routes: ReadonlyMap<string, RouteOverlay[]>;
  routeVersion: number;
  renderedGridKey: string;
  renderedRouteKey: string;
  renderedSpatialKey: string;
  drawGrid: typeof drawViewerGrid;
  drawRoutes: typeof drawViewerRoutes;
  screenOverlay?: {
    draw(frame: MarkerViewport, canvas: HTMLCanvasElement): void;
  };
}

/**
 * Render one viewer frame (overview or detail venue pass, grid, spatial layers,
 * routes, overlays, user layers, and screen overlay). Returns updated cache keys.
 */
export function renderViewerFrame(ctx: ViewerFrameContext) {
  const {
    app,
    view,
    floor,
    metersPerUnit,
    theme,
    cache,
    layer,
    marks,
    diagnostics,
  } = ctx;
  const start = diagnostics ? performance.now() : 0;
  let cpuDetailMs = 0;
  let paintedChunks = 0,
    paintedSeats = 0;
  let rowTextureWrites = 0;
  let rowTextureWritePixels = 0;
  const scale = view.scale.x;
  const overviewMode =
    (ctx.floorSeatCount.get(floor) ?? 0) >= ctx.lodOverviewMinSeats &&
    (ctx.holdOverview || scale < ctx.lodOverviewMaxScale);
  const region = `${scale}|${Math.floor(-view.x / ctx.overscan)}|${Math.floor(-view.y / ctx.overscan)}|${Math.floor((app.screen.width - view.x) / ctx.overscan)}|${Math.floor((app.screen.height - view.y) / ctx.overscan)}\0${floor}`;
  const detail =
    !ctx.hideNumbers &&
    (!!ctx.pitch || scale + 1e-8 >= ctx.lodDetailLabelMinScale);
  const drawKey = `${ctx.paletteVersion}|${ctx.contentRevision}|${overviewMode}|${detail}|${ctx.moving}|${ctx.deferNumbers}|${region}`;
  // Immediate focus/fit retains synchronous detail for callers applying a patch next frame.
  if (
    ctx.holdOverview &&
    ctx.compact &&
    ctx.deferNumbers &&
    !ctx.renderHooks?.drawSeat &&
    !ctx.renderHooks?.drawSeatCanvas &&
    scale >= ctx.lodDetailLabelMinScale * 0.65
  )
    cache.prepareDigits(theme, floor);
  if (overviewMode) cache.restoringDetail = ctx.holdOverview;
  if (drawKey !== cache.lastDrawKey) {
    const detailStart = diagnostics ? performance.now() : 0;
    if (diagnostics) diagnostics.detail = undefined;
    marks.clear();
    const progressive = cache.restoringDetail && cache.overview.sprite.visible;
    let pending = false;
    // Free the outgoing layer before allocating its replacement, except
    // during progressive detail where the atlas is still the backdrop.
    if (
      overviewMode &&
      (ctx.compact || cache.limits.releaseInactive) &&
      layer.visible
    )
      cache.releaseDetail();
    if (!overviewMode) {
      if (!progressive && cache.limits.releaseInactive && cache.overview.pixels)
        cache.releaseOverview();
      layer.visible = true;
      const blocks = cache.visibleBlocks(
        floor,
        view,
        region,
        textMargin(theme.text),
      );
      const metrics: DetailDiagnostics | undefined = diagnostics
        ? {
            raster: 0,
            vector: 0,
            painted: 0,
            seatsPainted: 0,
            pending: 0,
            labelsDeferred: false,
            eligible: false,
            skips: {},
            rowTextureWrites: 0,
            rowTextureWritePixels: 0,
          }
        : undefined;
      pending = cache.painted.draw(
        app,
        view,
        blocks,
        ctx.colors,
        ctx.selected,
        detail,
        undefined,
        false,
        theme,
        ctx.labels,
        ctx.renderHooks,
        ctx.lodRasterMaxScale,
        ctx.themeVersion,
        {
          pitch: ctx.pitch,
          budgetMs: ctx.chunkPaintBudgetMs,
          fallback: ctx.lodDetailLabelMinScale,
          incremental: progressive && (ctx.compact || blocks.length > 6),
          moving: ctx.moving,
          dense: ctx.dense,
          settleNumbers: ctx.settleNumbers,
          deferNumbers: ctx.deferNumbers,
          diagnostics: metrics,
        },
      );
      if (diagnostics && metrics) {
        diagnostics.detail = metrics;
        paintedChunks = metrics.painted;
        paintedSeats = metrics.seatsPainted;
        rowTextureWrites = metrics.rowTextureWrites;
        rowTextureWritePixels = metrics.rowTextureWritePixels;
      }
    }
    // Keep the atlas under unfinished detail. Each pass reads current state,
    // so interrupted transitions never replay work for a previous viewport.
    if (overviewMode || (pending && progressive)) {
      cache.refreshOverview(
        floor,
        ctx.shapes,
        ctx.colors,
        theme,
        ctx.paletteVersion,
        ctx.themeVersion,
      );
      layer.visible = pending;
      for (const id of ctx.selected) {
        const seat = ctx.getSeat(id);
        if (!seat || !ctx.placeOwner.has(id) || seat.floorId !== floor)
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
      if (cache.limits.releaseInactive && cache.overview.pixels)
        cache.releaseOverview();
      cache.overview.sprite.visible = false;
    }
    if (!overviewMode) cache.restoringDetail = progressive && pending;
    if (pending) ctx.requestFrame();
    cache.lastDrawKey = pending ? "" : drawKey;
    if (diagnostics) cpuDetailMs = performance.now() - detailStart;
  }
  const renderedGridKey = ctx.gridLayer.renderable
    ? ctx.drawGrid(
        ctx.gridLayer,
        view,
        ctx.showGrid,
        app.screen.width,
        app.screen.height,
        metersPerUnit,
        theme.gridColor ?? "#dce5f2",
        ctx.renderedGridKey,
      )
    : ctx.renderedGridKey;
  const renderedSpatialKey =
    ctx.roomLayer.renderable || ctx.featuresLayer.renderable
      ? drawDocumentSpatialLayers(
          ctx.roomLayer,
          ctx.featuresLayer,
          ctx.data,
          floor,
          metersPerUnit,
          scale,
          ctx.renderedSpatialKey,
          theme,
          ctx.themeVersion,
          ctx.roomLayer.renderable,
          ctx.featuresLayer.renderable,
        )
      : ctx.renderedSpatialKey;
  const renderedRouteKey = ctx.routeLayer.renderable
    ? ctx.drawRoutes(
        ctx.routeLayer,
        view,
        ctx.routes.get(floor) ?? [],
        ctx.routeVersion,
        metersPerUnit,
        ctx.renderedRouteKey,
        theme.routeColor,
      )
    : ctx.renderedRouteKey;
  if (ctx.overlayLayer.renderable)
    ctx.overlays.draw(
      view,
      floor,
      ctx.overscan,
      app.screen.width,
      app.screen.height,
      theme,
      ctx.lodOverlayLabelMinScale,
      (ctx.overlayLabelMode ?? "canvas") === "canvas",
    );
  ctx.layers.draw(floor, app.screen);
  ctx.screenOverlay?.draw(
    {
      floorId: floor,
      originX: view.x,
      originY: view.y,
      scale,
      width: app.screen.width,
      height: app.screen.height,
    },
    app.canvas,
  );
  app.render();
  if (diagnostics) {
    const metrics = diagnostics.detail;
    const rowRasterChunks = metrics?.raster ?? 0;
    const vectorChunks = metrics?.vector ?? 0;
    const hasOverview = cache.overview.sprite.visible;
    const pendingChunks = metrics?.pending ?? 0;
    const modeCount =
      Number(hasOverview) +
      Number(rowRasterChunks > 0) +
      Number(vectorChunks > 0);
    const detailMode =
      modeCount > 1
        ? "mixed"
        : hasOverview
          ? "overview"
          : rowRasterChunks
            ? "rowRaster"
            : "vector";
    const seatLabels =
      !detail || (ctx.pitch && metrics && !metrics.eligible && !hasOverview)
        ? "hidden"
        : hasOverview || metrics?.labelsDeferred
          ? "deferred"
          : rowRasterChunks || vectorChunks
            ? "visible"
            : "hidden";
    diagnostics.lastFrame = Object.freeze({
      detailMode,
      seatLabels,
      cpuFrameMs: performance.now() - start,
      cpuDetailMs,
      paintedChunks,
      paintedSeats,
      pendingChunks,
      rowRasterChunks,
      vectorChunks,
      rowTextureBytes: cache.painted.pixels() * 4,
      rowTextureLimitBytes: cache.limits.rowBytes,
      rowCacheSkippedReasons: Object.freeze(metrics?.skips ?? {}),
      rowTextureWrites,
      rowTextureWritePixels,
    });
  }
  return { renderedGridKey, renderedRouteKey, renderedSpatialKey };
}
