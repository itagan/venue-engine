import assert from "node:assert/strict";
import {
  migrateVenueDocument,
  parseVenueDocument,
  createViewer,
  createSeatStateStore,
  checkEntitySightlines,
} from "@itagan/venue-engine/scene";
import {
  createStageEntity,
  createStandingZoneEntity,
  contiguousRun,
  createLookup,
} from "../../packages/venue-seating/dist/index.js";

// 1. Host constructs metric entities with explicit business names (no SDK defaults)
const stage = createStageEntity({
  id: "main-stage",
  floorId: "f1",
  name: "Main Stage",
  position: { x: 0, y: 0, z: -10 },
  width: 14,
  depth: 6,
  height: 1.2,
});

const pit = createStandingZoneEntity({
  id: "standing-pit",
  floorId: "f1",
  name: "GA Pit",
  position: { x: 0, y: 0, z: -3 },
  width: 10,
  depth: 4,
  capacity: 200,
});

const orchestra = {
  id: "orch-a",
  floorId: "f1",
  kind: "rows",
  name: "Orchestra A",
  position: { x: 0, y: 0, z: 5 },
  rotation: 0,
  width: 8,
  depth: 4,
  height: 0.9,
  spatial: { occupiesSpace: true, blocksSight: false, pickable: true },
};

const seats = Array.from({ length: 6 }, (_, i) => ({
  id: `orch-a-r1-${i + 1}`,
  entityId: orchestra.id,
  floorId: "f1",
  position: { x: -2.5 + i, y: 0, z: 5 },
  rotation: 0,
  rowLabel: "A",
  seatLabel: String(i + 1),
  accessible: false,
  companion: false,
  aisleBefore: i === 3,
}));

const rawDoc = {
  schemaVersion: 1,
  id: "show-2026-01",
  name: "Arena Tour",
  coordinates: {
    unit: "m",
    up: "Y",
    plane: "XZ",
    rotation: "clockwise-degrees",
  },
  floors: [{ id: "f1", name: "Main Floor", elevation: 0 }],
  entities: [stage, pit, orchestra],
  seats,
};

// 2. Validate and migrate to v2
const parsed = parseVenueDocument(rawDoc);
assert.equal(parsed.ok, true);
const doc = migrateVenueDocument(parsed.document);
assert.equal(doc.schemaVersion, 2);

// 3. Sightline check from first seat to stage center (clear because pit/rows don't block sight)
const sightHits = checkEntitySightlines(doc.entities, [
  {
    id: "seat-1-to-stage",
    floorId: "f1",
    sourceId: orchestra.id,
    targetId: stage.id,
    from: { x: seats[0].position.x, y: 1.2, z: seats[0].position.z },
    to: { x: stage.position.x, y: 1.2, z: stage.position.z },
  },
]);
assert.equal(sightHits.length, 0);

// 4. Contiguous seat recommendation (host enforces aisle boundary & sold status)
const sold = new Set(["orch-a-r1-2"]);
const available = seats.filter((s) => !sold.has(s.id));
const recommended = contiguousRun(
  available,
  3,
  (a, b) => !b.aisleBefore && Number(b.seatLabel) === Number(a.seatLabel) + 1,
  (s) => Math.abs(s.position.x),
);
assert.deepEqual(
  recommended.map((s) => s.id),
  ["orch-a-r1-4", "orch-a-r1-5", "orch-a-r1-6"],
);

// 5. Dynamic ticketing state & lookup
const store = createSeatStateStore();
store.patch(recommended.map((s) => [s.id, { color: "#16a34a" }]));
assert.equal(store.get("orch-a-r1-4")?.color, "#16a34a");

const lookup = createLookup(seats, (s) => [
  `${s.rowLabel}-${s.seatLabel}`,
  s.id,
]);
assert.equal(lookup.exact("A-5")[0]?.id, "orch-a-r1-5");

const viewer = createViewer(doc);
viewer.select(recommended.map((s) => s.id));
assert.equal(viewer.selection.length, 3);
viewer.destroy();

console.log("performance-ticketing example passed");
