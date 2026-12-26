/** Stage only changed values before calling host code. A failed delivery leaves
 * the previous acknowledgement intact, so callers can retry the same input. */
export function deliverChanges<T>(
  applied: Map<string, T>,
  changes: Iterable<readonly [string, T | null]>,
  copy: (value: T) => T,
  deliver: () => void,
) {
  const pending = new Map<string, T | null>();
  for (const [id, value] of changes)
    pending.set(id, value === null ? null : copy(value));
  deliver();
  for (const [id, value] of pending) {
    if (value === null) applied.delete(id);
    else applied.set(id, value);
  }
}
