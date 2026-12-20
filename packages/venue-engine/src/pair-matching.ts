import type { AllocationRequest, AllocationPreview } from "./seating";
import { conflictOf } from "./rules";

type Option = { slot: string; a: string; b: string; cost: number };

/**
 * Contract isolated two-seat edges and disjoint mandatory adjacent pairs.
 * Cross-pair rules are relaxed only while computing a lower bound. Return a
 * solution only if it achieves full coverage and all original constraints.
 */
export async function matchAdjacentPairs(
  input: AllocationRequest,
  costs: Map<string, Map<string, number>>,
  check: () => void,
): Promise<AllocationPreview | undefined> {
  const rules = input.rules;
  if (
    !rules?.neighbors?.length ||
    input.people.length % 2 ||
    !input.people.length
  )
    return;
  const mates = new Map<string, string>(),
    neighbors = new Map<string, string>();
  function link(map: Map<string, string>, a: string, b: string) {
    if ((map.has(a) && map.get(a) !== b) || (map.has(b) && map.get(b) !== a))
      return false;
    map.set(a, b);
    map.set(b, a);
    return true;
  }
  for (const { kind, left, right } of rules.pairs)
    if (kind === "adjacent" && !link(mates, left, right)) return;
  if (mates.size !== input.people.length) return;
  for (const [a, b] of rules.neighbors) if (!link(neighbors, a, b)) return;
  if (neighbors.size < mates.size) return;
  const locked = new Map(input.locked?.map((a) => [a.personId, a.seatId]));
  const reserved = new Map(input.locked?.map((a) => [a.seatId, a.personId]));
  function allowed(p: string, s: string) {
    return (
      (!locked.has(p) || locked.get(p) === s) &&
      (!reserved.has(s) || reserved.get(s) === p)
    );
  }
  const rows: { left: string; right: string; options: Option[] }[] = [];

  for (const left of input.people) {
    const right = mates.get(left)!;
    if (left > right) continue;
    check();
    const row = new Map<string, Option>();
    for (const [a, ca] of costs.get(left) ?? []) {
      const b = neighbors.get(a);
      if (!b || !allowed(left, a) || !allowed(right, b)) continue;
      const cb = costs.get(right)?.get(b);
      if (cb === undefined) continue;
      const slot = a < b ? a : b,
        cost = ca + cb;
      if (cost < (row.get(slot)?.cost ?? Infinity))
        row.set(slot, { slot, a, b, cost });
    }
    if (!row.size) return;
    rows.push({ left, right, options: [...row.values()] });
  }
  const chosen = await auction(rows, check);
  if (!chosen) return;
  const assignments = rows.flatMap(({ left, right }, i) => [
    { personId: left, seatId: chosen[i].a },
    { personId: right, seatId: chosen[i].b },
  ]);
  if (conflictOf(rules, assignments)) return;
  return {
    revision: input.revision,
    assignments,
    unassigned: [],
    cost: chosen.reduce((n, o) => n + o.cost, 0),
  };
}

export async function auction<T extends { slot: string; cost: number }>(
  rows: { options: T[] }[],
  check: () => void,
) {
  const edges = rows.reduce((n, row) => n + row.options.length, 0);
  // Integer auction with epsilon=1 and costs scaled by n+1. A complete
  // matching has gap <=n scaled units, hence strictly below one original unit.
  // Unused slots always have price zero. Fall back on unsafe sums or bid cap.
  const factor = rows.length + 1,
    prices = new Map<string, number>(),
    owners = new Map<string, number>();
  const queue = rows.map((_, i) => i),
    chosen: T[] = [];
  let work = 0,
    last = performance.now();
  const cap = Math.min(8000000, Math.max(50000, edges * 60));
  while (queue.length) {
    const i = queue.pop()!,
      row = rows[i];
    if (work + row.options.length > cap) return;
    work += row.options.length;
    if (performance.now() - last > 8) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      check();
      last = performance.now();
    }
    let best = Infinity,
      next = Infinity,
      choice: T | undefined;
    for (const option of row.options) {
      const score = option.cost * factor + (prices.get(option.slot) ?? 0);
      if (!Number.isSafeInteger(score)) return;
      if (score < best) {
        next = best;
        best = score;
        choice = option;
      } else if (score < next) next = score;
    }
    const slot = choice!.slot;
    const price =
      (prices.get(slot) ?? 0) + (next === Infinity ? 0 : next - best) + 1;
    if (!Number.isSafeInteger(price)) return;
    const evicted = owners.get(slot);
    if (evicted !== undefined) queue.push(evicted);
    chosen[i] = choice!;
    owners.set(slot, i);
    prices.set(slot, price);
  }
  check();
  return chosen;
}
