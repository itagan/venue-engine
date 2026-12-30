import { createFrameQueue } from "./frame";

/** Own scheduling and WebGL transitions. Restoration completes only after a successful paint. */
export function createViewerPipeline(
  compact: boolean,
  port: {
    /** Return true after submitting a frame with no active motion. */
    paint(): boolean | undefined;
    afterPaint(): void;
    viewport(): void;
    resetInput(): void;
    rebuild(): void;
    trim(): void;
    error(error: unknown): void;
  },
) {
  const state = {
    lost: false,
    recovering: false,
    draws: 0,
    losses: 0,
    restores: 0,
  };
  const restored = new Set<() => void>();
  const lost = new Set<() => void>();
  let settled: Set<() => void> | null | undefined;
  let viewportDirty = false;
  let binding: AbortController | undefined;
  function dispatch(listeners: Set<() => void>) {
    const wasLost = state.lost;
    for (const fn of [...listeners]) {
      if (!binding || state.lost !== wasLost) break;
      if (!listeners.has(fn)) continue;
      try {
        fn();
      } catch (error) {
        port.error(error);
      }
    }
  }
  const queue = createFrameQueue(() => {
    const notify = viewportDirty;
    viewportDirty = false;
    let idle;
    try {
      idle = port.paint();
    } catch (error) {
      viewportDirty ||= notify;
      port.error(error);
      return;
    }
    if (!binding || state.lost) return;
    state.draws++;
    if (state.recovering) {
      state.recovering = false;
      state.restores++;
      dispatch(restored);
    }
    if (binding && !state.lost) port.afterPaint();
    if (binding && !state.lost && notify) port.viewport();
    if (
      idle &&
      settled?.size &&
      binding &&
      !state.lost &&
      !queue.pending &&
      !(compact && document.hidden)
    ) {
      dispatch(settled);
    }
  });
  function redraw(notify = false) {
    viewportDirty ||= notify;
    if (binding && !state.lost && !(compact && document.hidden))
      queue.request();
  }
  function attach(canvas: HTMLCanvasElement) {
    binding = new AbortController();
    const options = { signal: binding.signal };
    canvas.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        if (state.lost) return;
        state.lost = true;
        state.losses++;
        state.recovering = false;
        queue.cancel();
        port.resetInput();
        dispatch(lost);
      },
      options,
    );
    canvas.addEventListener(
      "webglcontextrestored",
      () => {
        if (!state.lost) return;
        state.lost = false;
        state.recovering = true;
        port.rebuild();
        redraw(true);
      },
      options,
    );
    if (compact)
      document.addEventListener(
        "visibilitychange",
        () => {
          if (document.hidden) {
            queue.cancel();
            port.trim();
          } else redraw(true);
        },
        options,
      );
  }
  return {
    state,
    redraw,
    attach,
    lost,
    restored,
    onSettle(listener: () => void) {
      if (settled === null) return () => {};
      const listeners = (settled ??= new Set());
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      binding?.abort();
      binding = undefined;
      queue.destroy();
      lost.clear();
      restored.clear();
      settled?.clear();
      settled = null;
    },
  };
}
