import type { Application } from "pixi.js";
import { VenueError } from "@itagan/venue-model/viewer";
import type { CameraContainer } from "./camera";
import { createCameraTweenRunner } from "./camera-tween";
import { computeFocusFrame, resolveFocusSeatFrame } from "./viewer-labels";
import { shapeWorldBounds } from "./viewer-space";
import type { DrawShape } from "./shape";
import type {
  FocusEntityOptions,
  FocusSeatOptions,
  ViewerBounds,
} from "./viewer-types";

interface FocusContext {
  diagnostics?: boolean;
  app: Application;
  view(): CameraContainer | undefined;
  closed(): boolean;
  floor(): string;
  metersPerUnit: number;
  redraw(force?: boolean): void;
  /** Visible, placeable seats keyed by ID. */
  placeOwner: { has(id: string): boolean };
  entityIndex: ReadonlyMap<string, { floorId: string; shape: DrawShape }>;
  finishGesture?(): void;
  tween?: ReturnType<typeof createCameraTweenRunner>;
  model: {
    readonly selection: readonly string[];
    getSeat(
      id: string,
    ): { floorId: string; position: { x: number; z: number } } | undefined;
    focusSeat(id: string): { x: number; z: number };
    switchFloor(floorId: string): void;
  };
}

/** Viewport framing helpers (bounds, seat, seats, selection, entity). */
export function createViewerFocus(ctx: FocusContext) {
  let warned = false;
  const { app, metersPerUnit: unit } = ctx;
  function mounted() {
    const view = ctx.view();
    if (!view)
      throw new VenueError(
        ctx.closed() ? "DISPOSED" : "INVALID_ARGUMENT",
        "Viewer is not mounted",
      );
    return view;
  }
  const tween =
    ctx.tween ??
    createCameraTweenRunner(
      () => ({ width: app.screen.width, height: app.screen.height }),
      (force) => ctx.redraw(force),
    );
  function apply(
    view: CameraContainer,
    frame: { scale: number; cx: number; cy: number },
    options?: {
      durationMs?: number;
      easing?: (t: number) => number;
      onComplete?: () => void;
      onCancel?: () => void;
    },
  ) {
    ctx.finishGesture?.();
    tween.apply(view, frame, options);
  }
  const fitBox = (
    box: { minX: number; maxX: number; minY: number; maxY: number },
    options?: FocusEntityOptions,
  ) => computeFocusFrame(box, app.screen.width, app.screen.height, options);

  function focusSeats(
    seatIds: Iterable<string>,
    options?: FocusEntityOptions,
  ): boolean {
    const floor = ctx.floor();
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const id of seatIds) {
      const seat = ctx.placeOwner.has(id) ? ctx.model.getSeat(id) : undefined;
      if (!seat || seat.floorId !== floor) continue;
      const { x, z } = seat.position;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    // Nothing focusable on the current floor: report it instead of throwing.
    if (minX > maxX) return false;
    // A single seat collapses to a point; computeFocusFrame applies a minimum extent.
    apply(
      mounted(),
      fitBox(
        {
          minX: minX / unit,
          maxX: maxX / unit,
          minY: minZ / unit,
          maxY: maxZ / unit,
        },
        options,
      ),
      options,
    );
    return true;
  }

  return {
    focusBounds(bounds: ViewerBounds, options?: FocusEntityOptions) {
      apply(
        mounted(),
        fitBox(
          {
            minX: bounds.minX / unit,
            maxX: bounds.maxX / unit,
            minY: bounds.minZ / unit,
            maxY: bounds.maxZ / unit,
          },
          options,
        ),
        options,
      );
    },
    focusSeat(id: string, options?: FocusSeatOptions) {
      const view = mounted();
      if (
        ctx.diagnostics &&
        !warned &&
        options &&
        (Object.prototype.hasOwnProperty.call(options, "targetScale") ||
          Object.prototype.hasOwnProperty.call(options, "maxScale"))
      ) {
        warned = true;
        // eslint-disable-next-line no-console
        console.warn(
          "focusSeat: targetScale/maxScale ignored. minScale is a lower bound.",
        );
      }
      if (!ctx.placeOwner.has(id))
        throw new VenueError("UNKNOWN_SEAT", "座位不存在或不可见", {
          seatId: id,
        });
      apply(
        view,
        resolveFocusSeatFrame(
          ctx.model.focusSeat(id),
          view.scale.x,
          app.screen.height,
          unit,
          options,
        ),
        options,
      );
    },
    /** Frame the union of seats visible on the current floor. Returns `false` if none. */
    focusSeats,
    /** Frame the current selection (see `focusSeats`). */
    focusSelection(options?: FocusEntityOptions) {
      return focusSeats(ctx.model.selection, options);
    },
    focusEntity(entityId: string, options?: FocusEntityOptions) {
      const view = mounted();
      const ref = ctx.entityIndex.get(entityId);
      if (!ref) throw new VenueError("UNKNOWN_ENTITY", "空间对象不存在");
      if (ref.floorId !== ctx.floor()) ctx.model.switchFloor(ref.floorId);
      apply(view, fitBox(shapeWorldBounds(ref.shape), options), options);
    },
    moveCenter(x: number, z: number) {
      const view = ctx.view();
      if (!view || !Number.isFinite(x) || !Number.isFinite(z)) return;
      tween.cancel();
      view.moveCenter(x / unit, z / unit);
      ctx.redraw(true);
    },
  };
}
