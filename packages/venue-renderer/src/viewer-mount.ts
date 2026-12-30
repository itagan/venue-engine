import type { Application, Container } from "pixi.js";
import { CameraContainer } from "./camera";
import { resolveRenderResolution } from "./cache-budget";
import {
  initPixiAppWithFallback,
  type RenderBackendInfo,
  type RenderBackendPreference,
} from "./render-adapter";
import { bindPointers } from "./pointers";
import type { createCameraTweenRunner } from "./camera-tween";
import { bindViewerCamera } from "./viewer-camera";
import type { DrawShape } from "./shape";
import type { ViewerCameraOptions, ViewerGestureOptions } from "./theme";
import type { createViewerMarquee } from "./viewer-marquee";

export interface ViewerMountParams {
  app: Application;
  element: HTMLElement;
  tween: ReturnType<typeof createCameraTweenRunner>;
  gestureMotion: () => void;
  compact: boolean;
  maxResolution?: number;
  renderBackend?: RenderBackendPreference;
  onRenderBackendChange?: (info: RenderBackendInfo) => void;
  canvasAriaLabel?: string;
  background?: string;
  screenOverlayLayer?: Container;
  marquee: ReturnType<typeof createViewerMarquee>;
  cameraOptions?: ViewerCameraOptions;
  getCameraOptions?: () => ViewerCameraOptions | undefined;
  gestureOptions?: ViewerGestureOptions;
  attachLayers: (view: CameraContainer) => void;
  attachCanvas: (canvas: HTMLCanvasElement) => void;
  getShapes: () => DrawShape[];
  metersPerUnit?: number;
  dropVisible: () => void;
  redraw: (notify?: boolean) => void;
  onTap: (e: PointerEvent) => void;
  isClosed: () => boolean;
}

/**
 * Initialize the PixiJS WebGL canvas, stage hierarchy, pointer bindings,
 * and camera controller for `createPixiViewer`.
 */
export async function mountViewerCanvas(params: ViewerMountParams) {
  const { app, element } = params;
  const backendInfo = await initPixiAppWithFallback(app, {
    compact: params.compact,
    resolution: resolveRenderResolution(params.maxResolution, params.compact),
    preference: params.renderBackend,
  });
  if (params.isClosed()) {
    app.destroy(true);
    return undefined;
  }
  const canvas = app.canvas;
  params.attachCanvas(canvas);
  params.onRenderBackendChange?.(backendInfo);
  if (params.isClosed()) return undefined;
  if (params.canvasAriaLabel) {
    canvas.setAttribute("aria-label", params.canvasAriaLabel);
  }
  element.appendChild(canvas);
  const view = new CameraContainer();
  app.stage.addChild(view);
  if (params.screenOverlayLayer) {
    app.stage.addChild(params.screenOverlayLayer);
  }
  app.stage.addChild(params.marquee.layer);
  if (params.background) {
    app.renderer.background.color = params.background;
  }
  params.attachLayers(view);
  const pointers = bindPointers(
    canvas,
    view,
    () => {
      params.gestureMotion();
      params.redraw(true);
    },
    {
      pan: params.cameraOptions?.pan,
      getCameraOptions: () =>
        params.getCameraOptions?.() ?? params.cameraOptions,
      mouseTapSlop: params.gestureOptions?.mouseTapSlop,
      touchTapSlop: params.gestureOptions?.touchTapSlop,
      marquee: params.marquee.port,
      tap: params.onTap,
    },
  );
  // Pointer bindings include a window listener. Until mount resolves the
  // viewer cannot release it if camera setup or the first redraw fails.
  let camera: ReturnType<typeof bindViewerCamera> | undefined;
  try {
    camera = bindViewerCamera(
      app,
      view,
      element,
      params.cameraOptions,
      params.getShapes,
      params.dropVisible,
      () => params.redraw(true),
      params.metersPerUnit,
      params.tween,
    );
    params.redraw(true);
    return { canvas, view, pointers, camera, backendInfo };
  } catch (error) {
    camera?.destroy();
    pointers.destroy();
    throw error;
  }
}

export function buildViewerTextureBudget<
  U extends Record<string, unknown>,
>(input: {
  compact: boolean;
  closed: boolean;
  lost: boolean;
  recovering: boolean;
  initialized: boolean;
  draws: number;
  losses: number;
  restores: number;
  peakBytes: number;
  warningBytes: number;
  canvas?: HTMLCanvasElement;
  usage: U;
}) {
  return {
    compact: input.compact,
    status: (input.closed
      ? "disposed"
      : input.lost
        ? "lost"
        : input.recovering
          ? "restoring"
          : !input.initialized
            ? "idle"
            : "ready") as "disposed" | "lost" | "restoring" | "idle" | "ready",
    draws: input.draws,
    losses: input.losses,
    restores: input.restores,
    peakBytes: input.peakBytes,
    warningBytes: input.warningBytes,
    canvasBytes: (input.canvas?.width ?? 0) * (input.canvas?.height ?? 0) * 4,
    ...input.usage,
  };
}
