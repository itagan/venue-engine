// One instance per opening AND geometry revision. Capture it in each transport
// callback. Close the old instance even when reopening the same scope.
import {
  createSceneSync,
  createVisualFeed,
  type SceneSyncTarget,
  type SceneSyncPatch,
  type VisualBatch,
} from "@itagan/venue-engine/scene";

type Mount = { target: SceneSyncTarget; dispose(): void };
type Load = (
  scope: string,
  minimum: number,
  signal: AbortSignal,
) => Promise<VisualBatch>;

export function openVisualSession(scope: string, initial: Mount, load: Load) {
  let active = initial;
  let sync = createSceneSync(active.target);
  let closed = false;
  let generation = 0;
  let writing = false;
  let pending: { controller: AbortController; task: Promise<void> } | undefined;
  function idle() {
    if (writing) throw Error("Cannot change the target during delivery");
  }
  function write<T>(operation: () => T) {
    idle();
    if (closed) throw Error("Session closed");
    writing = true;
    try {
      return operation();
    } finally {
      writing = false;
    }
  }
  const feed = createVisualFeed(scope, {
    setSeatStates: (states) => sync.seatStates.update(states),
    patchSeatStates: (changes) => sync.seatStates.patch(changes),
  });

  // Share one bounded retry chain. Check the live floor again after every
  // await, including when the server ignored AbortSignal.
  async function pull(signal: AbortSignal) {
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const minimum = feed.requiredSnapshotRevision;
        if (signal.aborted || minimum === undefined) return;
        try {
          const full = await load(scope, minimum, signal);
          const required = feed.requiredSnapshotRevision;
          if (signal.aborted || required === undefined) return;
          if (full.scope !== scope || full.revision < required)
            throw Error("Obsolete recovery snapshot");
          write(() => feed.push(full, true));
          return;
        } catch (error) {
          if (signal.aborted) return;
          if (attempt === 2) throw error;
        }
      }
    } finally {
      if (pending?.controller.signal === signal) pending = undefined;
    }
  }
  function recover() {
    idle();
    if (closed || feed.requiredSnapshotRevision === undefined)
      return Promise.resolve();
    if (pending) return pending.task;
    const controller = new AbortController();
    // A loader may ignore abort indefinitely. Release all waiting callers
    // even then. The signal checks in pull still fence off a late result.
    const cancelled = new Promise<void>((resolve) => {
      controller.signal.addEventListener("abort", () => resolve(), {
        once: true,
      });
    });
    const task = Promise.race([
      Promise.resolve().then(() => pull(controller.signal)),
      cancelled,
    ]);
    pending = { controller, task };
    return task;
  }
  return {
    get revision() {
      return feed.revision;
    },
    get minimum() {
      return feed.requiredSnapshotRevision;
    },
    recover,
    async receive(batch: VisualBatch, full = false) {
      if (closed || batch.scope !== scope) return;
      const status = write(() => feed.push(batch, full));
      if (status === "resync") await recover();
      else if (status === "applied" && full && pending) {
        const prior = pending;
        pending = undefined;
        prior.controller.abort();
      }
    },
    decorate(delta: Pick<SceneSyncPatch, "markers" | "seatOverlays">) {
      return write(() =>
        sync.patch({
          markers: delta.markers,
          seatOverlays: delta.seatOverlays,
        }),
      );
    },
    // Mount into a fresh hidden host. Do not dispose the old host until
    // all channels of the latest acknowledged snapshot have been accepted.
    async switchTo(mount: () => Promise<Mount>) {
      idle();
      if (closed) return false;
      const ticket = ++generation;
      const next = await mount();
      if (next.target === active.target) throw Error("Expected a fresh target");
      if (closed || ticket !== generation) {
        next.dispose();
        return false;
      }
      const previous = active;
      try {
        write(() => {
          const candidate = createSceneSync(next.target);
          candidate.update(sync.snapshot());
          active = next;
          sync = candidate;
        });
      } catch (error) {
        next.dispose();
        throw error;
      }
      previous.dispose();
      return true;
    },
    close() {
      idle();
      if (closed) return;
      closed = true;
      generation++;
      pending?.controller.abort();
      pending = undefined;
      active.dispose();
    },
  };
}
