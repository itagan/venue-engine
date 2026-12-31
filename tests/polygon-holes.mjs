import assert from "node:assert/strict";
import {
  insidePolygon,
  polygonHolePoints,
} from "../packages/venue-engine/dist/geometry.js";
import {
  validateVenueDocument,
  createSceneSession,
  sceneSnapshot,
} from "../packages/venue-engine/dist/scene.js";
import { createThreeVenue } from "../packages/venue-three/dist/index.js";

// 1. Pure geometry: insidePolygon & polygonHolePoints
const outer = [
  { x: -10, y: -10 },
  { x: 10, y: -10 },
  { x: 10, y: 10 },
  { x: -10, y: 10 },
];
const hole = [
  { x: -3, y: -3 },
  { x: 3, y: -3 },
  { x: 3, y: 3 },
  { x: -3, y: 3 },
];
assert.equal(insidePolygon(outer, { x: 0, y: 0 }), true);
assert.equal(insidePolygon(outer, { x: 0, y: 0 }, [hole]), false);
assert.equal(insidePolygon(outer, { x: 6, y: 0 }, [hole]), true);
assert.equal(insidePolygon(outer, { x: 20, y: 0 }, [hole]), false);

const scaled = polygonHolePoints({
  w: 20,
  h: 10,
  mirrored: true,
  holes: [[{ x: 0.1, y: -0.2 }]],
});
assert.deepEqual(scaled, [[{ x: -2, y: -2 }]]);

// 2. Document validation
const makeDoc = (entityPatch = {}) => ({
  schemaVersion: 2,
  id: "hole-doc",
  name: "Hole Doc",
  coordinates: {
    unit: "m",
    up: "Y",
    plane: "XZ",
    rotation: "clockwise-degrees",
  },
  floors: [{ id: "f1", name: "F1", elevation: 0 }],
  entities: [
    {
      id: "e1",
      floorId: "f1",
      kind: "stage",
      name: "Ring Stage",
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      width: 20,
      depth: 20,
      height: 1,
      outline: outer.map(({ x, y }) => ({ x, y: 0, z: y })),
      holes: [hole.map(({ x, y }) => ({ x, y: 0, z: y }))],
      ...entityPatch,
    },
  ],
  seats: [],
});

assert.equal(validateVenueDocument(makeDoc()), undefined);
assert.ok(
  validateVenueDocument(makeDoc({ outline: undefined })),
  "holes require outline",
);
assert.ok(
  validateVenueDocument(
    makeDoc({
      holes: [
        [
          { x: 0, y: 0, z: 0 },
          { x: 1, y: 0, z: 0 },
        ],
      ],
    }),
  ),
  "hole ring requires >= 3 vertices",
);

// 3. Session move transforms holes alongside outline
const doc = makeDoc();
const session = createSceneSession(sceneSnapshot(doc, 0));
session.commit({
  documentId: "hole-doc",
  baseRevision: 0,
  edits: [{ entityId: "e1", position: { x: 5, y: 0, z: 2 }, rotation: 90 }],
});
const moved = session.snapshot.document.entities[0];
assert.equal(moved.holes.length, 1);
// (-3, -3) rotated 90 deg -> (3, -3), translated by (5, 2) -> (8, -1)
assert.ok(Math.abs(moved.holes[0][0].x - 8) < 1e-6);
assert.ok(Math.abs(moved.holes[0][0].z - -1) < 1e-6);

// 4. Three.js extrusion accepts holes cleanly
const venue3d = createThreeVenue(doc);
assert.ok(venue3d.group);
venue3d.dispose();

// 5. Hole-aware spatial/collision checks in ./space
const { overlaps, separation, contains, intersects, checkSightlines } =
  await import("../packages/venue-engine/dist/space.js");
