export interface CameraState2D {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** Standard cubic ease-out curve in [0, 1]. */
export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Interpolate between two 2D camera states using world-center and log-scale
 * interpolation so large zoom transitions stay straight without drifting.
 */
export function interpolateCamera2D(
  from: CameraState2D,
  to: CameraState2D,
  progress: number,
  viewportWidth: number,
  viewportHeight: number,
  easing: (t: number) => number = easeOutCubic,
): CameraState2D {
  const eased = Math.max(
    0,
    Math.min(1, easing(Math.max(0, Math.min(1, progress)))),
  );
  if (eased >= 1) return { ...to };
  if (eased <= 0) return { ...from };

  const safeFromScale = Math.max(0.01, from.scale);
  const safeToScale = Math.max(0.01, to.scale);
  const nextScale = Math.exp(
    Math.log(safeFromScale) +
      (Math.log(safeToScale) - Math.log(safeFromScale)) * eased,
  );

  const fromCx = from.x + viewportWidth / (2 * safeFromScale);
  const fromCy = from.y + viewportHeight / (2 * safeFromScale);
  const toCx = to.x + viewportWidth / (2 * safeToScale);
  const toCy = to.y + viewportHeight / (2 * safeToScale);

  const nextCx = fromCx + (toCx - fromCx) * eased;
  const nextCy = fromCy + (toCy - fromCy) * eased;

  return {
    x: nextCx - viewportWidth / (2 * nextScale),
    y: nextCy - viewportHeight / (2 * nextScale),
    scale: nextScale,
  };
}

export interface TweenableCamera {
  readonly scale: { readonly x: number };
  readonly center: { readonly x: number; readonly y: number };
  setZoom(scale: number, center?: boolean): unknown;
  moveCenter(x: number, y: number): unknown;
  once?(event: string, fn: () => void): unknown;
  off?(event: string, fn: () => void): unknown;
}

export interface CameraTweenOptions {
  durationMs?: number;
  easing?: (t: number) => number;
  onComplete?: () => void;
  onCancel?: () => void;
}

/**
 * Shared `requestAnimationFrame` camera tween runner using `interpolateCamera2D`.
 * Automatically cancels any prior tween or when the user begins interacting.
 */
export function createCameraTweenRunner(
  getScreenSize: () => { width: number; height: number },
  redraw: (force?: boolean) => void,
) {
  let rafId: number | undefined;
  let activeView: TweenableCamera | undefined;
  let cancelListener: (() => void) | undefined;
  let activeOnCancel: (() => void) | undefined;

  function cleanup() {
    if (rafId !== undefined && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
    }
    rafId = undefined;
    if (activeView && cancelListener) {
      activeView.off?.("pointerdown", cancelListener);
      activeView.off?.("wheel", cancelListener);
    }
    activeView = undefined;
    cancelListener = undefined;
  }

  function cancel() {
    const onCancel = activeOnCancel;
    activeOnCancel = undefined;
    cleanup();
    onCancel?.();
  }

  function apply(
    view: TweenableCamera,
    frame: { scale: number; cx: number; cy: number },
    options?: number | CameraTweenOptions,
  ) {
    cancel();
    const opts =
      typeof options === "number" ? { durationMs: options } : (options ?? {});
    const durationMs = opts.durationMs ?? 0;
    const { width: w, height: h } = getScreenSize();
    if (
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      typeof requestAnimationFrame !== "function" ||
      w <= 0 ||
      h <= 0
    ) {
      view.setZoom(frame.scale, false);
      view.moveCenter(frame.cx, frame.cy);
      redraw(true);
      opts.onComplete?.();
      return;
    }

    const fromScale = Math.max(0.001, view.scale.x);
    const from: CameraState2D = {
      x: view.center.x - w / (2 * fromScale),
      y: view.center.y - h / (2 * fromScale),
      scale: fromScale,
    };
    const toScale = Math.max(0.001, frame.scale);
    const to: CameraState2D = {
      x: frame.cx - w / (2 * toScale),
      y: frame.cy - h / (2 * toScale),
      scale: toScale,
    };

    const startTime =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    activeView = view;
    activeOnCancel = opts.onCancel;
    cancelListener = () => cancel();
    view.once?.("pointerdown", cancelListener);
    view.once?.("wheel", cancelListener);

    const tick = (now: number) => {
      if (activeView !== view) return;
      const elapsed = Math.max(0, now - startTime);
      const progress = Math.min(1, elapsed / durationMs);
      const next = interpolateCamera2D(from, to, progress, w, h, opts.easing);
      const s = Math.max(0.001, next.scale);
      view.setZoom(s, false);
      view.moveCenter(next.x + w / (2 * s), next.y + h / (2 * s));
      redraw(true);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        activeOnCancel = undefined;
        cleanup();
        opts.onComplete?.();
      }
    };
    rafId = requestAnimationFrame(tick);
  }

  return {
    apply,
    cancel,
    get active() {
      return activeView !== undefined;
    },
  };
}
