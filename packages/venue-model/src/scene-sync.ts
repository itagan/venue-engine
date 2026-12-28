import {
  stageGeometry,
  type GeometryInput,
  type GeometryChecks,
} from "./geometry-update";
export { stageGeometry, type GeometryInput, type GeometryChecks };
import { VenueError } from "./errors";
import { exclusive, type createVisualChannel } from "./visual-snapshot";
import { createMarkerSync, type VenueMarker } from "./markers";
import {
  createSeatOverlaySync,
  createSeatStateSync,
  type SeatOverlay,
  type SeatVisualState,
} from "./seat-state";

export interface SceneSyncTarget extends GeometryChecks {
  /** Synchronously replace the mounted target with an empty visual state.
   * Throw on failure. Asynchronous mounts must finish before creating a new sync. */
  replaceGeometry?(document: GeometryInput["document"]): void;
  patchMarkers(changes: Iterable<readonly [string, VenueMarker | null]>): void;
  setSeatStates?(states: ReadonlyMap<string, SeatVisualState>): void;
  patchSeatStates(
    changes: Iterable<readonly [string, SeatVisualState | null]>,
  ): void;
  patchSeatOverlays?(
    changes: Iterable<readonly [string, SeatOverlay | null]>,
  ): void;
}

export interface SceneSyncSnapshot {
  markers?: ReadonlyMap<string, VenueMarker>;
  seatStates?: ReadonlyMap<string, SeatVisualState>;
  seatOverlays?: ReadonlyMap<string, SeatOverlay>;
}

export interface SceneSyncPatch {
  markers?: Iterable<readonly [string, VenueMarker | null]>;
  seatStates?: Iterable<readonly [string, SeatVisualState | null]>;
  seatOverlays?: Iterable<readonly [string, SeatOverlay | null]>;
}

/** Direct child calls share the scene lock. Reject reentry before any sibling
 * can be changed, including a nested reset or clear during target delivery. */
function guarded<T extends object>(
  channel: ReturnType<typeof createVisualChannel<T>>,
  run: ReturnType<typeof exclusive>,
): typeof channel {
  return {
    get size() {
      return channel.size;
    },
    snapshot: () => run(channel.snapshot),
    update: (input) => run(() => channel.update(input)),
    patch: (input) => run(() => channel.patch(input)),
    clear: () => run(channel.clear),
    reset: () => run(channel.reset),
  };
}

/** Channels are acknowledged in order. Retry a failed patch with fresh
 * iterables or an authoritative snapshot. A failed replacement requires a full
 * update or clear before applying patches. Omitted channels are untouched. */
export function createSceneSync(target: SceneSyncTarget) {
  let geometry: GeometryInput | undefined;
  const run = exclusive();
  const markers = createMarkerSync(target);
  const seatStates = createSeatStateSync(target);
  // Keep optional 2D data while a 3D target is active, without claiming that
  // the target can render overlays or exposing an unsupported child adapter.
  const seatOverlays = createSeatOverlaySync({
    patchSeatOverlays: target.patchSeatOverlays?.bind(target) ?? (() => {}),
  });
  return {
    markers: guarded(markers, run),
    seatStates: guarded(seatStates, run),
    seatOverlays: target.patchSeatOverlays
      ? guarded(seatOverlays, run)
      : undefined,
    snapshot() {
      return run(() => ({
        markers: markers.snapshot(),
        seatStates: seatStates.snapshot(),
        seatOverlays: seatOverlays.snapshot(),
      }));
    },
    /** Supply all desired channels on geometry replacement. Omitted channels start empty. */
    update(snapshot: SceneSyncSnapshot, input?: GeometryInput): boolean {
      return run(() => {
        let changed = false;
        if (input) {
          if (!target.replaceGeometry)
            throw new VenueError("INVALID_ARGUMENT", "缺少几何更新目标");
          const staged = stageGeometry(geometry, input, target);
          if (staged) {
            const result: unknown = target.replaceGeometry(
              structuredClone(staged.document),
            );
            if (
              result &&
              typeof (result as PromiseLike<unknown>).then === "function"
            )
              throw new VenueError("INVALID_ARGUMENT", "几何替换需要同步完成");
            geometry = staged;
            markers.reset();
            seatStates.reset();
            seatOverlays.reset();
            changed = true;
          }
        }
        if (snapshot.markers && markers.update(snapshot.markers))
          changed = true;
        if (snapshot.seatStates && seatStates.update(snapshot.seatStates))
          changed = true;
        if (snapshot.seatOverlays && seatOverlays.update(snapshot.seatOverlays))
          changed = true;
        return changed;
      });
    },
    patch(delta: SceneSyncPatch): boolean {
      return run(() => {
        let changed = false;
        if (delta.markers && markers.patch(delta.markers)) changed = true;
        if (delta.seatStates && seatStates.patch(delta.seatStates))
          changed = true;
        if (delta.seatOverlays && seatOverlays.patch(delta.seatOverlays))
          changed = true;
        return changed;
      });
    },
    clear() {
      run(() => {
        markers.clear();
        seatStates.clear();
        seatOverlays.clear();
      });
    },
    reset() {
      run(() => {
        geometry = undefined;
        markers.reset();
        seatStates.reset();
        seatOverlays.reset();
      });
    },
  };
}
