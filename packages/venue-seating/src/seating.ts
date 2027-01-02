import { createYielder } from "./yield.js";
import { VenueError } from "@itagan/venue-engine";
import { matchRuns } from "./runs.js";
export { adjacentRun } from "./runs.js";
import { matchAdjacentPairs } from "./pair-matching.js";
import { solveComponents } from "./components.js";
import {
  solveTables,
  certifiedBlocks,
  validateRules,
  conflictOf,
  type SeatingRules,
} from "./rules.js";
import { workerSolver, solveJob, type WorkerSolverOptions } from "./worker.js";
import {
  createSolverRegistry as createRegistry,
  type SolverBackend,
  type SolverRegistry,
} from "./backends.js";
export type { SolverBackend, SolverRegistry };
export function createSolverRegistry(fallback: Solver = solveAllocation) {
  return createRegistry(fallback, copyRequest, checkedSolve);
}
export type { SeatingRules, TableRule } from "./rules.js";
export function createWorkerSolver(
  factory: () => Worker,
  options?: WorkerSolverOptions,
) {
  return workerSolver(factory, validatePreview, options);
}
export function solveWorkerJob(
  job: Parameters<typeof solveJob>[0],
  solver: Solver = solveAllocation,
) {
  return solveJob(job, solver);
}
/** 输入按物理顺序排列。相邻关系由宿主根据过道、断列、整组规则定义。 */
export function contiguousRun<T extends { id: string }>(
  items: readonly T[],
  count: number,
  adjacent: (a: T, b: T) => boolean,
  cost: (item: T) => number,
  accept: (items: T[]) => boolean = () => true,
): T[] {
  if (!Number.isSafeInteger(count) || count < 1 || count > items.length)
    return [];
  let best: T[] = [],
    min = Infinity,
    start = 0,
    sum = 0;
  for (let i = 0; i < items.length; i++) {
    if (i && !adjacent(items[i - 1], items[i])) {
      start = i;
      sum = 0;
    }
    sum += cost(items[i]);
    if (i - start + 1 > count) sum -= cost(items[start++]);
    if (i - start + 1 !== count) continue;
    const score = Math.round(sum * 1e6);
    if (
      score > min ||
      (score === min && best.length && items[start].id >= best[0].id)
    )
      continue;
    const run = items.slice(start, i + 1);
    if (accept(run)) {
      best = run;
      min = score;
    }
  }
  return best;
}

const normalize = (value: string) =>
  value.normalize("NFKC").trim().toLowerCase();
export function createLookup<T>(
  items: readonly T[],
  fields: (item: T) => readonly [string, ...string[]],
) {
  const exact = new Map<string, T[]>();
  const rows = items.map((item) => {
    const [code, ...terms] = fields(item).map(normalize);
    if (!exact.has(code)) exact.set(code, []);
    exact.get(code)!.push(item);
    return { item, code, terms };
  });
  return {
    exact: (text: string) => [...(exact.get(normalize(text)) ?? [])],
    search(text: string) {
      const q = normalize(text);
      if (!q) return rows.map((r) => r.item);
      const prefix: T[] = [],
        other: T[] = [];
      for (const r of rows) {
        if (r.code === q) continue;
        if (r.code.startsWith(q)) prefix.push(r.item);
        else if (r.code.includes(q) || r.terms.some((s) => s.includes(q)))
          other.push(r.item);
      }
      return [...(exact.get(q) ?? []), ...prefix, ...other];
    },
  };
}

