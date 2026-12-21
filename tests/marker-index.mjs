import assert from "node:assert/strict";
import { createMarkerStore, diffMarkers } from "@itagan/venue-engine/scene";

const doc = {
  floors: [
    { id: "a", elevation: 0 },
    { id: "b", elevation: 4 },
  ],
  entities: [],
  seats: [],
  presentation: { metersPerUnit: 1 },
};
const store = createMarkerStore(doc, () => undefined);
const rows = new Map();
const marker = (id, x, z, floorId = "a", priority = 1) => ({
  id,
  label: id,
  priority,
  anchor: { kind: "point", x, z, floorId },
});
for (let i = 0; i < 10000; i++) {
  const id = "m" + i;
  rows.set(
    id,
    marker(
      id,
      (i % 100) - 50,
      Math.floor(i / 100) - 50,
      i % 7 ? "a" : "b",
      i % 11,
    ),
  );
}
store.update(rows, true);
const frame = {
  floorId: "a",
  originX: 100,
  originY: 100,
  scale: 10,
  width: 200,
  height: 200,
};
const opts = { avoidOverlap: false, limit: 20000 };
const ids = (view = frame) =>
  store.project(view, opts, () => 12).map((p) => p.id);
function check(view = frame) {
  const list = [...rows.values()]
    .filter(({ anchor: a }) => {
      const x = view.originX + a.x * view.scale,
        y = view.originY + a.z * view.scale;
      return (
        a.floorId === view.floorId &&
        x >= 0 &&
        x <= view.width &&
        y >= 0 &&
        y <= view.height
      );
    })
    .sort((a, b) => b.priority - a.priority);
  assert.deepEqual(
    ids(view),
    list.map((m) => m.id),
  );
}
check();
check({ ...frame, scale: 0.000001 });
check({ ...frame, originX: 1e30 });
check({ ...frame, floorId: "b", originY: 0 });
const next = new Map(rows);
next.delete("m5051");
next.set("m5052", marker("m5052", -8, 8, "b", 33));
next.set("m5053", marker("m5053", 10, 10, "a", 66));
next.set("m5056", { ...rows.get("m5056"), label: "new", interactive: true });
next.set("m5055", { ...rows.get("m5055"), priority: 99 });
next.set("added", marker("added", 0, 0, "a", 99));
const changes = diffMarkers(rows, next);
assert.equal(changes.length, 6);
assert.ok(store.update(changes, false, frame));
assert.deepEqual(diffMarkers(next, structuredClone(next)), []);
rows.clear();
for (const entry of next) rows.set(...entry);
check();
check({ ...frame, floorId: "b" });
const unchanged = ids();
assert.throws(() =>
  store.update([
    ["added", null],
    ["bad", marker("bad", 0, 0, "missing")],
  ]),
);
assert.deepEqual(ids(), unchanged);
assert.equal(
  store.update([["away", marker("away", 1000, 2000)]], false, frame),
  false,
);
assert.equal(
  store.update([["away", marker("away", 0, 0)]], false, frame),
  true,
);
assert.equal(store.update([["away", null]], false, frame), true);
const pins = store.project(frame, opts, () => 12);
assert.equal(pins.find((p) => p.id === "m5056").label, "new");
assert.deepEqual(
  pins.slice(0, 2).map((p) => p.id),
  ["m5055", "added"],
);
// An oblique camera can prune entire cells before projecting individual anchors.
let projected = 0;
store.project(
  frame,
  opts,
  () => 12,
  (m) => {
    projected++;
    return { x: m.x, y: m.z, scale: 1 };
  },
  (x, z) => x === 0 && z === 0,
);
assert.ok(projected > 0 && projected <= 65);
store.clear();
assert.deepEqual(ids(), []);
console.log(
  "10k marker grid, stable priority, cell migration, diff and atomic failure passed",
);
