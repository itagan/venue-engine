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

export function diffValues<T extends object>(
  previous: Snapshot<T>,
  next: Snapshot<T>,
  same: Equal<T>,
): Array<[string, T | null]> {
  const changes: Array<[string, T | null]> = [];
  if (previous === next) return changes;
  for (const [id, value] of next) {
    const old = previous.get(id);
    if (!old || !same(old, value)) changes.push([id, value]);
  }
  for (const id of previous.keys()) if (!next.has(id)) changes.push([id, null]);
  return changes;
}

/** Keep confirmed values separate from IDs touched by a failed patch, so
 * the next write can repair just those IDs and apply its delta. A failed full
 * replacement can affect unknown IDs, so it requires another full write. */
export function createVisualChannel<T extends object>(
  copy: (value: T) => T,
  same: Equal<T>,
  send: (changes: Map<string, T | null>) => void,
  replace?: (values: Snapshot<T>) => void,
) {
  let applied = new Map<string, T>();
  const uncertain = new Set<string>();
  const run = exclusive();
  let initialized = false;
  let replacementFailed = false;

  function snapshot(values: Snapshot<T>) {
    const result = new Map<string, T>();
    for (const [id, value] of values) result.set(id, copy(value));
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

  function deliver(input: Changes<T>, full?: Snapshot<T>) {
    const changes = new Map(input);
    for (const id of uncertain)
      if (!changes.has(id)) changes.set(id, (full ?? applied).get(id) ?? null);
    for (const [id, value] of changes) {
      const old = applied.get(id);
      if (!full && old && value && same(old, value) && !uncertain.has(id))
        changes.delete(id);
      else if (value) changes.set(id, copy(value));
    }
    if (!changes.size) return false;
    // A target can retain, mutate or clear its delivery. Keep acknowledgements private.
    const delivery = new Map<string, T | null>();
    for (const [id, value] of changes)
      delivery.set(id, value && !Object.isFrozen(value) ? copy(value) : value);
    attempt(changes, () => send(delivery));
    for (const [id, value] of changes) {
      if (value === null) applied.delete(id);
      else applied.set(id, value);
    }
    return true;
  }

  function update(next: Snapshot<T>) {
    if (initialized || !replace)
      return deliver(diffValues(applied, next, same), next);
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
    snapshot() {
      return run(() => snapshot(applied));
    },
    patch(input: Changes<T>) {
      return run(() => {
        if (replacementFailed)
          throw new VenueError("CONFLICT", "全量视觉状态写入失败，请重送全量");
        return deliver(input);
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
