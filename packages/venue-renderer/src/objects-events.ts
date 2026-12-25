import type { Point } from "@itagan/venue-geometry";
import {
  OBJECT_EDITOR_MAX_ZOOM,
  OBJECT_EDITOR_MIN_ZOOM,
} from "./objects-viewport";
import type { SpaceDragState } from "./objects-space";

export interface ObjectCanvasEventDeps {
  canvas: HTMLCanvasElement;
  config: AddEventListenerOptions;
  isBusy: () => boolean;
  getToolsPointer: () => number | undefined;
  routeTool: (e: PointerEvent, end?: boolean) => boolean;
  getSession: () =>
    | {
        pointer: number;
        gesture: (
          p: Point,
          snap: boolean,
          shift: boolean,
        ) => {
          ids: readonly string[];
          change?: {
            ids: string[];
            delta: Point;
            degrees: number;
          };
        };
      }
    | undefined;
  getPanPointer: () => number | undefined;
  getSpace: () => SpaceDragState | undefined;
  hasHold: () => boolean;
  getScale: () => number;
  getZoom: () => number;
  getViewPos: () => { x: number; y: number };
  setZoomAndPos: (zoom: number, x: number, y: number) => void;
  getDraftMeta: () => { draftId: string; revision: number };
  isEnabled: () => boolean;
  isSnap: () => boolean;
  point: (e: MouseEvent) => Point;
  endSpace: (e: PointerEvent) => void;
  select: (ids: readonly string[]) => void;
  onSelect: (ids: string[]) => void;
  onCommit: (intent: {
    draftId: string;
    revision: number;
    ids: string[];
    dx: number;
    dz: number;
    degrees: number;
  }) => void;
  cancel: () => void;
  draw: () => void;
}

/**
 * Bind pointer-up, cancel, window blur/Escape, and anchored wheel zoom
 * handlers for `mountObjectEditor`.
 */
export function bindObjectCanvasEvents(deps: ObjectCanvasEventDeps): void {
  const { canvas, config } = deps;
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (deps.routeTool(e, true)) return;
      if (deps.getPanPointer() === e.pointerId) {
        deps.cancel();
        return;
      }
      if (deps.getSpace()?.pointer === e.pointerId) {
        deps.endSpace(e);
        return;
      }
      const session = deps.getSession();
      if (session?.pointer !== e.pointerId) return;
      const { ids, change } = session.gesture(
        deps.point(e),
        deps.isSnap() && !e.altKey,
        e.shiftKey,
      );
      const { draftId, revision } = deps.getDraftMeta();
      deps.cancel();
      if (!deps.isEnabled()) return;
      deps.select(ids);
      deps.onSelect([...ids]);
      if (change) {
        const scale = deps.getScale();
        deps.onCommit({
          draftId,
          revision,
          ids: change.ids,
          dx: change.delta.x * scale,
          dz: change.delta.y * scale,
          degrees: change.degrees,
        });
      }
    },
    config,
  );
  for (const name of ["lostpointercapture", "pointercancel"] as const) {
    canvas.addEventListener(
      name,
      (e) => {
        if (
          deps.getToolsPointer() === e.pointerId ||
          deps.getSession()?.pointer === e.pointerId ||
          deps.getPanPointer() === e.pointerId ||
          deps.getSpace()?.pointer === e.pointerId
        ) {
          deps.cancel();
        }
      },
      config,
    );
  }
  window.addEventListener("blur", deps.cancel, config);
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") deps.cancel();
    },
    config,
  );
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (
        deps.isBusy() ||
        deps.getSession() ||
        deps.getPanPointer() !== undefined ||
        deps.getSpace() ||
        deps.hasHold()
      ) {
        return;
      }
      const anchor = deps.point(e);
      const old = deps.getZoom();
      const next = Math.max(
        OBJECT_EDITOR_MIN_ZOOM,
        Math.min(OBJECT_EDITOR_MAX_ZOOM, old * Math.exp(-e.deltaY * 0.0015)),
      );
      const pos = deps.getViewPos();
      deps.setZoomAndPos(
        next,
        pos.x + anchor.x * (old - next),
        pos.y + anchor.y * (old - next),
      );
      deps.draw();
    },
    { ...config, passive: false },
  );
}
