import { createGestures, type GesturePort } from "@itagan/venue-interaction";
import type { CameraContainer } from "./camera";

const PENDING_TAP_MAX_AGE_MS = 500;
const PENDING_TAP_MAX_DIST_PX = 24;

// DOM capture and viewport projection stay outside the headless state machine.
export function bindPointers(
  canvas: HTMLCanvasElement,
  view: CameraContainer,
  sync: () => void,
  options: Omit<GesturePort<PointerEvent>, "camera">,
) {
  const events = new AbortController();
  const config = { signal: events.signal };
  // Decouple gesture recognition (pointerup) from pick commitment (click):
  // firing host `tap` inside native `click` prevents trailing clicks from
  // penetrating newly mounted modal overlays while preserving User Activation.
  let pendingTap: { event: PointerEvent; time: number } | undefined;
  const gestures = createGestures<PointerEvent>({
    ...options,
    tap: options.tap
      ? (e) => {
          pendingTap = { event: e, time: Date.now() };
        }
      : undefined,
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
      pendingTap = undefined;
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
  canvas.addEventListener(
    "click",
    (e) => {
      if (!pendingTap) return;
      const { event: tapEvent, time } = pendingTap;
      pendingTap = undefined;
      if (e.button !== 0) return;
      if (e.isTrusted && e.detail === 0) return;
      if (Date.now() - time > PENDING_TAP_MAX_AGE_MS) return;
      if (
        Math.hypot(e.clientX - tapEvent.clientX, e.clientY - tapEvent.clientY) >
        PENDING_TAP_MAX_DIST_PX
      )
        return;
      options.tap?.(tapEvent);
    },
    config,
  );
  canvas.addEventListener(
    "pointercancel",
    (e) => {
      pendingTap = undefined;
      gestures.cancel(e.pointerId);
    },
    config,
  );
  // Release capture after pointerup fires lostpointercapture BEFORE click;
  // never clear pendingTap here or every captured tap's click is dropped.
  canvas.addEventListener(
    "lostpointercapture",
    (e) => {
      gestures.cancel(e.pointerId);
    },
    config,
  );
  window.addEventListener(
    "blur",
    () => {
      pendingTap = undefined;
      gestures.cancel();
    },
    config,
  );
  return {
    cancel: () => {
      pendingTap = undefined;
      gestures.cancel();
    },
    destroy() {
      pendingTap = undefined;
      events.abort();
      gestures.cancel();
    },
  };
}