export interface Assignment {
  personId: string;
  seatId: string;
}
/** Opaque application revisions. Include all domains even when the selected seats remain valid. */
export function allocationRevision(parts: {
  geometry: string;
  people: string;
  locks: string;
  rules: string;
}): string {
  const tokens = [parts.geometry, parts.people, parts.locks, parts.rules];
  if (tokens.some((t) => typeof t !== "string" || !t.trim()))
    throw new VenueError("INVALID_ARGUMENT", "排座修订不能为空");
  return JSON.stringify(tokens);
}
export interface AllocationRequest {
  /** 同时绑定几何、人员和规则版本，由调用方生成。 */
  revision: string;
  people: readonly string[];
  seats: readonly string[];
  locked?: readonly Assignment[];
  rules?: SeatingRules;
  /** 相同已排人数时优先满足该名单，再比较总成本。 */
  priority?: readonly string[];
  /** 未列出的组合禁止分配，代价为非负整数。 */
  candidates: readonly (Assignment & { cost: number })[];
  /**
   * 稀疏表示：每块声明 `personIds × seatIds` 的统一代价，求解前展开为 `candidates`。
   * 请求体与传输量按块大小而非笛卡尔积增长。展开后总数不得超过 `MAX_EXPANDED_CANDIDATES`。
   */
  candidateBlocks?: readonly {
    personIds: readonly string[];
    seatIds: readonly string[];
    cost: number;
  }[];
}
export const MAX_EXPANDED_CANDIDATES = 5_000_000;
/** 把 `candidateBlocks` 展开为 `candidates`。无块时原样返回。 */
export function expandCandidates(input: AllocationRequest): AllocationRequest {
  if (!input.candidateBlocks?.length) return input;
  let total = input.candidates.length;
  for (const b of input.candidateBlocks) {
    if (
      !Array.isArray(b.personIds) ||
      !Array.isArray(b.seatIds) ||
      !Number.isSafeInteger(b.cost) ||
      b.cost < 0
    )
      throw new VenueError("INVALID_ARGUMENT", "候选块无效");
    total += b.personIds.length * b.seatIds.length;
    if (total > MAX_EXPANDED_CANDIDATES)
      throw new VenueError("INVALID_ARGUMENT", "候选块展开后过大", {
        limit: MAX_EXPANDED_CANDIDATES,
      });
  }
  const candidates = [...input.candidates];
  for (const { personIds, seatIds, cost } of input.candidateBlocks)
    for (const personId of personIds)
      for (const seatId of seatIds) candidates.push({ personId, seatId, cost });
  return { ...input, candidates, candidateBlocks: undefined };
}
export interface AllocationPreview {
  revision: string;
  assignments: Assignment[];
  cost: number;
  unassigned: {
    personId: string;
    reason: "no-candidate" | "capacity" | "constraint";
  }[];
}
export type Solver = (
  input: AllocationRequest,
  options?: { signal?: AbortSignal; timeoutMs?: number },
) => Promise<AllocationPreview>;

// Candidate lists dominate dense requests. Only scalar records can be
// copied by value. Preserve any nested plugin data with structuredClone.
function copyRequest(input: AllocationRequest): AllocationRequest {
  const { candidates, ...rest } = input;
  const rows = [];
  for (const item of candidates) {
    const row = { ...item };
    const { personId, seatId, cost } = row;
    if (
      typeof personId !== "string" ||
      typeof seatId !== "string" ||
      typeof cost !== "number" ||
      Object.keys(row).length !== 3
    )
      return structuredClone(input);
    rows.push({ personId, seatId, cost });
  }
  return { ...structuredClone(rest), candidates: rows };
}

// Keep the validation basis private even when a plugin mutates its work buffer.
async function checkedSolve(
  snapshot: AllocationRequest,
  options: Parameters<Solver>[1],
  solve: Solver,
) {
  const result = structuredClone(await solve(copyRequest(snapshot), options));
  validatePreview(snapshot, result);
  return result;
}

function unique(ids: readonly string[]) {
  const set = new Set(ids);
  if (set.size !== ids.length || ids.some((id) => !id.trim()))
    throw new VenueError("INVALID_ARGUMENT", "重复或空 ID");
  return set;
}
function prepare(input: AllocationRequest) {
  if (!input.revision.trim())
    throw new VenueError("INVALID_ARGUMENT", "缺少修订");
  const people = unique(input.people),
    seats = unique(input.seats);
  const costs = new Map<string, Map<string, number>>();
  for (const { personId: p, seatId: s, cost } of input.candidates) {
    if (
      !people.has(p) ||
      !seats.has(s) ||
      !Number.isSafeInteger(cost) ||
      cost < 0 ||
      cost > Number.MAX_SAFE_INTEGER / (people.size + 1)
    )
      throw new VenueError("INVALID_ARGUMENT", "候选无效");
    if (!costs.has(p)) costs.set(p, new Map());
    const row = costs.get(p)!;
    if (row.has(s)) throw new VenueError("INVALID_ARGUMENT", "候选重复");
    row.set(s, cost);
  }
  for (const { personId: p, seatId: s } of input.locked ?? []) {
    if (!people.delete(p) || !seats.delete(s) || !costs.get(p)?.has(s))
      throw new VenueError("CONFLICT", "锁定冲突", { personId: p, seatId: s });
  }
  return { people, seats, costs };
}