const outerXZ = outer.map(({ x, y }) => ({ x, z: y }));
const holeXZ = hole.map(({ x, y }) => ({ x, z: y }));
const ring = {
  polygon: outerXZ,
  holes: [holeXZ],
  center: { x: 0, z: 0 },
  height: 2,
};
const insideHoleBox = {
  polygon: [
    { x: -1, z: -1 },
    { x: 1, z: -1 },
    { x: 1, z: 1 },
    { x: -1, z: 1 },
  ],
  center: { x: 0, z: 0 },
  height: 2,
};
const crossingHoleBox = {
  polygon: [
    { x: 2, z: -1 },
    { x: 4, z: -1 },
    { x: 4, z: 1 },
    { x: 2, z: 1 },
  ],
  center: { x: 3, z: 0 },
  height: 2,
};
assert.equal(contains(outerXZ, { x: 0, z: 0 }, [holeXZ]), false);
assert.equal(contains(outerXZ, { x: 5, z: 0 }, [holeXZ]), true);
assert.equal(
  overlaps(ring, insideHoleBox),
  false,
  "object inside hole does not collide",
);
assert.equal(intersects(outerXZ, insideHoleBox.polygon, [holeXZ]), false);
assert.ok(
  Math.abs(separation(ring, insideHoleBox) - 2) < 1e-6,
  "gap to inner hole wall is 2m",
);
assert.equal(
  overlaps(ring, crossingHoleBox),
  true,
  "object crossing hole wall collides",
);
assert.equal(
  overlaps(ring, { polygon: [], center: { x: 0, z: 0 }, radius: 1, height: 2 }),
  false,
  "small circle inside hole does not collide",
);
assert.equal(
  overlaps(ring, {
    polygon: [],
    center: { x: 0, z: 0 },
    radius: 3.1,
    height: 2,
  }),
  true,
  "large circle crossing hole wall collides",
);
const vol = { id: "ring", shape: ring, baseY: 0, topY: 2 };
assert.equal(
  checkSightlines(
    [vol],
    [{ from: { x: -1, y: 1, z: 0 }, to: { x: 1, y: 1, z: 0 } }],
  ).length,
  0,
  "sightline entirely inside hole is unobstructed",
);
assert.equal(
  checkSightlines(
    [vol],
    [{ from: { x: 0, y: 1, z: 0 }, to: { x: 5, y: 1, z: 0 } }],
  ).length,
  1,
  "sightline exiting through hole wall is blocked",
);

console.log("polygon-holes tests passed");

// Plan coordinates are normalized before mirroring, rotation and metric projection.
import {
  block,
  fillBoundary,
  synchronizeFills,
  obstacles,
  geometry,
  seats,
} from "@itagan/venue-engine/layout";
import { readPlan } from "@itagan/venue-engine";
const normalize = (ring) => ring.map(({ x, y }) => ({ x: x / 20, y: y / 20 }));
const boundary = block("boundary", "ring", 0, 0, "b", {
  w: 120,
  h: 120,
  polygon: normalize(outer),
});
const { grid, count } = fillBoundary(boundary, [], 20, 20);
grid.boundaryId = boundary.id;
const plan = {
  id: "ring",
  name: "test",
  version: 1,
  metersPerUnit: 0.1,
  bands: [{ id: "b", name: "base", color: "#ffffff" }],
  areas: [{ id: "f", name: "floor", elevation: 0, blocks: [boundary, grid] }],
};
const before = structuredClone(plan);
boundary.holes = [normalize(hole)];
synchronizeFills(plan, before);
assert.equal(count, 36);
assert.equal(seats(grid).length, 32);
assert.equal(fillBoundary(boundary, [], 20, 20).count, 32);
const hitFixture = obstacles([geometry({ ...boundary, kind: "standing" })]);
assert.equal(hitFixture({ x: 0, y: 0 }), false);
assert.equal(hitFixture({ x: 12, y: 0 }), true);
Object.assign(boundary, { mirrored: true, rotation: 90 });
const projected = readPlan(plan).document.entities[0];
assert.ok(Math.abs(projected.holes[0][0].x - 1.8) < 1e-6);
assert.ok(Math.abs(projected.holes[0][0].z - 1.8) < 1e-6);
for (const invalid of [null, [[]], [[{}, {}, {}]]]) {
  boundary.holes = invalid;
  assert.throws(() => readPlan(plan), /holes/);
}
boundary.holes = [normalize(hole)];
delete boundary.polygon;
assert.throws(() => readPlan(plan), /holes/);
