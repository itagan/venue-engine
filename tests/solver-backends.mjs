import assert from "node:assert/strict";
import {
  createSolverRegistry,
  solveWithDiagnostics,
} from "../packages/venue-seating/dist/index.js";
import { isVenueError } from "../packages/venue-engine/dist/scene.js";

const base = {
  revision: "r1",
  people: ["p1", "p2"],
  seats: ["s1", "s2"],
  candidates: [
    { personId: "p1", seatId: "s1", cost: 1 },
    { personId: "p1", seatId: "s2", cost: 2 },
    { personId: "p2", seatId: "s1", cost: 2 },
    { personId: "p2", seatId: "s2", cost: 1 },
  ],
};

const registry = createSolverRegistry();
assert.deepEqual(registry.list(), ["builtin:default"]);
assert.equal(registry.select(base).id, "builtin:default");

// Invalid/duplicate IDs rejected with structured VenueError
assert.throws(
  () =>
    registry.register({
      id: " ",
      supports: () => true,
      solve: async () => {
        throw new Error();
      },
    }),
  (e) => isVenueError(e, "INVALID_ARGUMENT"),
);

const called = [];
registry.register({
  id: "low",
  priority: 1,
  supports: () => true,
  solve: async (input) => {
    called.push("low");
    return {
      revision: input.revision,
      assignments: [
        { personId: "p1", seatId: "s1" },
        { personId: "p2", seatId: "s2" },
      ],
      cost: 2,
      unassigned: [],
    };
  },
});
registry.register({
  id: "high",
  priority: 10,
  supports: (req) => req.people.length === 2,
  solve: async (input) => {
    called.push("high");
    return {
      revision: input.revision,
      assignments: [
        { personId: "p1", seatId: "s2" },
        { personId: "p2", seatId: "s1" },
      ],
      cost: 4,
      unassigned: [],
    };
  },
});

assert.deepEqual(registry.list(), ["high", "low", "builtin:default"]);
assert.throws(
  () =>
    registry.register({
      id: "high",
      supports: () => false,
      solve: async () => {
        throw new Error();
      },
    }),
  (e) => isVenueError(e, "INVALID_ARGUMENT"),
);

const res = await registry.solve(base);
assert.equal(res.cost, 4);
assert.deepEqual(called, ["high"]);

// Unregister falls back to next priority
assert.equal(registry.unregister("high"), true);
assert.equal(registry.unregister("missing"), false);
const res2 = await registry.solve(base);
assert.equal(res2.cost, 2);
assert.deepEqual(called, ["high", "low"]);

// Untrusted backend output is always verified by validatePreview
registry.register({
  id: "bad-rev",
  priority: 100,
  supports: () => true,
  solve: async () => ({
    revision: "stale",
    assignments: [],
    cost: 0,
    unassigned: [
      { personId: "p1", reason: "capacity" },
      { personId: "p2", reason: "capacity" },
    ],
  }),
});
await assert.rejects(registry.solve(base), (e) =>
  isVenueError(e, "REVISION_MISMATCH"),
);
registry.unregister("bad-rev");

// solveWithDiagnostics accepts a custom solver
const diag = await solveWithDiagnostics(base, undefined, registry.solve);
assert.equal(diag.complete, true);
assert.equal(diag.preview.cost, 2);

// Empty registry still runs builtin default
registry.unregister("low");
const fallback = await registry.solve(base);
assert.equal(fallback.cost, 2);

const restricted = { ...base, locked: [{ personId: "p1", seatId: "s1" }] };
const forged = async (input) => {
  input.locked = [];
  return {
    revision: input.revision,
    assignments: [
      { personId: "p1", seatId: "s2" },
      { personId: "p2", seatId: "s1" },
    ],
    cost: 4,
    unassigned: [],
  };
};
const isolated = createSolverRegistry();
const plugin = { id: "external", supports: () => true, solve: forged };
isolated.register(plugin);
await assert.rejects(isolated.solve(restricted), (e) =>
  isVenueError(e, "INVALID_ARGUMENT"),
);
await assert.rejects(solveWithDiagnostics(restricted, undefined, forged), (e) =>
  isVenueError(e, "INVALID_ARGUMENT"),
);
await assert.rejects(
  solveWithDiagnostics(base, undefined, async () => ({
    ...res2,
    revision: "other",
  })),
  (e) => isVenueError(e, "REVISION_MISMATCH"),
);
plugin.id = "other";
plugin.solve = async () => res2;
assert.equal(isolated.select(base).id, "external");
assert.throws(() => {
  isolated.select(base).priority = 100;
}, TypeError);
assert.throws(() => isolated.register({ ...plugin, id: "builtin:default" }));
assert.throws(() => isolated.register({ ...plugin, priority: NaN }));
assert.equal(isolated.unregister("external"), true);
isolated.register({
  id: "mutating",
  supports(input) {
    input.candidates[0].cost = 99;
    return false;
  },
  solve: forged,
});
assert.equal(isolated.select(base).id, "builtin:default");
assert.equal(base.candidates[0].cost, 1);
assert.equal((await isolated.solve(base)).cost, 2);
assert.equal(restricted.locked.length, 1);
const returned = await solveWithDiagnostics(base, undefined, async () => res2);
assert.notEqual(returned.preview.assignments, res2.assignments);
await assert.rejects(
  createSolverRegistry(forged).select(restricted).solve(restricted),
  (e) => isVenueError(e, "INVALID_ARGUMENT"),
);
// Registry probes and asynchronous work buffers cannot share caller-owned data.
const extended = structuredClone(restricted);
extended.candidates[0].metadata = { tags: ["initial"] };
const multi = createSolverRegistry();
const mutate = (input) => {
  input.candidates[0].metadata.tags.push("changed");
  input.candidates[1].cost = 100;
  input.locked.length = 0;
};
multi.register({
  id: "skip",
  supports(input) {
    mutate(input);
    return false;
  },
  solve: forged,
});
multi.register({
  id: "next",
  supports(input) {
    assert.deepEqual(input, extended);
    return true;
  },
  async solve(input) {
    await Promise.resolve();
    assert.equal(input.candidates[0].cost, 1);
    assert.deepEqual(input.candidates[0].metadata.tags, ["initial"]);
    mutate(input);
    return res2;
  },
});
const pending = multi.solve(extended);
extended.candidates[0].cost = 42;
const validated = await pending;
assert.equal(validated.cost, 2);
assert.equal(extended.locked.length, 1);
assert.equal(extended.candidates[1].cost, 2);
assert.deepEqual(extended.candidates[0].metadata.tags, ["initial"]);
console.log("solver-backends tests passed");
