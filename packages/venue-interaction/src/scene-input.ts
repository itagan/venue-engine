import { VenueError } from "@itagan/venue-geometry";

export type SceneInputType =
  "hover" | "doubleClick" | "contextMenu" | "longPress" | "focus" | "activate";
export type InputPoint<T> = { x: number; y: number; target: T };
export interface SceneInputEvent<T> {
  type: SceneInputType;
  source: string;
  /** Local CSS pixels, relative to the canvas. An absent target clears hover or focus. */
  x: number;
  y: number;
  target?: T;
}
export interface SceneInputOptions {
  enabled?: () => boolean;
  longPressMs?: number;
  mouseTapSlop?: number;
  touchTapSlop?: number;
}
type Port<T> = SceneInputOptions & {
  externalTap?: boolean;
  pick: (e: MouseEvent) => T | undefined;
  navigate: (
    from: InputPoint<T> | undefined,
    key: string,
  ) => InputPoint<T> | undefined;
  activate: (target: T) => void;
};

/** One binding per view. Camera controls retain ownership of capture, drag and zoom. */
export function createSceneInput<T extends { kind: string; id: string }>(
  check: () => void,
) {
  type Event = SceneInputEvent<T>;
  type Listener = (event: Event) => void;
  const listeners = new Map<SceneInputType, Set<Listener>>();
  const has = (type: SceneInputType) => !!listeners.get(type)?.size;
  let detach = () => {};
  let reset = () => {};
  let syncTab = () => {};
  let consumed: PointerEvent | undefined;
  const emit = (
    type: SceneInputType,
    source: string,
    p: { x: number; y: number; target?: T },
  ) => {
    const set = listeners.get(type);
    if (set)
      for (const fn of [...set]) if (set.has(fn)) fn({ ...p, type, source });
  };
  function attach(canvas: HTMLCanvasElement, port: Port<T>) {
    check();
    const delay = port.longPressMs ?? 500;
    if (!Number.isFinite(delay) || delay < 0)
      throw new VenueError("INVALID_ARGUMENT", "Invalid long press delay");
    detach();
    const abort = new AbortController();
    const opts = { signal: abort.signal, capture: true };
    const original = canvas.getAttribute("tabindex");
    const enabled = () => port.enabled?.() !== false;
    const tab = () => {
      if (has("focus")) canvas.tabIndex = 0;
      else restore();
    };
    function restore() {
      if (original === null) canvas.removeAttribute("tabindex");
      else canvas.setAttribute("tabindex", original);
    }
    syncTab = tab;
    tab();
    let focus: InputPoint<T> | undefined;
    let hover: T | undefined;
    let frame = 0;
    let timer = 0;
    let down: PointerEvent | undefined;
    let held: number | undefined;
    const point = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) * canvas.clientWidth) / rect.width,
        y: ((e.clientY - rect.top) * canvas.clientHeight) / rect.height,
        target: port.pick(e),
      };
    };
    const source = (e: MouseEvent) =>
      (e as PointerEvent).pointerType || "mouse";
    function cancel() {
      clearTimeout(timer);
      down = undefined;
    }
    function leave() {
      cancelAnimationFrame(frame);
      if (hover) {
        hover = undefined;
        emit("hover", "mouse", { x: 0, y: 0 });
      }
    }
    function blur() {
      if (focus) {
        focus = undefined;
        emit("focus", "keyboard", { x: 0, y: 0 });
      }
    }
    function resetView() {
      if (consumed) held = undefined;
      cancel();
      leave();
      blur();
    }
    function clear() {
      held = undefined;
      consumed = undefined;
      resetView();
    }
    // An external picker handles pointerup after capture. Camera changes
    // (including focusSeat inside longPress) must not re-enable that tap.
    reset = port.externalTap ? resetView : clear;
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        const multi = !!down;
        clear();
        if (multi || !e.isPrimary || e.button !== 0 || !enabled()) return;
        down = e;
        if (has("longPress"))
          timer = window.setTimeout(() => {
            if (down !== e || !enabled() || !has("longPress")) return;
            const p = point(e);
            if (!p.target) return;
            held = e.pointerId;
            emit("longPress", source(e), p);
          }, delay);
      },
      opts,
    );
    function moved(e: PointerEvent) {
      if (!down) return;
      const slop =
        e.pointerType === "touch"
          ? (port.touchTapSlop ?? 8)
          : (port.mouseTapSlop ?? 4);
      if (
        e.pointerId !== down.pointerId ||
        Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > slop
      )
        cancel();
    }
    canvas.addEventListener(
      "pointermove",
      (e) => {
        moved(e);
        if (
          !has("hover") ||
          e.buttons ||
          e.pointerType === "touch" ||
          !enabled()
        )
          return;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (!enabled() || !has("hover")) return;
          const p = point(e);
          if (hover?.id === p.target?.id && hover?.kind === p.target?.kind)
            return;
          hover = p.target;
          emit("hover", source(e), p);
        });
      },
      opts,
    );
    canvas.addEventListener(
      "pointerup",
      (e) => {
        moved(e);
        const tap = down && held === undefined;
        cancel();
        if (held === e.pointerId && !consumed) consumed = e;
        if (!tap || port.externalTap || !enabled()) return;
        const p = point(e);
        if (p.target) {
          emit("activate", source(e), p);
          if (!abort.signal.aborted) port.activate(p.target);
        }
      },
      opts,
    );
    canvas.addEventListener("lostpointercapture", cancel, opts);
    canvas.addEventListener(
      "pointercancel",
      () => {
        held = undefined;
        consumed = undefined;
        cancel();
      },
      opts,
    );
    canvas.addEventListener(
      "pointerleave",
      (e) => {
        if (!canvas.hasPointerCapture(e.pointerId)) cancel();
        leave();
      },
      opts,
    );
    window.addEventListener("blur", clear, opts);
    canvas.addEventListener("blur", clear, opts);
    canvas.addEventListener(
      "dblclick",
      (e) => {
        if (enabled() && has("doubleClick"))
          emit("doubleClick", source(e), point(e));
      },
      opts,
    );
    canvas.addEventListener(
      "contextmenu",
      (e) => {
        if (!enabled()) return;
        if (
          held !== undefined ||
          (down?.pointerType === "touch" && has("longPress"))
        ) {
          e.preventDefault();
          return;
        }
        if (!has("contextMenu")) return;
        e.preventDefault();
        cancel();
        emit("contextMenu", source(e), point(e));
      },
      opts,
    );
    canvas.addEventListener(
      "keydown",
      (e) => {
        if (
          !has("focus") ||
          !enabled() ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.isComposing
        )
          return;
        if (e.key === "Escape") {
          blur();
          return;
        }
        if (e.key.startsWith("Arrow")) {
          const next = port.navigate(focus, e.key);
          if (!next) return;
          e.preventDefault();
          focus = next;
          emit("focus", "keyboard", next);
        } else if (focus && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          if (e.repeat) return;
          const next = port.navigate(focus, "current");
          if (!next) {
            blur();
            return;
          }
          emit("activate", "keyboard", next);
          if (!abort.signal.aborted) port.activate(next.target);
        }
      },
      opts,
    );
    const close = () => {
      if (abort.signal.aborted) return;
      abort.abort();
      reset = syncTab = detach = () => {};
      restore();
      clear();
    };
    detach = close;
    return close;
  }
  return {
    attach,
    reset: () => reset(),
    consume: (e: PointerEvent) => consumed === e,
    emit,
    destroy() {
      listeners.clear();
      detach();
      consumed = undefined;
    },
    onInteraction(type: SceneInputType, fn: Listener) {
      check();
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
      if (type === "focus") syncTab();
      return () => {
        set.delete(fn);
        if (type === "focus") {
          if (!set.size) reset();
          syncTab();
        }
      };
    },
  };
}
