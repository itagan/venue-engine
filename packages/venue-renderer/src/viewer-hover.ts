import { dispatch } from "./viewer-events";

export type ViewerPointerHit = {
  clientX: number;
  clientY: number;
  placeId?: string;
  entityId?: string;
  kind?: string;
};

export type HoverListener = (
  id: string | undefined,
  event?: { clientX: number; clientY: number },
) => void;

export type HoverEntityListener = (
  hit: { entityId: string; kind: string } | undefined,
  event?: { clientX: number; clientY: number },
) => void;

export type PointerHitListener = (hit: ViewerPointerHit) => void;

export function createViewerPointerEvents(
  hitTest: (event: { clientX: number; clientY: number }) => {
    placeId?: string;
    entityId?: string;
    kind?: string;
  },
  isClosed: () => boolean,
) {
  const dblClickListeners = new Set<PointerHitListener>();
  const contextMenuListeners = new Set<PointerHitListener>();
  const hoverListeners = new Set<HoverListener>();
  const hoverEntityListeners = new Set<HoverEntityListener>();
  let hoverFrame = 0;
  let pendingHover: { clientX: number; clientY: number } | undefined;
  let lastHoverId: string | undefined;
  let lastHoverEntityId: string | undefined;

  function clearHover() {
    if (hoverFrame) {
      cancelAnimationFrame(hoverFrame);
      hoverFrame = 0;
    }
    pendingHover = undefined;
    if (lastHoverId !== undefined) {
      lastHoverId = undefined;
      dispatch(hoverListeners, (fn) => fn(undefined));
    }
    if (lastHoverEntityId !== undefined) {
      lastHoverEntityId = undefined;
      dispatch(hoverEntityListeners, (fn) => fn(undefined));
    }
  }

  function flushHover() {
    hoverFrame = 0;
    const e = pendingHover;
    pendingHover = undefined;
    if (isClosed() || !e) return;
    const hit = hitTest(e);
    if (hit.placeId !== lastHoverId) {
      lastHoverId = hit.placeId;
      dispatch(hoverListeners, (fn) => fn(hit.placeId, e));
    }
    if (hit.entityId !== lastHoverEntityId) {
      lastHoverEntityId = hit.entityId;
      const entity =
        hit.entityId && hit.kind
          ? { entityId: hit.entityId, kind: hit.kind }
          : undefined;
      dispatch(hoverEntityListeners, (fn) => fn(entity, e));
    }
  }

  function onPointerMove(e: PointerEvent) {
    if (
      isClosed() ||
      e.pointerType === "touch" ||
      e.buttons !== 0 ||
      (!hoverListeners.size && !hoverEntityListeners.size)
    )
      return;
    pendingHover = { clientX: e.clientX, clientY: e.clientY };
    if (!hoverFrame) hoverFrame = requestAnimationFrame(flushHover);
  }

  function onDblClick(e: MouseEvent) {
    if (isClosed() || !dblClickListeners.size) return;
    const hit = hitTest(e);
    dispatch(dblClickListeners, (fn) =>
      fn({ clientX: e.clientX, clientY: e.clientY, ...hit }),
    );
  }

  function onContextMenu(e: MouseEvent) {
    if (isClosed() || !contextMenuListeners.size) return;
    e.preventDefault();
    const hit = hitTest(e);
    dispatch(contextMenuListeners, (fn) =>
      fn({ clientX: e.clientX, clientY: e.clientY, ...hit }),
    );
  }

  return {
    attach(canvas: HTMLCanvasElement) {
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerleave", clearHover);
      canvas.addEventListener("dblclick", onDblClick);
      canvas.addEventListener("contextmenu", onContextMenu);
    },
    detach(canvas: HTMLCanvasElement) {
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", clearHover);
      canvas.removeEventListener("dblclick", onDblClick);
      canvas.removeEventListener("contextmenu", onContextMenu);
    },
    clearHover,
    destroy() {
      clearHover();
      dblClickListeners.clear();
      contextMenuListeners.clear();
      hoverListeners.clear();
      hoverEntityListeners.clear();
    },
    onHover(fn: HoverListener) {
      hoverListeners.add(fn);
      return () => {
        hoverListeners.delete(fn);
      };
    },
    onHoverEntity(fn: HoverEntityListener) {
      hoverEntityListeners.add(fn);
      return () => {
        hoverEntityListeners.delete(fn);
      };
    },
    onDoubleClick(fn: PointerHitListener) {
      dblClickListeners.add(fn);
      return () => {
        dblClickListeners.delete(fn);
      };
    },
    onContextMenu(fn: PointerHitListener) {
      contextMenuListeners.add(fn);
      return () => {
        contextMenuListeners.delete(fn);
      };
    },
  };
}
