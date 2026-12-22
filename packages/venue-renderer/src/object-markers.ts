import type { VenueDocument } from "@itagan/venue-model";
import {
  createMarkerStore,
  type MarkerOptions,
  type ProjectedMarker,
  type VenueMarker,
} from "@itagan/venue-model/markers";

export type ObjectMarkerViewport = {
  floorId: string;
  width: number;
  height: number;
  scale: number;
  originX: number;
  originY: number;
};

/**
 * Sparse editor marker store: independent ID space that never touches the
 * editor snapshot or undo history.
 */
export function createObjectMarkers(options?: MarkerOptions) {
  let store: ReturnType<typeof createMarkerStore> | undefined;
  const items = new Map<string, VenueMarker>();
  let measureContext: CanvasRenderingContext2D | null | undefined;

  function measureLabel(label: string) {
    measureContext ??= document.createElement("canvas").getContext("2d");
    if (!measureContext) return label.length * 12;
    measureContext.font = options?.font ?? "600 12px system-ui, sans-serif";
    return measureContext.measureText(label).width;
  }

  function buildStore(doc: VenueDocument) {
    let seats: Map<string, VenueDocument["seats"][number]> | undefined;
    return createMarkerStore(doc, (id) => {
      seats ??= new Map(doc.seats.map((s) => [s.id, s]));
      return seats.get(id);
    });
  }

  return {
    /** A new document may drop anchors. Keep only markers that still resolve. */
    rebuild(doc: VenueDocument) {
      if (!items.size) {
        store?.clear();
        store = undefined;
        return;
      }
      const next = buildStore(doc);
      for (const [id, m] of [...items]) {
        try {
          next.update([[id, m]]);
        } catch {
          items.delete(id);
        }
      }
      store?.clear();
      store = next;
    },
    set(doc: VenueDocument, next: readonly VenueMarker[]) {
      const batch = Array.from(next, (m) => [m?.id, m] as const);
      const target = store ?? buildStore(doc);
      target.update(batch, true);
      store = target;
      items.clear();
      for (const [id, m] of batch) items.set(id, m);
      if (!items.size) {
        target.clear();
        store = undefined;
      }
    },
    patch(
      doc: VenueDocument,
      changes: Iterable<readonly [string, VenueMarker | null]>,
    ) {
      const batch = Array.from(changes);
      const target = store ?? buildStore(doc);
      target.update(batch);
      store = target;
      for (const [id, m] of batch)
        if (m === null) items.delete(id);
        else items.set(id, m);
      if (!items.size) {
        target.clear();
        store = undefined;
      }
    },
    project(viewport: ObjectMarkerViewport): ProjectedMarker[] {
      if (!store) return [];
      return store
        .project(viewport, options ?? {}, measureLabel)
        .map((p) => ({ ...p }));
    },
    clear() {
      store?.clear();
      store = undefined;
      items.clear();
    },
  };
}
