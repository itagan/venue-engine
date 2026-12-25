import type { VenueSpatialFeature } from "@itagan/venue-model";
import type { SeatOverlay, ViewerViewportState } from "./viewer-types";

/**
 * Stateful `SeatOverlay` snapshot synchronizer for 2D viewers exposing `patchSeatOverlays`.
 * Skips unchanged entries and emits null patches for removed seat IDs.
 */
export function createSeatOverlaySync(target: {
  patchSeatOverlays(
    changes: Iterable<readonly [string, SeatOverlay | null]>,
  ): void;
}) {
  let applied = new Map<string, SeatOverlay>();
  return {
    get size() {
      return applied.size;
    },
    update(next: ReadonlyMap<string, SeatOverlay>): boolean {
      const changes = new Map<string, SeatOverlay | null>();
      for (const [id, value] of next) {
        const old = applied.get(id);
        if (
          !old ||
          old.label !== value.label ||
          old.labelColor !== value.labelColor ||
          old.ringColor !== value.ringColor ||
          old.badgeColor !== value.badgeColor
        ) {
          changes.set(id, value);
        }
      }
      for (const id of applied.keys()) {
        if (!next.has(id)) changes.set(id, null);
      }
      if (!changes.size) return false;
      target.patchSeatOverlays(changes);
      applied = new Map(next);
      return true;
    },
    clear() {
      if (!applied.size) return;
      const removals = new Map<string, null>();
      for (const id of applied.keys()) removals.set(id, null);
      target.patchSeatOverlays(removals);
      applied.clear();
    },
    reset() {
      applied.clear();
    },
  };
}

function subscribe<T>(set: Set<T>, fn: T): () => void {
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

/**
 * Manages viewer pick, viewport, context-loss, and error listener registries.
 */
export function createViewerEvents(
  contextLostListeners: Set<() => void>,
  restoredListeners: Set<() => void>,
) {
  const picks = new Set<(id: string) => void>();
  const entityPicks = new Set<(entityId: string, kind: string) => void>();
  const featurePicks = new Set<
    (featureId: string, role: VenueSpatialFeature["role"]) => void
  >();
  const viewportListeners = new Set<(state: ViewerViewportState) => void>();
  const errorListeners = new Set<(error: unknown) => void>();

  return {
    emitTap(hit: {
      placeId?: string;
      entityId?: string;
      kind?: string;
      featureId?: string;
      featureRole?: VenueSpatialFeature["role"];
    }) {
      if (hit.placeId) {
        picks.forEach((fn) => fn(hit.placeId!));
      }
      if (hit.entityId && hit.kind) {
        entityPicks.forEach((fn) => fn(hit.entityId!, hit.kind!));
      }
      if (hit.featureId && hit.featureRole) {
        featurePicks.forEach((fn) => fn(hit.featureId!, hit.featureRole!));
      }
    },
    get hasViewportListeners() {
      return viewportListeners.size > 0;
    },
    emitViewport(snapshot: ViewerViewportState) {
      viewportListeners.forEach((fn) => fn(snapshot));
    },
    emitError(error: unknown) {
      errorListeners.forEach((fn) => fn(error));
    },
    onPick: (fn: (id: string) => void) => subscribe(picks, fn),
    onPickEntity: (fn: (entityId: string, kind: string) => void) =>
      subscribe(entityPicks, fn),
    onPickFeature: (
      fn: (featureId: string, role: VenueSpatialFeature["role"]) => void,
    ) => subscribe(featurePicks, fn),
    onViewportChange: (fn: (state: ViewerViewportState) => void) =>
      subscribe(viewportListeners, fn),
    onContextRestored: (fn: () => void) => subscribe(restoredListeners, fn),
    onContextLost: (fn: () => void) => subscribe(contextLostListeners, fn),
    onRenderError: (fn: (error: unknown) => void) =>
      subscribe(errorListeners, fn),
    clear() {
      picks.clear();
      entityPicks.clear();
      featurePicks.clear();
      viewportListeners.clear();
      errorListeners.clear();
    },
  };
}