/** 提交前对当前修订重验。宿主另行检查权限和耦合约束。 */
export function validatePreview(
  input: AllocationRequest,
  result: AllocationPreview,
) {
  if (!result || typeof result !== "object")
    throw new VenueError("SOLVER_ERROR", "缺少排座结果");
  if (result.revision !== input.revision)
    throw new VenueError("REVISION_MISMATCH", "排座结果已过期");
  if (
    !Array.isArray(result.assignments) ||
    !Array.isArray(result.unassigned) ||
    result.assignments.some((a) => !a || typeof a !== "object") ||
    result.unassigned.some((a) => !a || typeof a !== "object")
  )
    throw new VenueError("SOLVER_ERROR", "排座结果格式无效");
  input = expandCandidates(input);
  const { costs } = prepare(input);
  validateRules(input);
  if (input.rules && conflictOf(input.rules, result.assignments))
    throw new VenueError("SOLVER_ERROR", "分配违反桌组约束");
  const used = new Set<string>(),
    assigned = new Map<string, string>();
  let total = 0;
  for (const { personId: p, seatId: s } of result.assignments) {
    const cost = costs.get(p)?.get(s);
    if (cost === undefined || assigned.has(p) || used.has(s))
      throw new VenueError("INVALID_ARGUMENT", "非法分配");
    assigned.set(p, s);
    used.add(s);
    total += cost;
  }
  if (
    total !== result.cost ||
    input.locked?.some((a) => assigned.get(a.personId) !== a.seatId)
  )
    throw new VenueError("INVALID_ARGUMENT", "代价或锁定不符");
  if (
    result.unassigned.some(
      ({ personId, reason }) =>
        !["constraint", "capacity", "no-candidate"].includes(reason) ||
        (reason === "no-candidate" && costs.has(personId)),
    )
  )
    throw new VenueError("SOLVER_ERROR", "未排原因无效");
  const missing = unique(result.unassigned.map((a) => a.personId));
  if (
    missing.size + assigned.size !== input.people.length ||
    input.people.some((p) => assigned.has(p) === missing.has(p))
  )
    throw new VenueError("INVALID_ARGUMENT", "人员集合不符");
}

