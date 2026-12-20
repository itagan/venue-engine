import { VenueError } from "@itagan/venue-model/viewer";
import type {
  AllocationRequest,
  AllocationPreview,
  Solver,
  Assignment,
} from "./seating";

export interface TableRule {
  left: string;
  right: string;
  /** 仅在双方均获席位时检查。 */
  kind: "together" | "apart" | "adjacent" | "nonadjacent";
}
export interface SeatingRules {
  tableBySeat: Readonly<Record<string, string>>;
  limits?: readonly { table: string; people: readonly string[]; max: number }[];
  pairs: readonly TableRule[];
  /** Explicit undirected adjacency. Do not infer adjacency across aisles from seat numbers. */
  neighbors?: readonly (readonly [string, string])[];
}

function adjacency(rules: SeatingRules) {
  const graph = new Map<string, Set<string>>();
  for (const [a, b] of rules.neighbors ?? []) {
    if (!graph.has(a)) graph.set(a, new Set());
    if (!graph.has(b)) graph.set(b, new Set());
    graph.get(a)!.add(b);
    graph.get(b)!.add(a);
  }
  return (a: string, b: string) => graph.get(a)?.has(b) ?? false;
}
function spatial(kind: TableRule["kind"]) {
  return kind === "adjacent" || kind === "nonadjacent";
}
/** 同一判定用于锁定预检、搜索分支和服务端返回值校验。 */
export function conflictOf(
  rules: SeatingRules,
  assignments: readonly Assignment[],
  near = adjacency(rules),
) {
  const table = new Map(
    assignments.map((a) => [a.personId, rules.tableBySeat[a.seatId]]),
  );
  for (const limit of rules.limits ?? []) {
    const excess: string[] = [];
    for (const id of limit.people)
      if (table.get(id) === limit.table) {
        excess.push(id);
        if (excess.length > limit.max) return { table: limit.table, excess };
      }
  }
  const seat = new Map(assignments.map((a) => [a.personId, a.seatId]));
  for (const pair of rules.pairs) {
    if (spatial(pair.kind)) {
      const a = seat.get(pair.left),
        b = seat.get(pair.right);
      if (a && b && near(a, b) !== (pair.kind === "adjacent"))
        return { pair, at: a, table: rules.tableBySeat[a] };
      continue;
    }
    const a = table.get(pair.left),
      b = table.get(pair.right);
    if (a && b && (a === b) !== (pair.kind === "together"))
      return { pair, table: a };
  }
}

export function validateRules(input: AllocationRequest) {
  const people = new Set(input.people);
  const priority = new Set(input.priority);
  if (
    priority.size !== (input.priority?.length ?? 0) ||
    [...priority].some((id) => !people.has(id))
  )
    throw new VenueError("INVALID_ARGUMENT", "优先人员无效");
  const rules = input.rules;
  if (!rules) return;
  for (const id of input.seats) {
    const key = rules.tableBySeat[id];
    if (
      !Object.hasOwn(rules.tableBySeat, id) ||
      typeof key !== "string" ||
      !key.trim()
    )
      throw new VenueError("INVALID_ARGUMENT", "缺少席位桌组");
  }
  const seats = new Set(input.seats);
  for (const edge of rules.neighbors ?? [])
    if (
      !Array.isArray(edge) ||
      edge.length !== 2 ||
      edge[0] === edge[1] ||
      !seats.has(edge[0]) ||
      !seats.has(edge[1])
    )
      throw new VenueError("INVALID_ARGUMENT", "相邻席位无效");
  for (const { left, right, kind } of rules.pairs)
    if (
      !people.has(left) ||
      !people.has(right) ||
      left === right ||
      !["together", "apart", "adjacent", "nonadjacent"].includes(kind) ||
      (spatial(kind) && !rules.neighbors)
    )
      throw new VenueError("INVALID_ARGUMENT", "同桌规则无效");
  const tables = new Set(input.seats.map((id) => rules.tableBySeat[id]));
  for (const l of rules.limits ?? []) {
    if (
      !tables.has(l.table) ||
      !Number.isSafeInteger(l.max) ||
      l.max < 0 ||
      !Array.isArray(l.people) ||
      new Set(l.people).size !== l.people.length ||
      l.people.some((id) => !people.has(id))
    )
      throw new VenueError("INVALID_ARGUMENT", "桌组人数上限无效");
  }
  if (conflictOf(rules, input.locked ?? []))
    throw new VenueError("CONFLICT", "锁定与桌组规则冲突");
}

