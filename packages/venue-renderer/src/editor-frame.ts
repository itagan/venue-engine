import { createFrameQueue } from "./frame";

/** Both editors paint on demand. A restored context needs a frame even if the model is unchanged. */
export function editorFrames(
  paint: () => void,
  cancelGesture: () => void,
  restore?: () => void,
) {
  const events = new AbortController();
  const queue = createFrameQueue(paint);
  let lost = false;
  return {
    attach(canvas: HTMLCanvasElement) {
      const config = { signal: events.signal };
      canvas.addEventListener(
        "webglcontextlost",
        (event) => {
          event.preventDefault();
          lost = true;
          queue.cancel();
          cancelGesture();
        },
        config,
      );
      canvas.addEventListener(
        "webglcontextrestored",
        () => {
          lost = false;
          restore?.();
          queue.request();
        },
        config,
      );
      for (const type of [
        "pointerdown",
        "pointermove",
        "wheel",
        "keydown",
      ] as const)
        canvas.addEventListener(
          type,
          (event) => {
            if (lost) event.stopImmediatePropagation();
          },
          { ...config, capture: true },
        );
      document.addEventListener(
        "visibilitychange",
        () => {
          if (document.hidden) cancelGesture();
        },
        config,
      );
    },
    request() {
      if (!lost) queue.request();
    },
    cancel: queue.cancel,
    destroy() {
      events.abort();
      queue.destroy();
    },
  };
}
