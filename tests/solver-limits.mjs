import assert from "node:assert/strict";
import { solveAllocation, validatePreview } from "@itagan/venue-engine/seating";

// 每桌锁定一人，其余九人均首选另一桌已满的受限名额。
const people = Array.from({ length: 10000 }, (_, i) => "p" + i);
const seats = people.map((_, i) => "s" + i);
const table = (i) => "t" + Math.floor(i / 10);
const tableBySeat = Object.fromEntries(seats.map((id, i) => [id, table(i)]));
const locked = [],
  limits = [],
  candidates = [];
for (let i = 0; i < people.length; i++) {
  const personId = people[i],
    seatId = seats[i];
  if (i % 10 === 0) {
    locked.push({ personId, seatId });
    const previous = (i + people.length - 10) % people.length;
    limits.push({
      table: table(i),
      max: 1,
      people: [personId, ...people.slice(previous + 1, previous + 10)],
    });
  } else
    candidates.push({
      personId,
      seatId: seats[(i + 10) % seats.length],
      cost: 0,
    });
  candidates.push({ personId, seatId, cost: 1 });
}
const input = {
  people,
  seats,
  locked,
  candidates,
  rules: { pairs: [], limits, tableBySeat },
  revision: "bench",
};
const start = performance.now();
const solution = await solveAllocation(input);
const ms = performance.now() - start;
validatePreview(input, solution);
assert.equal(solution.assignments.length, 10000);
assert.equal(solution.cost, 10000);
console.log(
  JSON.stringify({
    people: people.length,
    edges: candidates.length,
    locked: locked.length,
    limits: limits.length,
    ms,
  }),
);

// 200 组彼此独立的邻座约束，最低代价组合相互不相邻。
const groups = Array.from({ length: 200 }, (_, i) => String(i));
const coupled = {
  revision: "neighbors",
  people: groups.flatMap((g) => [g + "a", g + "b"]),
  seats: groups.flatMap((g) => [g + "x", g + "y", g + "z"]),
  candidates: groups.flatMap((g) => [
    { personId: g + "a", seatId: g + "x", cost: 0 },
    { personId: g + "a", seatId: g + "y", cost: 5 },
    { personId: g + "b", seatId: g + "z", cost: 0 },
    { personId: g + "b", seatId: g + "y", cost: 1 },
  ]),
  rules: {
    tableBySeat: Object.fromEntries(
      groups.flatMap((g) => ["x", "y", "z"].map((s) => [g + s, g])),
    ),
    pairs: groups.map((g) => ({
      left: g + "a",
      right: g + "b",
      kind: "adjacent",
    })),
    neighbors: groups.flatMap((g) => [
      [g + "x", g + "y"],
      [g + "y", g + "z"],
    ]),
  },
};
const began = performance.now();
const planned = await solveAllocation(coupled);
validatePreview(coupled, planned);
assert.equal(planned.cost, groups.length);
assert.equal(planned.assignments.length, 400);
console.log(
  JSON.stringify({
    groups: groups.length,
    people: 400,
    cost: planned.cost,
    ms: performance.now() - began,
  }),
);