/** 每个松弛子问题都给出可达到的最优上界。出现冲突才分裂候选集。 */
export async function solveTables(
  input: AllocationRequest,
  solve: Solver,
  check: () => void,
  remaining: () => number,
  signal?: AbortSignal,
) {
  const rules = input.rules!;
  const priority = new Set(input.priority);
  const locked = new Set(input.locked?.map((a) => a.personId));
  const candidatePeople = new Set(input.candidates.map((a) => a.personId));
  const rank = (r: AllocationPreview) =>
    r.assignments.reduce((n, a) => n + Number(priority.has(a.personId)), 0);
  const better = (a: AllocationPreview, b: AllocationPreview) =>
    a.assignments.length !== b.assignments.length
      ? a.assignments.length > b.assignments.length
      : rank(a) !== rank(b)
        ? rank(a) > rank(b)
        : a.cost < b.cost;
  let best: AllocationPreview | undefined;
  // 将已锁定事实传播到候选边，淘汰被占座、满额桌和违反同桌关系的边。
  const fixed = new Map(input.locked?.map((a) => [a.personId, a.seatId]));
  const occupied = new Set(fixed.values());
  const denied = new Map<string, Set<string>>();
  const required = new Map<string, string>();
  const impossible = new Set<string>();
  const deny = (id: string, table: string) => {
    if (!denied.has(id)) denied.set(id, new Set());
    denied.get(id)!.add(table);
  };
  for (const limit of rules.limits ?? []) {
    check();
    if (
      limit.people.filter(
        (id) =>
          fixed.has(id) && rules.tableBySeat[fixed.get(id)!] === limit.table,
      ).length === limit.max
    )
      for (const id of limit.people) deny(id, limit.table);
  }
  const near = adjacency(rules);
  const requirements = new Map<string, { id: string; adjacent: boolean }[]>();
  for (const { left, right, kind } of rules.pairs) {
    const bound = fixed.has(left) ? left : right;
    if (!fixed.has(bound)) continue;
    const other = bound === left ? right : left;
    if (spatial(kind)) {
      if (!requirements.has(other)) requirements.set(other, []);
      requirements
        .get(other)!
        .push({ id: fixed.get(bound)!, adjacent: kind === "adjacent" });
      continue;
    }
    const table = rules.tableBySeat[fixed.get(bound)!];
    if (kind === "apart") deny(other, table);
    else if (required.has(other) && required.get(other) !== table)
      impossible.add(other);
    else required.set(other, table);
  }
  const pending: (() => AllocationRequest["candidates"])[] = [
    () =>
      input.candidates.filter(({ personId: id, seatId }) => {
        if (fixed.has(id)) return fixed.get(id) === seatId;
        const table = rules.tableBySeat[seatId];
        return (
          !occupied.has(seatId) &&
          !requirements
            .get(id)
            ?.some((r) => near(r.id, seatId) !== r.adjacent) &&
          !impossible.has(id) &&
          !denied.get(id)?.has(table) &&
          (!required.has(id) || required.get(id) === table)
        );
      }),
  ];
  let tick = performance.now();
  while (pending.length) {
    if (performance.now() - tick > 8) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      tick = performance.now();
    }
    check();
    const candidates = pending.pop()!();
    const result = await solve(
      { ...input, rules: undefined, candidates },
      { signal, timeoutMs: Math.max(0, remaining()) },
    );
    if (best && !better(result, best)) continue;
    const conflict = conflictOf(rules, result.assignments, near);
    if (!conflict) {
      best = result;
      continue;
    }
    const { pair, table, excess } = conflict;
    // 任意超额的 max+1 人中，至少一人必须离开此桌。按首位离桌者分支。
    if (excess) {
      const order = new Map(excess.map((id, i) => [id, i]));
      excess.forEach((id, i) => {
        if (!locked.has(id))
          pending.push(() =>
            candidates.filter((a) => {
              const rank = order.get(a.personId);
              if (rank === undefined || rank > i) return true;
              return (rules.tableBySeat[a.seatId] === table) === rank < i;
            }),
          );
      });
      continue;
    }
    const at = conflict.at;
    if (at) {
      if (!locked.has(pair.left))
        pending.push(() =>
          candidates.filter((a) => a.personId !== pair.left || a.seatId !== at),
        );
      if (!locked.has(pair.right))
        pending.push(() =>
          candidates.filter(
            (a) =>
              a.personId !== pair.right ||
              near(at, a.seatId) === (pair.kind === "adjacent"),
          ),
        );
      continue;
    }
    // 左侧不在此桌，或右侧遵守左侧当前桌的约束。两支均严格减少候选。
    if (!locked.has(pair.left))
      pending.push(() =>
        candidates.filter(
          (a) =>
            a.personId !== pair.left || rules.tableBySeat[a.seatId] !== table,
        ),
      );
    if (!locked.has(pair.right))
      pending.push(() =>
        candidates.filter(
          (a) =>
            a.personId !== pair.right ||
            (rules.tableBySeat[a.seatId] === table) ===
              (pair.kind === "together"),
        ),
      );
  }
  check();
  if (!best) throw new VenueError("CONFLICT", "锁定与桌组规则冲突");
  for (const missing of best.unassigned)
    if (
      candidatePeople.has(missing.personId) &&
      missing.reason === "no-candidate"
    )
      missing.reason = "constraint";
  return best;
}

