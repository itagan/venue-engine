import type { Application } from "pixi.js";
import type { CameraContainer } from "./camera";
import { createCameraTweenRunner } from "./camera-tween";
import type { ViewerCameraOptions } from "./theme";
import type { DrawShape } from "./shape";
import type {
  FitOptions,
  ViewerBounds,
  ViewerViewportMetrics,
} from "./viewer-types";
import { computeFitSceneFrame, computeSceneWorldBounds } from "./layer";

/**
 * Ignore DOM Event / non-plain arguments (e.g. `@click="viewer.fit"`) and
 * normalize numeric `FitOptions` fields so invalid values never corrupt camera state.
 */
export function sanitizeFitOptions(
  fitOptions?: FitOptions | Event,
): FitOptions | undefined {
  if (!fitOptions || typeof fitOptions !== "object") return undefined;
  if (
    (typeof Event !== "undefined" && fitOptions instanceof Event) ||
    "isTrusted" in fitOptions ||
    "currentTarget" in fitOptions
  ) {
    return undefined;
  }
  const out: FitOptions = {};
  if (
    typeof fitOptions.padding === "number" &&
    Number.isFinite(fitOptions.padding)
  ) {
    out.padding = Math.max(0, fitOptions.padding);
  }
  if (
    typeof fitOptions.bottomInset === "number" &&
    Number.isFinite(fitOptions.bottomInset)
  ) {
    out.bottomInset = Math.max(0, fitOptions.bottomInset);
  }
  if (
    typeof fitOptions.maxZoom === "number" &&
    Number.isFinite(fitOptions.maxZoom) &&
    fitOptions.maxZoom > 0
  ) {
    out.maxZoom = fitOptions.maxZoom;
  }
  if (
    typeof fitOptions.durationMs === "number" &&
    Number.isFinite(fitOptions.durationMs)
  ) {
    out.durationMs = Math.max(0, fitOptions.durationMs);
  }
  if (fitOptions.easing !== undefined) {
    out.easing = fitOptions.easing;
  }
  if (
    fitOptions.bounds &&
    Number.isFinite(fitOptions.bounds.minX) &&
    Number.isFinite(fitOptions.bounds.maxX) &&
    Number.isFinite(fitOptions.bounds.minZ) &&
    Number.isFinite(fitOptions.bounds.maxZ) &&
    fitOptions.bounds.minX <= fitOptions.bounds.maxX &&
    fitOptions.bounds.minZ <= fitOptions.bounds.maxZ
  ) {
    out.bounds = {
      minX: fitOptions.bounds.minX,
      maxX: fitOptions.bounds.maxX,
      minZ: fitOptions.bounds.minZ,
      maxZ: fitOptions.bounds.maxZ,
    };
  }
  return out;
}

