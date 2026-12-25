import { createGestures, type GesturePort } from "@itagan/venue-interaction";
import type { CameraContainer } from "./camera";
import type { ViewerCameraOptions } from "./theme";

const PENDING_TAP_MAX_AGE_MS = 500;
const PENDING_TAP_MAX_DIST_PX = 24;

export interface PointerMarqueePort {
  isActive(e: PointerEvent): boolean;
  minDistance?: number;
  start?(e: PointerEvent): void;
  move(
    from: { x: number; y: number },
    to: { x: number; y: number },
    e: PointerEvent,
  ): void;
  end(
    from: { x: number; y: number },
    to: { x: number; y: number },
    e: PointerEvent,
  ): void;
  cancel(): void;
}

// DOM capture and viewport projection stay outside the headless state machine.
export function bindPointers(
  canvas: HTMLCanvasElement,
  view: CameraContainer,
  sync: () => void,
  options: Omit<GesturePort<PointerEvent>, "camera"> & {
    marquee?: PointerMarqueePort;
    getCameraOptions?: () => ViewerCameraOptions | undefined;
  },
) {
  const { marquee, getCameraOptions, ...gestureOptions } = options;
  const events = new AbortController();
  const config = { signal: events.signal };
  // Decouple gesture recognition (pointerup) from pick commitment (click):
  // firing host `tap` inside native `click` prevents trailing clicks from
  // penetrating newly mounted modal overlays while preserving User Activation.
  let pendingTap: { event: PointerEvent; time: number } | undefined;
  let dragMarquee:
    | { pointerId: number; startX: number; startY: number; moved: boolean }
    | undefined;
  let suppressClickUntil = 0;
  function cancelMarquee() {
    if (!dragMarquee) return;
    dragMarquee = undefined;
    marquee?.cancel();
  }
  const gestures = createGestures<PointerEvent>({
    ...gestureOptions,
    get pan() {
      return getCameraOptions?.()?.pan ?? gestureOptions.pan;
    },
    tap: options.tap
      ? (e) => {
          pendingTap = { event: e, time: Date.now() };
        }
      : undefined,
    camera({ from, to, factor }) {
      const cam = getCameraOptions?.();
      const allowPan = (cam?.pan ?? gestureOptions.pan) !== false;
      const allowTouchPinch = cam?.touchPinch ?? cam?.zoom ?? true;
      const effectiveFactor = allowTouchPinch ? factor : 1;
      if (!allowPan && effectiveFactor === 1) return;
      const bounds = canvas.getBoundingClientRect();
      const start = view.local(bounds, from.x, from.y);
      const end = view.local(bounds, to.x, to.y);
      const anchor = view.toWorld(start.x, start.y);
      if (effectiveFactor !== 1)
        view.setZoom(view.scale.x * effectiveFactor, false);
      if (allowPan) {
        view.position.set(
          end.x - anchor.x * view.scale.x,
          end.y - anchor.y * view.scale.y,
        );
      } else {
        view.position.set(
          start.x - anchor.x * view.scale.x,
          start.y - anchor.y * view.scale.y,
        );
      }
      sync();
    },
  });
  canvas.style.touchAction = "none";
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      pendingTap = undefined;
      suppressClickUntil = 0;
      if (
        marquee &&
        e.button === 0 &&
        e.isPrimary !== false &&
        marquee.isActive(e)
      ) {
        dragMarquee = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
        if (canvas.hasPointerCapture(e.pointerId) === false && e.isTrusted)
          canvas.setPointerCapture(e.pointerId);
        marquee.start?.(e);
        return;
      }
      if (
        gestures.begin(e) &&
        canvas.hasPointerCapture(e.pointerId) === false &&
        e.isTrusted
      )
        canvas.setPointerCapture(e.pointerId);
    },
    config,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (dragMarquee && e.pointerId === dragMarquee.pointerId && marquee) {
        const minDistance = marquee.minDistance ?? 4;
        if (
          !dragMarquee.moved &&
          Math.hypot(
            e.clientX - dragMarquee.startX,
            e.clientY - dragMarquee.startY,
          ) >= minDistance
        ) {
          dragMarquee.moved = true;
        }
        if (dragMarquee.moved) {
          marquee.move(
            { x: dragMarquee.startX, y: dragMarquee.startY },
            { x: e.clientX, y: e.clientY },
            e,
          );
        }
        return;
      }
      gestures.move(e);
    },
    config,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (dragMarquee && e.pointerId === dragMarquee.pointerId && marquee) {
        const active = dragMarquee;
        dragMarquee = undefined;
        if (active.moved) {
          pendingTap = undefined;
          suppressClickUntil = Date.now() + PENDING_TAP_MAX_AGE_MS;
          marquee.end(
            { x: active.startX, y: active.startY },
            { x: e.clientX, y: e.clientY },
            e,
          );
        } else {
          marquee.cancel();
          if (options.tap) {
            pendingTap = { event: e, time: Date.now() };
          }
        }
        return;
      }
      gestures.end(e);
    },
    config,
  );
  canvas.addEventListener(
    "click",
    (e) => {
      if (suppressClickUntil) {
        const suppressed = Date.now() <= suppressClickUntil;
        suppressClickUntil = 0;
        pendingTap = undefined;
        if (suppressed) return;
      }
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
      suppressClickUntil = 0;
      if (dragMarquee?.pointerId === e.pointerId) cancelMarquee();
      gestures.cancel(e.pointerId);
    },
    config,
  );
  // Release capture after pointerup fires lostpointercapture BEFORE click;
  // never clear pendingTap here or every captured tap's click is dropped.
  canvas.addEventListener(
    "lostpointercapture",
    (e) => {
      if (dragMarquee?.pointerId === e.pointerId) cancelMarquee();
      gestures.cancel(e.pointerId);
    },
    config,
  );
  window.addEventListener(
    "blur",
    () => {
      pendingTap = undefined;
      suppressClickUntil = 0;
      cancelMarquee();
      gestures.cancel();
    },
    config,
  );
  return {
    cancel: () => {
      pendingTap = undefined;
      suppressClickUntil = 0;
      cancelMarquee();
      gestures.cancel();
    },
    destroy() {
      pendingTap = undefined;
      suppressClickUntil = 0;
      cancelMarquee();
      events.abort();
      gestures.cancel();
    },
  };
}
