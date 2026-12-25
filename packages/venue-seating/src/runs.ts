import { VenueError } from "@itagan/venue-engine";
import { auction } from "./pair-matching.js";
import { conflictOf, type TableRule } from "./rules.js";
import type { AllocationRequest, AllocationPreview } from "./seating.js";

/** Ordered undirected links. As with other pairs, each link applies when both endpoints are assigned. */
export function adjacentRun(ids: readonly string[]): TableRule[] {
  if (
    ids.length < 2 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !id.trim())
  )
    throw new VenueError("INVALID_ARGUMENT", "连座人员无效");
  return ids
    .slice(1)
    .map((right, i) => ({ left: ids[i], right, kind: "adjacent" }));
}
function paths(edges: readonly (readonly [string, string])[]) {
  const graph = new Map<string, Set<string>>();
  function connect(a: string, b: string) {
    const set = graph.get(a) ?? new Set<string>();
    graph.set(a, set.add(b));
    return set.size <= 2;
  }
  for (const [a, b] of edges) if (!connect(a, b) || !connect(b, a)) return;
  const lines: string[][] = [],
    seen = new Set<string>();
  for (const [first, set] of graph) {
    if (set.size !== 1 || seen.has(first)) continue;
    const line: string[] = [];
    let id: string | undefined = first;
    while (id !== undefined) {
      line.push(id);
      seen.add(id);
      id = [...graph.get(id)!].find((s) => !seen.has(s));
    }
    lines.push(line);
  }
  if (seen.size === graph.size) return lines;
}

/** A length k window contains exactly one seat with index divisible by k.
 * Reserving only that actual seat relaxes disjointness. A collision-free
 * optimum of this relaxation certifies the full solution, even for mixed k.
 */
export async function matchRuns(
  input: AllocationRequest,
  costs: Map<string, Map<string, number>>,
  check: () => void,
): Promise<AllocationPreview | undefined> {
  const rules = input.rules;
  if (!rules?.neighbors?.length) return;
  const groups = paths(
    rules.pairs
      .filter((p) => p.kind === "adjacent")
      .map((p) => [p.left, p.right]),
  );
  if (!groups || groups.flat().length !== input.people.length) return;
  const lines = paths(rules.neighbors);
  if (!lines) return;
  const index = new Map<string, { line: string[]; i: number }>();
  for (const line of lines)
    line.forEach((seat, i) => index.set(seat, { line, i }));
  const fixed = new Map(input.locked?.map((a) => [a.personId, a.seatId]));
  const reserved = new Map(input.locked?.map((a) => [a.seatId, a.personId]));
  type Window = {
    slot: string;
    cost: number;
    line: string[];
    start: number;
    step: number;
    aligned: boolean;
  };
  const rows: { options: Window[] }[] = [];
  let work = 0;
  for (const group of groups) {
    check();
    const k = group.length,
      options = new Map<string, Window>();
    for (const seat of costs.get(group[0])?.keys() ?? []) {
      const pos = index.get(seat);
      if (!pos) continue;
      const { line, i: start } = pos;
      direction: for (const step of [1, -1]) {
        const end = start + step * (k - 1);
        if (end < 0 || end >= line.length) continue;
        let cost = 0;
        for (let j = 0; j < k; j++) {
          if (++work % 4096 === 0) {
            check();
            if (work > 4000000) return;
          }
          const p = group[j],
            s = line[start + step * j],
            value = costs.get(p)?.get(s);
          if (
            value === undefined ||
            (fixed.has(p) && fixed.get(p) !== s) ||
            (reserved.has(s) && reserved.get(s) !== p)
          )
            continue direction;
          cost += value;
        }
        const low = Math.min(start, end),
          slot = line[Math.ceil(low / k) * k],
          aligned = low % k === 0,
          prev = options.get(slot);
        if (
          !prev ||
          cost < prev.cost ||
          (cost === prev.cost && aligned && !prev.aligned)
        )
          options.set(slot, { slot, cost, line, start, step, aligned });
      }
    }
    if (!options.size) return;
    rows.push({ options: [...options.values()] });
  }
  const chosen = await auction(rows, check);
  if (!chosen) return;
  const assignments = groups.flatMap((group, i) => {
    const { line, start, step } = chosen[i];
    return group.map((personId, j) => ({
      personId,
      seatId: line[start + step * j],
    }));
  });
  if (
    new Set(assignments.map((a) => a.seatId)).size !== assignments.length ||
    conflictOf(rules, assignments)
  )
    return;
  return {
    assignments,
    revision: input.revision,
    cost: chosen.reduce((n, item) => n + item.cost, 0),
    unassigned: [],
  };
}
