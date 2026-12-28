// A painting adapter for already confirmed domain state. Never buffer raw
// revisioned network batches here. The source owns all fields, not just color.
import type {
  createSceneSync,
  SeatVisualState,
  SeatOverlay,
} from "@itagan/venue-engine/scene";

type Resolver = {
  state(id: string): SeatVisualState | null;
  overlay(id: string): SeatOverlay | null;
};
export function visualDelta(
  sync: ReturnType<typeof createSceneSync>,
  source: Resolver,
) {
  let dirty = new Set<string>();
  let flushing = false;
  let needsSnapshot = false;
  function* changes<T>(ids: Set<string>, resolve: (id: string) => T | null) {
    for (const id of ids) yield [id, resolve(id)] as const;
  }
  return {
    mark(id: string) {
      dirty.add(id);
    },
    // A full snapshot supersedes queued IDs, even when both maps are empty.
    flush(all?: {
      seatStates: ReadonlyMap<string, SeatVisualState>;
      seatOverlays: ReadonlyMap<string, SeatOverlay>;
    }) {
      if (flushing) throw Error("Nested flush");
      if (needsSnapshot && !all) throw Error("Retry authoritative snapshot");
      if (!all && !dirty.size) return false;
      const queued = dirty;
      dirty = new Set();
      flushing = true;
      try {
        if (all) {
          const changed = sync.update({
            seatStates: all.seatStates,
            seatOverlays: all.seatOverlays,
          });
          needsSnapshot = false;
          return changed;
        }
        return sync.patch({
          seatStates: changes(queued, (id) => source.state(id)),
          seatOverlays: changes(queued, (id) => source.overlay(id)),
        });
      } catch (error) {
        if (all) needsSnapshot = true;
        for (const id of queued) dirty.add(id);
        throw error;
      } finally {
        flushing = false;
      }
    },
  };
}
