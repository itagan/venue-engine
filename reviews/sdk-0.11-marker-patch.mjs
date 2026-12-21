// CPU-only diagnostic. Optionally compare with a previously unpacked scene.js.
// Run from the SDK root with node reviews/sdk-0.11-marker-patch.mjs [prior/dist/scene.js].
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createMarkerStore } from "@itagan/venue-engine/scene";

const doc = {
  schemaVersion: 2, id: "patch", name: "Patch",
  coordinates: { unit: "m", plane: "XZ", up: "Y", rotation: "clockwise-degrees" },
  floors: [{ id: "f", name: "Main", elevation: 0 }],
  entities: [], seats: [],
};
const frame = { floorId: "f", originX: 640, originY: 360, width: 1280, height: 720, scale: 1 };
const markers = Array.from({ length: 50000 }, (_, i) => {
  const id = String(i);
  return [id, { id, label: id, priority: i % 17,
    anchor: { kind: "point", floorId: "f", x: i % 250 - 125, z: Math.floor(i / 250) - 100 } }];
});
const [id, central] = markers[25125];
function probe(factory, label) {
  const store = factory(doc, () => undefined);
  const start = performance.now();
  store.update(markers, true);
  const load = performance.now() - start;
  const samples = [], output = [];
  for (let i = 0; i < 110; i++) {
    const t = performance.now();
    store.update([[id, { ...central, label: "A" + i, priority: 20 }]]);
    const pins = store.project(frame, { limit: 100 }, text => text.length * 8);
    if (i >= 10) samples.push(performance.now() - t);
    assert.equal(pins[0]?.label, "A" + i);
    output.push(pins);
  }
  store.clear();
  samples.sort((a,b) => a-b);
  console.log(label, { initialMs: +load.toFixed(3), medianMs: +samples[49].toFixed(3), p95Ms: +samples[94].toFixed(3) });
  return output;
}
const current = probe(createMarkerStore, "current");
if (process.argv[2]) {
  const old = await import(pathToFileURL(process.argv[2]));
  const before = probe(old.createMarkerStore, "previous");
  current.forEach((pins,i) => assert.deepEqual(pins,before[i]));
  console.log("All 110 frames match");
}
