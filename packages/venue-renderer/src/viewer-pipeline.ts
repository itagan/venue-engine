import { createFrameQueue } from "./frame";

/** Own scheduling and WebGL transitions. Restoration completes only after a successful paint. */
export function createViewerPipeline(
  compact: boolean,
  port: {
    paint(): void;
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
  let viewportDirty = false;
  let binding: AbortController | undefined;
  const queue = createFrameQueue(() => {
    const notify = viewportDirty;
    viewportDirty = false;
    try {
      port.paint();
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
      restored.forEach((fn) => fn());
    }
    if (binding && !state.lost) port.afterPaint();
    if (binding && !state.lost && notify) port.viewport();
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
        lost.forEach((fn) => fn());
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
    destroy() {
      binding?.abort();
      binding = undefined;
      queue.destroy();
      lost.clear();
      restored.clear();
    },
  };
}
