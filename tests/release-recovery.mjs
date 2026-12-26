import assert from "node:assert/strict";
import {
  readPlan,
  createSeatStateStore,
  toVenueDocument,
} from "@itagan/venue-engine";
import { createPlanProjection } from "@itagan/venue-engine/core";
import { createVisualFeed } from "@itagan/venue-engine/scene";
import { block } from "@itagan/venue-engine/layout";

const legacy = block("rows", "A", 0, 0, "a", { id: "zone", rows: 1, cols: 4 });
delete legacy.seatNamespace;
delete legacy.seatIds;
legacy.overrides["0-2"] = { removed: true };
const original = JSON.stringify({
  version: 1,
  metersPerUnit: 0.05,
  id: "venue",
  name: "Legacy",
  bands: [{ id: "a", name: "A", color: "#123456" }],
  areas: [{ id: "f", name: "Floor", elevation: 0, blocks: [legacy] }],
  integration: { version: 7 },
});
const { plan, document } = readPlan(original);
assert.deepEqual(
  document.seats.map((s) => s.id),
  ["zone/0-0", "zone/0-1", "zone/0-3"],
);
const projection = createPlanProjection(plan);
const before = projection.document;
const b = plan.areas[0].blocks[0];
b.x += 10;
const after = projection.replace(before, [b]);
assert.deepEqual(after, toVenueDocument(plan));
b.seatIds = { "0-2": "zone/0-0" };
assert.throws(() => projection.replace(after, [b]));
assert.equal(projection.document, after);
assert.throws(() => readPlan(plan));
const restored = readPlan(original);
assert.deepEqual(restored.plan, JSON.parse(original));
assert.deepEqual(restored.document, document);
const store = createSeatStateStore();
const feed = createVisualFeed("show", {
  setSeatStates: (s) => store.set(s),
  patchSeatStates: (c) => store.patch(c),
});
const first = {
  scope: "show",
  revision: 1,
  changes: [["zone/0-0", { flags: 1 }]],
};
assert.equal(feed.push(first, true), "applied");
assert.equal(feed.push({ ...first, revision: 3 }), "resync");
assert.equal(feed.push({ ...first, revision: 2 }), "resync");
const full = {
  scope: "show",
  revision: 4,
  changes: [["zone/0-1", { flags: 2 }]],
};
assert.equal(feed.push(full, true), "applied");
assert.equal(store.get("zone/0-0"), undefined);
assert.equal(store.get("zone/0-1").flags, 2);
assert.equal(feed.push(first), "stale");
console.log("legacy recovery and feed resync passed");
