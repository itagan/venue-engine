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

/**
 * Unified incremental synchronizer combining `createMarkerSync`, `createSeatStateSync`,
 * and optional `createSeatOverlaySync` under one `update` / `clear` / `reset` lifecycle.
 * Works identically for 2D `createSceneViewer` and 3D `mountThreeVenue` targets.
 */
export function createSceneSync(target: SceneSyncTarget) {
  const markers = createMarkerSync(target);
  const seatStates = createSeatStateSync(target);
  const seatOverlays = target.patchSeatOverlays
    ? createSeatOverlaySync({
        patchSeatOverlays: target.patchSeatOverlays.bind(target),
      })
    : undefined;
  return {
    markers,
    seatStates,
    seatOverlays,
    update(snapshot: SceneSyncSnapshot): boolean {
      let changed = false;
      if (snapshot.markers && markers.update(snapshot.markers)) changed = true;
      if (snapshot.seatStates && seatStates.update(snapshot.seatStates))
        changed = true;
      if (snapshot.seatOverlays && seatOverlays?.update(snapshot.seatOverlays))
        changed = true;
      return changed;
    },
    clear() {
      markers.clear();
      seatStates.clear();
      seatOverlays?.clear();
    },
    reset() {
      markers.reset();
      seatStates.reset();
      seatOverlays?.reset();
    },
  };
}
