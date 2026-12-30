// Run from the repository root with node --expose-gc --experimental-strip-types.
// Save the pre-change viewer-labels.ts and history.ts alongside the engine dist/ directory.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { projectViewerLabels } from "../packages/venue-renderer/src/viewer-labels.ts";
import { findRoute } from "../packages/venue-engine/dist/routing.js";
import * as history from "../packages/venue-core/src/history.ts";
assert.ok(process.argv[2], "Pass the baseline directory");
const load = (file) => import(pathToFileURL(resolve(process.argv[2], file)));
const oldLabels = await load("viewer-labels.ts");
const oldRoutes = await load("dist/routing.js");
const oldHistory = await load("history.ts");
function compare(before, after) {
  assert.deepEqual(before(), after());
  const samples = [[], []];
  for (let i = 0; i < 12; i++) {
    for (const j of i % 2 ? [1, 0] : [0, 1]) {
      const start = performance.now();
      const result = [before, after][j]();
      const dt = performance.now() - start;
      assert.ok(result);
      if (i >= 3) samples[j].push(dt);
    }
  }
  return samples.map((group) => +group.sort((a, b) => a - b)[4].toFixed(2));
}
const seats = new Map(
  Array.from({ length: 50000 }, (_, i) => [
    String(i),
    { floorId: "a", position: { x: i % 400, z: i % 300 } },
  ]),
);
const ctx = {
  floor: "a",
  limit: 120,
  metersPerUnit: 1,
  screenWidth: 400,
  screenHeight: 300,
  kinds: ["seat"],
  visibleSeatOverlays: Array.from(seats.keys(), (id) => [id, { label: id }]),
  placeOwner: seats,
  getSeat: (id) => seats.get(id),
  toGlobal: (p) => p,
  priority: (l) => (Number(l.id) * 7919) % 50000,
};
const doc = {
  floors: ["a", "b", "c"].map((id) => ({ id })),
  seats: [],
  entities: [],
  features: [],
};
const from = { floorId: "a", x: 0, z: 0 },
  to = { floorId: "c", x: 30, z: 10 };
const ports = Array.from({ length: 24 }, (_, i) => ({
  id: "lift" + i,
  fromFloorId: i % 2 ? "b" : "a",
  toFloorId: i % 2 ? "c" : "b",
  from: { x: i, z: i % 6 },
  to: { x: i + 1, z: i % 5 },
  cost: 1 + (i % 3),
}));
const route = (fn, connectors) => fn(doc, from, to, { connectors });
let seed = 46;
const rand = (n) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
for (let i = 0; i < 200; i++) {
  const list = ports.slice(0, 2 + rand(8)).map((c) => ({
    ...c,
    from: { x: rand(21), z: rand(21) },
    to: { x: rand(21), z: rand(21) },
    cost: rand(7),
    bidirectional: rand(3) > 0,
  }));
  doc.features =
    i % 2
      ? [
          {
            id: "wall",
            floorId: "b",
            role: "obstacle",
            position: { x: 10, y: 0, z: 10 },
            width: 2,
            depth: 10,
            height: 1,
            rotation: 0,
          },
        ]
      : [];
  assert.deepEqual(route(findRoute, list), route(oldRoutes.findRoute, list));
}
doc.features = [];
// Compare encoded stack contents as well as all restored snapshots.
const stacks = [[], []];
const alphabet = ["座", "🎫", "a", "\n", '"', "\\"];
for (let i = 0; i < 2000; i++) {
  if (stacks[0].length && rand(5) === 0) {
    assert.equal(oldHistory.restore(stacks[0]), history.restore(stacks[1]));
  } else {
    const value = JSON.stringify({
      left: "汉".repeat(4090 + rand(15)),
      edit: alphabet[rand(alphabet.length)].repeat(rand(100)),
      right: "a".repeat(8180 + rand(24)),
    });
    oldHistory.remember(stacks[0], value);
    history.remember(stacks[1], value);
  }
  assert.deepEqual(stacks[0], stacks[1]);
}
while (stacks[0].length)
  assert.equal(oldHistory.restore(stacks[0]), history.restore(stacks[1]));
const result = {
  historyCases: 2000,
  routeCases: 200,
  labelsMs: compare(
    () => oldLabels.projectViewerLabels(ctx),
    () => projectViewerLabels(ctx),
  ),
  routingMs: compare(
    () => route(oldRoutes.findRoute, ports),
    () => route(findRoute, ports),
  ),
};
const head = "座".repeat(500000),
  tail = "a".repeat(500000);
const snapshots = Array.from({ length: 20 }, (_, id) =>
  JSON.stringify({ head, id, tail }),
);
function roundTrip(api) {
  const past = [],
    future = [];
  for (const state of snapshots) api.remember(past, state);
  const units = past.reduce((sum, item) => sum + item.length, 0);
  while (past.length) api.remember(future, api.restore(past));
  return { units, steps: future.length, first: future.at(-1) === snapshots[0] };
}
result.historyMs = compare(
  () => roundTrip(oldHistory),
  () => roundTrip(history),
);
result.history = roundTrip(history);
assert.ok(globalThis.gc, "Run with --expose-gc");
function sampleHeap(api) {
  const head = "x".repeat(80);
  const stack = [head + "a".repeat(9 * 1024 * 1024)];
  const next = head + "b".repeat(8 * 1024 * 1024);
  assert.equal(stack[0].charCodeAt(100), 97);
  assert.equal(next.charCodeAt(100), 98);
  globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  api.remember(stack, next);
  const growth = process.memoryUsage().heapUsed - before;
  assert.deepEqual(stack, [next]);
  return growth;
}
const heaps = [[], []];
for (let i = 0; i < 5; i++) {
  for (const j of i % 2 ? [1, 0] : [0, 1])
    heaps[j].push(sampleHeap([oldHistory, history][j]));
}
result.historyImmediateHeapGrowthBytes = heaps.map(
  (g) => g.sort((a, b) => a - b)[2],
);
process.stdout.write(JSON.stringify(result, null, 2) + "\n");