/** 单位容量最小费用最大流。反向边允许重新调座，先最大化已排人数再最小化代价。 */
export const solveAllocation: Solver = async (
  input,
  { signal, timeoutMs = 5000 } = {},
) => {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0)
    throw new VenueError("INVALID_ARGUMENT", "超时时间无效");
  signal?.throwIfAborted();
  input = expandCandidates(input);
  const end = performance.now() + timeoutMs;
  // 在第一次让出执行权前冻结输入事实，不能把旧计算标成新修订。
  input = {
    revision: input.revision,
    rules: input.rules && structuredClone(input.rules),
    priority: input.priority && [...input.priority],
    people: [...input.people],
    seats: [...input.seats],
    locked: input.locked?.map(({ personId, seatId }) => ({ personId, seatId })),
    candidates: input.candidates.map(({ personId, seatId, cost }) => ({
      personId,
      seatId,
      cost,
    })),
  };
  function check() {
    signal?.throwIfAborted();
    if (performance.now() >= end)
      throw new DOMException("排座超时", "TimeoutError");
  }
  check();
  const { people, seats, costs } = prepare(input);
  validateRules(input);
  if (input.rules?.pairs.length || input.rules?.limits?.length) {
    const split =
      certifiedBlocks(input, costs, check) ??
      (await matchAdjacentPairs(input, costs, check)) ??
      (await matchRuns(input, costs, check)) ??
      (input.rules.pairs.length
        ? await solveComponents(
            input,
            solveAllocation,
            check,
            () => end - performance.now(),
            signal,
          )
        : undefined);
    const result =
      split ??
      (await solveTables(
        input,
        solveAllocation,
        check,
        () => end - performance.now(),
        signal,
      ));
    validatePreview(input, result);
    check();
    return result;
  }
  function finish(assignments: Assignment[]) {
    const result: AllocationPreview = {
      revision: input.revision,
      assignments,
      cost: assignments.reduce(
        (total, a) => total + costs.get(a.personId)!.get(a.seatId)!,
        0,
      ),
      unassigned: [...people].map((personId) => ({
        personId,
        reason: costs.has(personId) ? "capacity" : "no-candidate",
      })),
    };

    validatePreview(input, result);
    check();
    return result;
  }
  // 若所有可排人员各自的最低代价席位不冲突，已达到最大人数和代价下界。
  // 只要出现竞争就回到完整残量图，不能贪心固定局部最优。
  const independent = new Map<string, string>();
  const taken = new Set<string>();
  let conflict = false;
  for (const person of people) {
    let best: string | undefined,
      minimum = Infinity;
    for (const [seat, cost] of costs.get(person) ?? []) {
      if (seats.has(seat) && cost < minimum) {
        best = seat;
        minimum = cost;
      }
    }
    if (!best) continue;
    if (taken.has(best)) {
      conflict = true;
      break;
    }
    taken.add(best);
    independent.set(person, best);
  }
  check();
  if (!conflict) {
    const assigned = [...(input.locked ?? [])];
    for (const [personId, seatId] of independent) {
      people.delete(personId);
      assigned.push({ personId, seatId });
    }
    return finish(assigned);
  }
  // Independent contention groups have additive cardinality, priority and cost.
  if (input.people.length >= 256) {
    const split = await solveComponents(
      input,
      solveAllocation,
      check,
      () => end - performance.now(),
      signal,
    );
    if (split) {
      validatePreview(input, split);
      check();
      return split;
    }
  }
  const priority = new Set(input.priority);
  // 在不改变最大流量的条件下，一个非优先人员的惩罚大于所有候选成本的和上界。
  const penalty = priority.size
    ? input.candidates.reduce((n, c) => Math.max(n, c.cost), 0) * people.size +
      1
    : 0;
  if (
    !Number.isSafeInteger(penalty) ||
    penalty > Number.MAX_SAFE_INTEGER / (people.size + 1)
  )
    throw new VenueError("INVALID_ARGUMENT", "优先代价溢出");
  const source = 0,
    sink = people.size + seats.size + 1;
  type Edge = { to: number; reverse: number; cost: number; open: boolean };
  const graph: Edge[][] = Array.from({ length: sink + 1 }, () => []);
  function connect(a: number, b: number, cost: number) {
    const edge = { to: b, reverse: graph[b].length, cost, open: true };
    graph[b].push({
      to: a,
      reverse: graph[a].length,
      cost: -cost,
      open: false,
    });
    graph[a].push(edge);
    return edge;
  }
  const slots = new Map<string, number>();
  let i = 0;
  for (const s of seats) {
    const n = ++i;
    slots.set(s, n);
    connect(n, sink, 0);
  }
  const links: { personId: string; seatId: string; edge: Edge }[] = [];
  for (const personId of people) {
    const n = ++i;
    connect(source, n, priority.has(personId) ? 0 : penalty);
    for (const [seatId, cost] of costs.get(personId) ?? []) {
      const to = slots.get(seatId);
      if (to !== undefined)
        links.push({ personId, seatId, edge: connect(n, to, cost) });
    }
  }
  const pause = createYielder();
  for (;;) {
    check();
    const dist = new Float64Array(graph.length).fill(Infinity),
      prev = new Int32Array(graph.length),
      queued = new Uint8Array(graph.length);
    const queue = [source];
    dist[source] = 0;
    for (let j = 0; j < queue.length; j++) {
      if (j % 128 === 0 && (await pause())) check();
      const u = queue[j];
      queued[u] = 0;
      for (const edge of graph[u]) {
        const v = edge.to,
          d = dist[u] + edge.cost;
        if (!edge.open || d >= dist[v]) continue;
        dist[v] = d;
        prev[v] = edge.reverse;
        if (!queued[v]) {
          queue.push(v);
          queued[v] = 1;
        }
      }
    }
    if (!Number.isFinite(dist[sink])) break;
    for (let v = sink; v !== source;) {
      const back = graph[v][prev[v]];
      back.open = true;
      graph[back.to][back.reverse].open = false;
      v = back.to;
    }
  }
  check();
  const assignments = [...(input.locked ?? []).map((a) => ({ ...a }))];
  for (const { edge, personId, seatId } of links)
    if (!edge.open) {
      assignments.push({ personId, seatId });
      people.delete(personId);
    }
  return finish(assignments);
};

/** 传输层由宿主注入，可使用自有鉴权、网关和请求头。 */
export function createRemoteSolver(
  transport: (
    input: AllocationRequest,
    signal: AbortSignal,
  ) => Promise<AllocationPreview>,
): Solver {
  return async (input, { signal, timeoutMs = 5000 } = {}) => {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0 || timeoutMs > 2147483647)
      throw new VenueError("INVALID_ARGUMENT", "超时时间无效");
    signal?.throwIfAborted();
    const snapshot = copyRequest(input);
    prepare(expandCandidates(snapshot));
    validateRules(snapshot);
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    const timeout = () =>
      controller.abort(new DOMException("排座超时", "TimeoutError"));
    const timer = setTimeout(timeout, timeoutMs);
    signal?.addEventListener("abort", abort, { once: true });
    try {
      if (!timeoutMs) timeout();
      controller.signal.throwIfAborted();
      const interrupted = new Promise<never>((_, reject) =>
        controller.signal.addEventListener(
          "abort",
          () => reject(controller.signal.reason),
          { once: true },
        ),
      );
      const result = await Promise.race([
        transport(copyRequest(snapshot), controller.signal),
        interrupted,
      ]);
      controller.signal.throwIfAborted();
      const preview = structuredClone(result);
      validatePreview(snapshot, preview);
      return preview;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  };
}

