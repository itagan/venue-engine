import { VenueError } from "@itagan/venue-model/viewer";
import type { CameraContainer } from "./camera";
import { computeFocusFrame } from "./viewer-labels";
import type { FocusEntityOptions, ViewerBounds } from "./viewer-types";

export const OBJECT_EDITOR_MIN_ZOOM = 0.005;
export const OBJECT_EDITOR_MAX_ZOOM = 10;

export interface ObjectEditorViewportState {
  /** 相机缩放比例（与 `onViewChange.scale` 一致） */
  scale: number;
  /** 视口中心世界坐标（米制 XZ） */
  center: { x: number; z: number };
}

export interface ObjectEditorViewportContext {
  view: CameraContainer;
  getScreenSize: () => { width: number; height: number };
  /** Meters per internal drawing unit. */
  getMetersPerUnit: () => number;
  /** World-meter AABB for an entity on the active floor, or `undefined` if absent. */
  getEntityBounds: (entityId: string) => ViewerBounds | undefined;
  requireActive: () => void;
  cancel: () => void;
  draw: () => void;
}

function clampZoom(value: number): number {
  return Math.max(
    OBJECT_EDITOR_MIN_ZOOM,
    Math.min(OBJECT_EDITOR_MAX_ZOOM, value),
  );
}

/** Matches `viewer-camera.ts`: only auto-refit when within 5% of the fit-to-screen scale. */
export function shouldRefitOnResize(
  currentScale: number,
  baseScale: number,
): boolean {
  return Math.abs(currentScale - baseScale) / Math.max(baseScale, 0.001) < 0.05;
}

/**
 * Fine-grained viewport controller primitives for `mountObjectEditor`.
 * All mutating operations validate liveness, cancel active gestures, and schedule a redraw.
 */
export function createObjectEditorViewport(ctx: ObjectEditorViewportContext) {
  function focusBounds(
    bounds: ViewerBounds,
    options?: FocusEntityOptions,
  ): void {
    ctx.requireActive();
    const m = ctx.getMetersPerUnit();
    if (
      !Number.isFinite(bounds.minX) ||
      !Number.isFinite(bounds.maxX) ||
      !Number.isFinite(bounds.minZ) ||
      !Number.isFinite(bounds.maxZ) ||
      !Number.isFinite(m) ||
      m <= 0
    ) {
      return;
    }
    ctx.cancel();
    const { width, height } = ctx.getScreenSize();
    const frame = computeFocusFrame(
      {
        minX: bounds.minX / m,
        maxX: bounds.maxX / m,
        minY: bounds.minZ / m,
        maxY: bounds.maxZ / m,
      },
      width,
      height,
      options,
    );
    ctx.view.setZoom(clampZoom(frame.scale), false);
    ctx.view.moveCenter(frame.cx, frame.cy);
    ctx.draw();
  }

  function focusEntity(entityId: string, options?: FocusEntityOptions): void {
    ctx.requireActive();
    const b = ctx.getEntityBounds(entityId);
    if (!b) {
      throw new VenueError(
        "UNKNOWN_ENTITY",
        `未知实体或不在当前楼层: ${entityId}`,
      );
    }
    focusBounds(b, options);
  }

  function scale(factor: number): void {
    ctx.requireActive();
    if (!Number.isFinite(factor) || factor <= 0) return;
    ctx.cancel();
    const next = clampZoom(ctx.view.scale.x * factor);
    ctx.view.setZoom(next, true);
    ctx.draw();
  }

  function getViewport(): ObjectEditorViewportState {
    ctx.requireActive();
    const c = ctx.view.center;
    const m = ctx.getMetersPerUnit();
    return {
      scale: ctx.view.scale.x,
      center: { x: c.x * m, z: c.y * m },
    };
  }

  function setViewport(state: Partial<ObjectEditorViewportState>): void {
    ctx.requireActive();
    ctx.cancel();
    const c = ctx.view.center;
    const m = ctx.getMetersPerUnit();
    const nextScale =
      state.scale !== undefined &&
      Number.isFinite(state.scale) &&
      state.scale > 0
        ? clampZoom(state.scale)
        : ctx.view.scale.x;
    const cx =
      state.center?.x !== undefined && Number.isFinite(state.center.x)
        ? state.center.x / m
        : c.x;
    const cy =
      state.center?.z !== undefined && Number.isFinite(state.center.z)
        ? state.center.z / m
        : c.y;
    ctx.view.setZoom(nextScale, false);
    ctx.view.moveCenter(cx, cy);
    ctx.draw();
  }

  return {
    focusBounds,
    focusEntity,
    scale,
    getViewport,
    setViewport,
  };
}
