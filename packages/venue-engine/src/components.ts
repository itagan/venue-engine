import type {
  AllocationRequest,
  AllocationPreview,
  Solver,
  Assignment,
} from "./seating";
import type { SeatingRules, TableRule } from "./rules";

/** Only split when neither a shared seat nor a rule connects the two components. */
export async function solveComponents(
  input: AllocationRequest,
  solve: Solver,
  check: () => void,
  remaining: () => number,
  signal?: AbortSignal,
): Promise<AllocationPreview | undefined> {
  const rules = input.rules!;
  const parent = new Map(input.people.map((id) => [id, id]));
  function root(id: string): string {
    while (parent.get(id) !== id) {
      const next = parent.get(id)!;
      parent.set(id, parent.get(next)!);
      id = next;
    }
    return id;
  }
  function join(a: string, b: string) {
    const x = root(a),
      y = root(b);
    if (x !== y) parent.set(x, y);
  }
  const owner = new Map<string, string>();
  for (const { personId, seatId } of input.candidates) {
    const other = owner.get(seatId);
    if (other) join(personId, other);
    else owner.set(seatId, personId);
  }
  for (const { left, right } of rules.pairs) join(left, right);
  for (const limit of rules.limits ?? [])
    for (const id of limit.people) join(limit.people[0], id);
  check();
  type Part = {
    people: string[];
    seats: string[];
    candidates: AllocationRequest["candidates"][number][];
    locked: Assignment[];
    priority: string[];
    pairs: TableRule[];
    limits: NonNullable<SeatingRules["limits"]>[number][];
    neighbors: (readonly [string, string])[];
    tables: Set<string>;
  };
  const parts = new Map<string, Part>();
  for (const id of input.people) {
    const key = root(id);
    if (!parts.has(key))
      parts.set(key, {
        people: [],
        seats: [],
        candidates: [],
        locked: [],
        priority: [],
        pairs: [],
        limits: [],
        neighbors: [],
        tables: new Set(),
      });
    parts.get(key)!.people.push(id);
  }
  if (parts.size <= 1) return;
  const byPerson = (id: string) => parts.get(root(id))!;
  for (const id of input.seats) {
    const person = owner.get(id);
    if (person) {
      const part = byPerson(person);
      part.seats.push(id);
      part.tables.add(rules.tableBySeat[id]);
    }
  }
  for (const edge of input.candidates)
    byPerson(edge.personId).candidates.push(edge);
  for (const edge of input.locked ?? [])
    byPerson(edge.personId).locked.push(edge);
  for (const id of input.priority ?? []) byPerson(id).priority.push(id);
  for (const pair of rules.pairs) byPerson(pair.left).pairs.push(pair);
  for (const limit of rules.limits ?? []) {
    if (!limit.people.length) continue;
    const part = byPerson(limit.people[0]);
    if (part.tables.has(limit.table)) part.limits.push(limit);
  }
  for (const edge of rules.neighbors ?? []) {
    const a = owner.get(edge[0]),
      b = owner.get(edge[1]);
    if (a && b && root(a) === root(b)) byPerson(a).neighbors.push(edge);
  }
  const result: AllocationPreview = {
    revision: input.revision,
    cost: 0,
    assignments: [],
    unassigned: [],
  };
  let tick = performance.now();
  for (const {
    people,
    seats,
    candidates,
    priority,
    locked,
    pairs,
    limits,
    neighbors,
  } of parts.values()) {
    if (performance.now() - tick > 8) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      tick = performance.now();
    }
    check();
    if (!candidates.length) {
      for (const personId of people)
        result.unassigned.push({ personId, reason: "no-candidate" });
      continue;
    }
    const child = await solve(
      {
        revision: input.revision,
        people,
        seats,
        candidates,
        priority,
        locked,
        rules:
          pairs.length || limits.length
            ? {
                pairs,
                limits,
                neighbors,
                tableBySeat: Object.fromEntries(
                  seats.map((id) => [id, rules.tableBySeat[id]]),
                ),
              }
            : undefined,
      },
      { signal, timeoutMs: Math.max(0, remaining()) },
    );
    result.cost += child.cost;
    for (const a of child.assignments) result.assignments.push(a);
    for (const u of child.unassigned) result.unassigned.push(u);
  }
  return result;
}