export type AllocationWitness = {
  reason:
    | "capacity"
    | "subset-capacity"
    | "no-candidate"
    | "reserved"
    | "no-adjacent-edge"
    | "quota"
    | "combined";
  people: string[];
  table?: string;
  seatCount?: number;
};

/** Cheap sufficient obstructions to full coverage, even if an exact search
 * exceeds its budget. An empty list does not imply feasibility. */
export function diagnoseAllocation(
  input: AllocationRequest,
): AllocationWitness[] {
  const witnesses: AllocationWitness[] = [];
  input = expandCandidates(input);
  const { costs, seats } = prepare(input);
  validateRules(input);
  const available = new Map<string, Set<string>>();
  const locked = new Map(input.locked?.map((a) => [a.personId, a.seatId]));
  const union = new Set<string>();
  for (const p of input.people) {
    const fixed = locked.get(p);
    const candidates = new Set(
      fixed
        ? [fixed]
        : [...(costs.get(p)?.keys() ?? [])].filter((s) => seats.has(s)),
    );
    available.set(p, candidates);
    for (const s of candidates) union.add(s);
    if (!candidates.size)
      witnesses.push({
        reason: costs.has(p) ? "reserved" : "no-candidate",
        people: [p],
      });
  }
  if (union.size < input.people.length)
    witnesses.push({
      reason: "capacity",
      people: [...input.people],
      seatCount: union.size,
    });
  else {
    // Build a greedy matching and follow alternating paths from its misses.
    // Only report a Hall obstruction when the reachable people actually
    // outnumber the entire union of their usable seats.
    const owner = new Map<string, string>();
    const queue: string[] = [];
    for (const [p, candidates] of available) {
      const free = [...candidates].find((s) => !owner.has(s));
      if (free !== undefined) owner.set(free, p);
      else if (candidates.size) queue.push(p);
    }
    const reached = new Set(queue),
      slots = new Set<string>();
    for (const p of queue)
      for (const s of available.get(p)!) {
        slots.add(s);
        const other = owner.get(s);
        if (other && !reached.has(other)) {
          reached.add(other);
          queue.push(other);
        }
      }
    if (slots.size < queue.length)
      witnesses.push({
        reason: "subset-capacity",
        people: queue,
        seatCount: slots.size,
      });
  }
  const rules = input.rules;
  if (rules) {
    const neighbors = new Map<string, string[]>();
    for (const [a, b] of rules.neighbors ?? []) {
      if (!neighbors.has(a)) neighbors.set(a, []);
      if (!neighbors.has(b)) neighbors.set(b, []);
      neighbors.get(a)!.push(b);
      neighbors.get(b)!.push(a);
    }
    for (const { left, right, kind } of rules.pairs) {
      if (kind !== "adjacent") continue;
      const a = available.get(left)!,
        b = available.get(right)!;
      if (
        a.size &&
        b.size &&
        ![...a].some((s) => neighbors.get(s)?.some((t) => b.has(t)))
      )
        witnesses.push({ reason: "no-adjacent-edge", people: [left, right] });
    }
    for (const { table, max, people } of rules.limits ?? []) {
      const forced = people.filter(
        (p) =>
          available.get(p)!.size &&
          [...available.get(p)!].every((s) => rules.tableBySeat[s] === table),
      );
      if (forced.length > max)
        witnesses.push({ reason: "quota", table, people: forced });
    }
  }
  return witnesses;
}
/** A partial optimum proves full coverage infeasible. Witnesses are
 * sufficient local obstructions, not necessarily a minimal conflict set.
 * Invalid inputs, lock contradictions, aborts and timeouts remain errors. */
export async function solveWithDiagnostics(
  request: AllocationRequest,
  options?: Parameters<Solver>[1],
  solver: Solver = solveAllocation,
) {
  const input = copyRequest(request);
  const preview =
    solver === solveAllocation
      ? await solver(input, options)
      : await checkedSolve(input, options, solver);
  if (!preview.unassigned.length)
    return { complete: true, preview, witnesses: [] as AllocationWitness[] };
  const witnesses = diagnoseAllocation(input);
  if (!witnesses.length)
    witnesses.push({
      reason: "combined",
      people: preview.unassigned.map((a) => a.personId),
    });
  return { complete: false, preview, witnesses };
}
