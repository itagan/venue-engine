import { VenueError } from "./errors";

type Snapshot<T> = ReadonlyMap<string, T>;
type Changes<T> = Iterable<readonly [string, T | null]>;
type Equal<T> = (a: T, b: T) => boolean;

/** Keep the guard active while reading iterators as well as during delivery. */
export function exclusive() {
  let busy = false;
  return function run<R>(operation: () => R): R {
    if (busy) throw new VenueError("CONFLICT", "视觉同步期间不可重入");
    busy = true;
    try {
      return operation();
    } finally {
      busy = false;
    }
  };
}

export function visitDiff<T extends object | string>(
  previous: Snapshot<T>,
  next: Snapshot<T>,
  same: Equal<T>,
  emit: (id: string, value: T | null) => void,
) {
  if (previous === next) return;
  // Equal sizes alone cannot rule out a delete + insert. When every key
  // was present, a full refresh needs no second scan over the old snapshot.
  let removals = previous.size !== next.size;
  // Iterate keys to avoid a temporary entry tuple per seat in large snapshots.
  for (const id of next.keys()) {
    const value = next.get(id)!;
    const old = previous.get(id);
    if (old === undefined) removals = true;
    if (old === undefined || !same(old, value)) emit(id, value);
  }
  if (removals)
    for (const id of previous.keys()) if (!next.has(id)) emit(id, null);
}

export function diffValues<T extends object>(
  previous: Snapshot<T>,
  next: Snapshot<T>,
  same: Equal<T>,
): Array<[string, T | null]> {
  const changes: Array<[string, T | null]> = [];
  visitDiff(previous, next, same, (id, value) => changes.push([id, value]));
  return changes;
}

/** Detach nested marker/overlay values before crossing into host code. */
export function copyChanges<T extends object>(
  changes: Changes<T>,
  copy: (value: T) => T,
) {
  return Array.from(
    changes,
    ([id, value]) => [id, value && copy(value)] as const,
  );
}

/** Keep confirmed values separate from IDs touched by a failed patch, so
 * the next write can repair just those IDs and apply its delta. A failed full
 * replacement can affect unknown IDs, so it requires another full write. */
export function createVisualChannel<T extends object>(
  copy: (value: T) => T,
  same: Equal<T>,
  send: (changes: Map<string, T | null>) => void,
  replace?: (values: Snapshot<T>) => void,
  accept?: (id: string, value: T) => boolean,
  sendOne?: (id: string, value: T | null) => void,
) {
  let applied = new Map<string, T>();
  const uncertain = new Set<string>();
  const run = exclusive();
  let initialized = false;
  let replacementFailed = false;

  function snapshot(values: Snapshot<T>) {
    const result = new Map<string, T>();
    for (const [id, value] of values)
      if (!accept || accept(id, value)) result.set(id, copy(value));
    return result;
  }

  function attempt(values: ReadonlyMap<string, unknown>, write: () => void) {
    try {
      write();
    } catch (error) {
      for (const id of values.keys()) uncertain.add(id);
      throw error;
    }
    uncertain.clear();
    initialized = true;
  }

  function patch(changes: Map<string, T | null>) {
    // A single record needs no second map traversal. Keep the
    // confirmed value outside the collection owned by the receiving target.
    if (sendOne && changes.size === 1 && !uncertain.size) {
      const [id, next] = changes.entries().next().value!;
      const old = applied.get(id);
      const value = next && accept && !accept(id, next) ? null : next;
      if (next && !value && !old) return false;
      if (value && old && same(old, value)) return false;
      const pending = value && copy(value);
      try {
        sendOne(id, pending);
      } catch (error) {
        uncertain.add(id);
        throw error;
      }
      initialized = true;
      if (pending) applied.set(id, pending);
      else applied.delete(id);
      return true;
    }
    return deliver(changes);
  }

  function deliver(changes: Map<string, T | null>, full?: Snapshot<T>) {
    for (const id of uncertain)
      if (!changes.has(id)) changes.set(id, (full ?? applied).get(id) ?? null);
    for (const [id, value] of changes) {
      const old = applied.get(id);
      if (value && accept && !accept(id, value)) {
        // A marker may have moved from a valid seat to a removed anchor.
        if (old || uncertain.has(id)) changes.set(id, null);
        else changes.delete(id);
      } else if (
        !full &&
        value &&
        old &&
        same(old, value) &&
        !uncertain.has(id)
      )
        changes.delete(id);
      else if (value) changes.set(id, copy(value));
    }
    if (!changes.size) return false;
    // Each adapter exposes only detached entries to its target.
    attempt(changes, () => send(changes));
    for (const [id, value] of changes) {
      if (value === null) applied.delete(id);
      else applied.set(id, value);
    }
    return true;
  }

  function update(next: Snapshot<T>) {
    if (initialized || !replace) {
      const changes = new Map<string, T | null>();
      visitDiff(applied, next, same, (id, value) => changes.set(id, value));
      return deliver(changes, next);
    }
    const pending = snapshot(next);
    const changed = !!(pending.size || uncertain.size || replacementFailed);
    try {
      replace(new Map(pending));
    } catch (error) {
      // A replacement may have touched keys the synchronizer never managed.
      replacementFailed = true;
      throw error;
    }
    initialized = true;
    replacementFailed = false;
    uncertain.clear();
    applied = pending;
    return changed;
  }
  function reset() {
    applied.clear();
    uncertain.clear();
    initialized = false;
    replacementFailed = false;
  }
  return {
    get size() {
      return applied.size;
    },
    snapshot(options?: { requireConfirmed?: boolean }) {
      return run(() => {
        if (options?.requireConfirmed && (replacementFailed || uncertain.size))
          throw new VenueError("CONFLICT", "视觉状态存在未确认的写入");
        return snapshot(applied);
      });
    },
    patch(input: Changes<T>) {
      return run(() => {
        if (replacementFailed)
          throw new VenueError("CONFLICT", "全量视觉状态写入失败，请重送全量");
        // Only the single-entry path is read-only. Materialize all other
        // iterables before delivery to preserve duplicate and retry semantics.
        return patch(
          sendOne &&
            !uncertain.size &&
            input instanceof Map &&
            input.size === 1 &&
            input[Symbol.iterator] === Map.prototype.entries &&
            input.entries === Map.prototype.entries
            ? input
            : new Map(input),
        );
      });
    },
    update(next: Snapshot<T>) {
      return run(() => update(next));
    },
    clear() {
      run(() => {
        if (applied.size || uncertain.size || replacementFailed)
          update(new Map());
        reset();
      });
    },
    reset() {
      run(reset);
    },
  };
}
