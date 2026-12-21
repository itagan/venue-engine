import { createGestures, type GesturePort } from "@itagan/venue-interaction";
import type { CameraContainer } from "./camera";

// DOM capture and viewport projection stay outside the headless state machine.
export function bindPointers(
  canvas: HTMLCanvasElement,
  view: CameraContainer,
  sync: () => void,
  options: Omit<GesturePort<PointerEvent>, "camera">,
) {
  const events = new AbortController();
  const config = { signal: events.signal };
  const gestures = createGestures<PointerEvent>({
    ...options,
    camera({ from, to, factor }) {
      const bounds = canvas.getBoundingClientRect();
      const start = view.local(bounds, from.x, from.y);
      const end = view.local(bounds, to.x, to.y);
      const anchor = view.toWorld(start.x, start.y);
      if (factor !== 1) view.setZoom(view.scale.x * factor, false);
      view.position.set(
        end.x - anchor.x * view.scale.x,
        end.y - anchor.y * view.scale.y,
      );
      sync();
    },
  });
  canvas.style.touchAction = "none";
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (
        gestures.begin(e) &&
        canvas.hasPointerCapture(e.pointerId) === false &&
        e.isTrusted
      )
        canvas.setPointerCapture(e.pointerId);
    },
    config,
  );
  canvas.addEventListener("pointermove", gestures.move, config);
  canvas.addEventListener("pointerup", gestures.end, config);
  for (const name of ["pointercancel", "lostpointercapture"] as const)
    canvas.addEventListener(name, (e) => gestures.cancel(e.pointerId), config);
  window.addEventListener("blur", () => gestures.cancel(), config);
  return {
    cancel: () => gestures.cancel(),
    destroy() {
      events.abort();
      gestures.cancel();
    },
  };
}