/** Resize preserves the world centre in detail mode and refits an overview. */
export function bindViewerCamera(
  app: Application,
  view: CameraContainer,
  host: HTMLElement,
  options: ViewerCameraOptions | undefined,
  shapes: () => DrawShape[],
  invalidate: () => void,
  redraw: (force?: boolean) => void,
  metersPerUnit = 1,
) {
  let width = 0,
    height = 0,
    base = 1;
  const tween = createCameraTweenRunner(
    () => ({ width: app.screen.width, height: app.screen.height }),
    redraw,
  );
  function applyCameraOptions(next?: ViewerCameraOptions) {
    const zoomEnabled = next?.zoom ?? true;
    const allowWheel = next?.wheel ?? zoomEnabled;
    const allowTrackpad = next?.trackpadPinch ?? zoomEnabled;
    view.clampZoom({
      minScale: next?.minScale ?? 0.001,
      maxScale: next?.maxScale ?? 10,
    });
    view.setWheelOptions({ wheel: allowWheel, trackpadPinch: allowTrackpad });
    const clamped = Math.min(
      next?.maxScale ?? 10,
      Math.max(next?.minScale ?? 0.001, view.scale.x),
    );
    if (clamped !== view.scale.x) {
      view.setZoom(clamped, true);
      redraw();
    }
  }
  const zoomEnabled = options?.zoom ?? true;
  view.clampZoom({
    minScale: options?.minScale ?? 0.001,
    maxScale: options?.maxScale ?? 10,
  });
  view.wheel(app.canvas, {
    wheel: options?.wheel ?? zoomEnabled,
    trackpadPinch: options?.trackpadPinch ?? zoomEnabled,
  });
  view.on("zoomed", redraw);
  view.on("moved", redraw);
  function fit(fitOptions?: FitOptions | Event) {
    const safeOptions = sanitizeFitOptions(fitOptions);
    const scaledOptions =
      safeOptions?.bounds && Number.isFinite(metersPerUnit) && metersPerUnit > 0
        ? {
            ...safeOptions,
            bounds: {
              minX: safeOptions.bounds.minX / metersPerUnit,
              maxX: safeOptions.bounds.maxX / metersPerUnit,
              minZ: safeOptions.bounds.minZ / metersPerUnit,
              maxZ: safeOptions.bounds.maxZ / metersPerUnit,
            },
          }
        : safeOptions;
    const frame = computeFitSceneFrame(app, shapes(), undefined, scaledOptions);
    base = frame.scale;
    tween.apply(view, frame, safeOptions);
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h || (width === w && height === h)) return;
    const scale = view.scale.x;
    const center = view.center;
    const refit =
      !width || Math.abs(scale - base) / Math.max(base, 0.001) < 0.05;
    width = w;
    height = h;
    invalidate();
    app.renderer.resize(w, h);
    view.resize(w, h);
    if (refit) fit();
    else {
      view.setZoom(scale, false);
      view.moveCenter(center.x, center.y);
      redraw();
    }
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  return {
    fit,
    setCameraOptions: applyCameraOptions,
    get baseScale() {
      return base;
    },
    get zoom() {
      return Math.round((view.scale.x / base) * 100);
    },
    destroy() {
      tween.cancel();
      observer.disconnect();
      view.off("zoomed", redraw);
      view.off("moved", redraw);
    },
  };
}

export interface ComputeViewportMetricsParams {
  screenWidth: number;
  screenHeight: number;
  shapes: DrawShape[];
  metersPerUnit: number;
  scale: number;
  baseScale: number;
  zoom: number;
  toGlobal?: (p: { x: number; y: number }) => { x: number; y: number };
  padding?: number;
  bottomInset?: number;
}

/** Compute screen/world content bounds and overflow flags for the active floor. */
export function computeViewportMetrics(
  params: ComputeViewportMetricsParams,
): ViewerViewportMetrics {
  const { screenWidth: screenW, screenHeight: screenH, scale } = params;
  const pad = Math.max(0, params.padding ?? 0);
  const inset = Math.max(0, Math.min(screenH * 0.7, params.bottomInset ?? 0));
  const availW = Math.max(0, screenW - pad * 2);
  const availH = Math.max(0, screenH - pad * 2 - inset);
  const raw = computeSceneWorldBounds(params.shapes);
  const hasContent = Number.isFinite(raw.minX);
  const worldBounds: ViewerBounds = hasContent
    ? {
        minX: raw.minX * params.metersPerUnit,
        maxX: raw.maxX * params.metersPerUnit,
        minZ: raw.minY * params.metersPerUnit,
        maxZ: raw.maxY * params.metersPerUnit,
      }
    : { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  let screenBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  if (hasContent && params.toGlobal) {
    const tl = params.toGlobal({ x: raw.minX, y: raw.minY });
    const br = params.toGlobal({ x: raw.maxX, y: raw.maxY });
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
    (params.toGlobal !== undefined &&
      (screenBounds.minX < pad - 0.5 ||
        screenBounds.maxX > screenW - pad + 0.5));
  const overflowsY =
    contentH > availH + 0.5 ||
    (params.toGlobal !== undefined &&
      (screenBounds.minY < pad - 0.5 ||
        screenBounds.maxY > screenH - pad - inset + 0.5));
  return {
    zoom: params.zoom,
    scale,
    baseScale: params.baseScale,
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
}
