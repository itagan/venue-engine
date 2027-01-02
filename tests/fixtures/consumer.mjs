// Run in a fresh consumer against the installed tarballs, never SDK internals.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  migrateVenueDocument,
  projectFloorOverview,
} from "@itagan/venue-engine/scene";
import {
  createViewer,
  getSeatPitchStats,
  validateVenueDocument,
} from "@itagan/venue-engine";
import { createRoundTable, solveAllocation } from "@itagan/venue-seating";
import { createThreeVenue } from "@itagan/venue-three";

assert.equal(createRoundTable({ name: "A" }).block.kind, "table");
const doc = JSON.parse(
  readFileSync(new URL("./venue-0.48.json", import.meta.url), "utf8"),
);
const before = JSON.stringify(doc);
const overview = projectFloorOverview(doc, { floorId: "f", kinds: ["rows"] });
assert.equal(overview.items.length, 1);
assert.ok(overview.viewBox.width > 0);
assert.equal(validateVenueDocument(doc), undefined);
const restored = JSON.parse(JSON.stringify(migrateVenueDocument(doc)));
assert.deepEqual(restored.features, doc.features);
assert.deepEqual(restored.seats, doc.seats);
assert.equal(getSeatPitchStats(restored).sampleCount, 2);
const ids = restored.seats.filter((s) => !s.disabled).map((s) => s.id);
assert.equal(ids.length, 2);
const people = ["p", "q"];
const result = await solveAllocation({
  revision: "fixture",
  people,
  seats: ids,
  candidates: people.flatMap((personId, i) =>
    ids.map((seatId, j) => ({ personId, seatId, cost: i === j ? 1 : 8 })),
  ),
});
assert.equal(result.cost, 2);
assert.deepEqual(result.unassigned, []);
assert.equal(result.assignments.length, 2);
const viewer = createViewer(restored);
const scene = createThreeVenue(restored);
try {
  for (const [i, person] of people.entries()) {
    const id = result.assignments.find((a) => a.personId === person)?.seatId;
    assert.equal(id, ids[i]);
    const { x, y, z } = viewer.focusSeat(id);
    assert.deepEqual(scene.focus(id).toArray(), [x, y, z]);
    scene.patch([[id, { color: "#226688", opacity: 0.5 }]]);
  }
  const disabled = restored.seats[0];
  assert.equal(viewer.getSeat(disabled.id).disabled, true);
  disabled.tags.push("edit");
  assert.deepEqual(viewer.getSeat(disabled.id).tags, ["tag"]);
  assert.equal(JSON.stringify(doc), before);
  assert.throws(
    () =>
      createViewer({
        ...doc,
        features: [{ ...doc.features[0], locked: "false" }],
      }),
    { code: "INVALID_DOCUMENT" },
  );
} finally {
  scene.dispose();
  scene.dispose();
  viewer.destroy();
}
assert.equal(viewer.getSeat(ids[0]), undefined);
import { contains, footprint } from "@itagan/venue-engine/space";
const rect = {
  position: { x: 0, y: 0, z: 0 },
  rotation: 90,
  width: 6,
  depth: 2,
};
const concave = {
  ...rect,
  outline: [
    [0, 0],
    [5, 0],
    [5, 1],
    [1, 1],
    [1, 4],
    [0, 4],
  ].map(([x, z]) => ({ x, y: 0, z })),
};
for (const [f, x, z, expect] of [
  [rect, 0, 2, true],
  [rect, 2, 0, false],
  [concave, 0.5, 2, true],
  [concave, 2, 2, false],
])
  assert.equal(contains(footprint(f), { x, z }), expect);
const broken = structuredClone(doc);
const feature = broken.features[0];
feature.outline = feature.outline.slice(0, 2);
assert.equal(typeof validateVenueDocument(broken), "string");
for (const open of [createViewer, migrateVenueDocument]) {
  assert.throws(() => open(broken), {
    code: "INVALID_DOCUMENT",
    context: {
      path: "features[0]",
      featureId: feature.id,
      reason: "outline.length",
    },
  });
}
