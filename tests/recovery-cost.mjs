// Built SDK only. VENUE_DIST selects a comparison build without changing dependencies.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const dist = process.env.VENUE_DIST ?? "packages/venue-engine/dist";
const load = (entry) => import(pathToFileURL(resolve(dist, entry + ".js")));
const { createEditor, createEditorProjection, block } = await load("core");
const { createSeatStateStore } = await load("scene");
const store = createSeatStateStore();
const times = [];
for (let i = 0; i < 11; i++) {
  const start = performance.now();
  for (let j = 0; j < 100000; j++) store.patch([["s", { flags: j % 2 }]]);
  times.push(performance.now() - start);
  assert.equal(store.get("s").flags, 1);
}
const blocks = Array.from({ length: 120 }, (_, i) =>
  block("rows", "A", i * 600, 0, "a", {
    id: "b" + i,
    seatNamespace: "s" + i,
    rows: 20,
    cols: 25,
  }),
);
const ed = createEditor({
  version: 1,
  id: "p",
  name: "P",
  metersPerUnit: 0.03,
  bands: [{ id: "a", name: "A", color: "#abcdef" }],
  areas: [{ id: "f", name: "F", elevation: 0, blocks }],
});
const projection = createEditorProjection(ed);
const original = projection.document;
assert.equal(original.seats.length, 60000);
const reads = [];
let reused = 0;
for (let x = 0; x < 11; x++) {
  ed.setFeature("z", {
    role: "zone",
    floorId: "f",
    name: "Z",
    position: { x, y: 0, z: 1 },
    width: 3,
    depth: 4,
    rotation: 0,
  });
  const t = performance.now();
  const doc = projection.document;
  reads.push(performance.now() - t);
  assert.equal(doc.features[0].position.x, x);
  if (doc.seats === original.seats && doc.entities === original.entities)
    reused++;
}
assert.equal(original.features, undefined);
if (!process.env.VENUE_DIST) assert.equal(reused, 11);
projection.dispose();
ed.destroy();
const median = (a) =>
  a
    .slice(1)
    .sort((a, b) => a - b)
    .slice(4, 6)
    .reduce((x, y) => (x + y) / 2);
console.log(
  JSON.stringify({
    dist,
    patch100kMs: median(times),
    featureRead60kMs: median(reads),
    reused,
    times,
    reads,
  }),
);