// A single connected candidate graph. Every guest can take the same 32 reserve seats.
{
  const ids = Array.from({ length: 2000 }, (_, i) => String(i));
  const reserve = Array.from({ length: 32 }, (_, i) => "reserve" + i);
  const people = ids.flatMap((g) => [g + "a", g + "b"]);
  const seats = ids.flatMap((g) => [g + "x", g + "y", g + "z"]).concat(reserve);
  const input = {
    revision: "shared",
    people,
    seats,
    priority: ["0a"],
    locked: [{ personId: "0a", seatId: "0x" }],
    candidates: [
      ...ids.flatMap((g) => [
        { personId: g + "a", seatId: g + "x", cost: 0 },
        { personId: g + "a", seatId: g + "y", cost: 5 },
        { personId: g + "b", seatId: g + "z", cost: 0 },
        { personId: g + "b", seatId: g + "y", cost: 1 },
      ]),
      ...people.flatMap((personId) =>
        reserve.map((seatId) => ({ personId, seatId, cost: 10 })),
      ),
    ],
    rules: {
      tableBySeat: Object.fromEntries(
        seats.map((s) => [
          s,
          s.startsWith("reserve") ? "shared" : s.slice(0, -1),
        ]),
      ),
      limits: [{ table: "shared", people, max: 4 }],
      pairs: ids.flatMap((g, i) => [
        { left: g + "a", right: g + "b", kind: "adjacent" },
        { left: g + "a", right: g + "b", kind: "together" },
        {
          left: g + "b",
          right: ids[(i + 1) % ids.length] + "a",
          kind: "apart",
        },
      ]),
      neighbors: [
        ...ids.flatMap((g) => [
          [g + "x", g + "y"],
          [g + "y", g + "z"],
        ]),
        ...reserve.slice(1).map((s, i) => [reserve[i], s]),
      ],
    },
  };
  const start = performance.now();
  const out = await solveAllocation(input);
  const ms = performance.now() - start;
  validatePreview(input, out);
  assert.equal(out.cost, 2000);
  assert.equal(out.assignments.length, 4000);
  console.log(
    JSON.stringify({
      people: people.length,
      edges: input.candidates.length,
      pairs: input.rules.pairs.length,
      cost: out.cost,
      ms,
    }),
  );
}

// 2,000 pairs compete for the same 32 free pods. Exactly 1,968 must pay one.
{
  const ids = Array.from({ length: 2000 }, (_, i) => String(i));
  const hot = Array.from({ length: 32 }, (_, i) => "hot" + i);
  const pods = [...hot, ...ids];
  const input = {
    revision: "contention",
    people: ids.flatMap((i) => [i + "a", i + "b"]),
    seats: pods.flatMap((i) => [i + "x", i + "y"]),
    candidates: ids.flatMap((i) =>
      [...hot, i].flatMap((j) => [
        { personId: i + "a", seatId: j + "x", cost: i === j ? 1 : 0 },
        { personId: i + "b", seatId: j + "y", cost: 0 },
      ]),
    ),
    rules: {
      pairs: ids.flatMap((i) => [
        { left: i + "a", right: i + "b", kind: "adjacent" },
        { left: i + "a", right: i + "b", kind: "together" },
      ]),
      neighbors: pods.map((i) => [i + "x", i + "y"]),
      tableBySeat: Object.fromEntries(
        pods.flatMap((i) => [
          [i + "x", i],
          [i + "y", i],
        ]),
      ),
    },
  };
  const start = performance.now();
  const out = await solveAllocation(input);
  const ms = performance.now() - start;
  validatePreview(input, out);
  assert.equal(out.assignments.length, 4000);
  assert.equal(out.cost, 1968);
  console.log(
    JSON.stringify({
      mode: "contention",
      people: 4000,
      edges: input.candidates.length,
      cost: out.cost,
      ms,
    }),
  );
}
import { adjacentRun } from "@itagan/venue-engine/seating";
{
  const groups = Array.from({ length: 1000 }, (_, i) => [
    "a" + i,
    "b" + i,
    "c" + i,
  ]);
  const hot = Array.from({ length: 24 }, (_, i) => "h" + i);
  const seats = [...hot, ...groups.flat()];
  const input = {
    revision: "runs",
    people: groups.flat(),
    seats,
    candidates: groups.flatMap((g) =>
      g.flatMap((personId, i) => [
        ...hot.map((seatId) => ({ personId, seatId, cost: 0 })),
        { personId, seatId: personId, cost: i === 0 ? 1 : 0 },
      ]),
    ),
    rules: {
      pairs: groups.flatMap(adjacentRun),
      neighbors: seats.slice(1).map((s, i) => [seats[i], s]),
      tableBySeat: Object.fromEntries(seats.map((s) => [s, "row"])),
    },
  };
  const t = performance.now();
  const result = await solveAllocation(input);
  validatePreview(input, result);
  assert.equal(result.assignments.length, 3000);
  assert.equal(result.cost, 992);
  console.log(
    JSON.stringify({
      mode: "overlapping",
      people: 3000,
      edges: input.candidates.length,
      cost: result.cost,
      ms: performance.now() - t,
    }),
  );
}
