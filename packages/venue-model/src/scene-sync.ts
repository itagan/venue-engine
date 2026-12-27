import { exclusive, type createVisualChannel } from "./visual-snapshot";
import { createMarkerSync, type VenueMarker } from "./markers";
import {
  createSeatOverlaySync,
  createSeatStateSync,
  type SeatOverlay,
  type SeatVisualState,
} from "./seat-state";

export interface SceneSyncTarget {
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
    update(snapshot: SceneSyncSnapshot): boolean {
      return run(() => {
        let changed = false;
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
        markers.reset();
        seatStates.reset();
        seatOverlays.reset();
      });
    },
  };
}