/**
 * Relax seat exclusivity between blocks and any cross-block rules. A full,
 * feasible solution attaining every block minimum certifies global optimality.
 * Never return a more expensive greedy substitute when minima clash.
 */
export function certifiedBlocks(
  input: AllocationRequest,
  costs: Map<string, Map<string, number>>,
  check: () => void,
): AllocationPreview | undefined {
  const rules = input.rules!;
  if (!rules.pairs.length) return;
  const mates = new Map<string, string>(),
    conditions = new Map<string, Set<TableRule["kind"]>>();
  // Prefer sparse adjacency restrictions to reduce the Cartesian search.
  for (const adjacent of [true, false])
    for (const { left, right, kind } of rules.pairs) {
      if ((kind === "adjacent") !== adjacent) continue;
      if (!mates.has(left) && !mates.has(right)) {
        mates.set(left, right);
        mates.set(right, left);
        const kinds = new Set<TableRule["kind"]>();
        conditions.set(left, kinds);
        conditions.set(right, kinds);
      }
      if (mates.get(left) === right) conditions.get(left)!.add(kind);
    }
  const edges = new Map<string, Set<string>>();
  for (const [a, b] of rules.neighbors ?? []) {
    if (!edges.has(a)) edges.set(a, new Set());
    if (!edges.has(b)) edges.set(b, new Set());
    edges.get(a)!.add(b);
    edges.get(b)!.add(a);
  }
  const fixed = new Map(input.locked?.map((a) => [a.personId, a.seatId]));
  const reserved = new Set(fixed.values());
  const assigned = new Map<string, string>(),
    used = new Set<string>();
  let cost = 0,
    work = 0;
  for (const p of input.people) {
    if (assigned.has(p)) continue;
    check();
    const q = mates.get(p),
      kinds = conditions.get(p),
      left = costs.get(p),
      right = q && costs.get(q);
    if (!left || (q && !right)) return;
    let min = Infinity,
      x: string | undefined,
      y: string | undefined;
    for (const [a, ca] of left) {
      if ((fixed.has(p) || reserved.has(a)) && fixed.get(p) !== a) continue;
      if (!q || !right) {
        if (ca < min || (ca === min && x && used.has(x))) {
          x = a;
          min = ca;
        }
        continue;
      }
      const near = edges.get(a);
      const candidates = kinds!.has("adjacent") ? (near ?? []) : right.keys();
      for (const b of candidates) {
        if (++work > 2000000) return;
        if (!(work % 4096)) check();
        const cb = right.get(b);
        if (
          cb === undefined ||
          a === b ||
          ca + cb > min ||
          ((fixed.has(q) || reserved.has(b)) && fixed.get(q) !== b)
        )
          continue;
        const same = rules.tableBySeat[a] === rules.tableBySeat[b];
        if (
          (same ? kinds!.has("apart") : kinds!.has("together")) ||
          (kinds!.has("nonadjacent") && near?.has(b))
        )
          continue;
        if (ca + cb < min || used.has(x!) || used.has(y!)) {
          min = ca + cb;
          x = a;
          y = b;
        }
      }
    }
    if (!x || used.has(x) || (q && (!y || used.has(y)))) return;
    assigned.set(p, x);
    used.add(x);
    cost += min;
    if (q) {
      assigned.set(q, y!);
      used.add(y!);
    }
  }
  const assignments = input.people.map((personId) => ({
    personId,
    seatId: assigned.get(personId)!,
  }));
  if (conflictOf(rules, assignments)) return;
  return { revision: input.revision, assignments, cost, unassigned: [] };
}
