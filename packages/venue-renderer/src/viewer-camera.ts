import type { Application } from "pixi.js";
import type { CameraContainer } from "./camera";
import { createCameraTweenRunner } from "./camera-tween";
import type { ViewerCameraOptions } from "./theme";
import type { DrawShape } from "./shape";
import type { FitOptions } from "./viewer-types";
import { computeFitSceneFrame } from "./layer";

/** Resize preserves the world centre in detail mode and refits an overview. */
export function bindViewerCamera(
  app: Application,
  view: CameraContainer,
  host: HTMLElement,
  options: ViewerCameraOptions | undefined,
  shapes: () => DrawShape[],
  invalidate: () => void,
  redraw: (force?: boolean) => void,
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
  function fit(fitOptions?: FitOptions) {
    const frame = computeFitSceneFrame(app, shapes(), undefined, fitOptions);
    base = frame.scale;
    tween.apply(view, frame, fitOptions);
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
