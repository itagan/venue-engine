import type { VenueSpatialFeature } from "@itagan/venue-model";
import type { ViewerViewportState } from "./viewer-types";
export { createSeatOverlaySync } from "@itagan/venue-model/seat-state";

// A callback may unsubscribe and subscribe itself again during delivery.
export function dispatch<T>(set: Set<T>, invoke: (fn: T) => void) {
  for (const fn of [...set]) if (set.has(fn)) invoke(fn);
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
        dispatch(picks, (fn) => fn(hit.placeId!));
      }
      if (hit.entityId && hit.kind) {
        dispatch(entityPicks, (fn) => fn(hit.entityId!, hit.kind!));
      }
      if (hit.featureId && hit.featureRole) {
        dispatch(featurePicks, (fn) => fn(hit.featureId!, hit.featureRole!));
      }
    },
    get hasViewportListeners() {
      return viewportListeners.size > 0;
    },
    emitViewport(snapshot: ViewerViewportState) {
      dispatch(viewportListeners, (fn) => fn(snapshot));
    },
    emitError(error: unknown) {
      dispatch(errorListeners, (fn) => {
        try {
          fn(error);
        } catch (reportError) {
          // eslint-disable-next-line no-console -- keep reporting to remaining listeners
          console.error("[venue-renderer] onRenderError", {
            error,
            reportError,
          });
        }
      });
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
