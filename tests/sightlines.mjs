import assert from "node:assert/strict";
import {
  contactMode,
  isProtected,
  canStackOn,
  isPickable,
  blocksSight,
  separation,
  checkClearance,
  checkSightlines,
} from "../packages/venue-engine/dist/space.js";
import {
  toSpatialVolumes,
  checkEntitySightlines,
} from "../packages/venue-engine/dist/scene.js";

// SpatialPolicy helpers
assert.equal(
  contactMode({ protected: true }, { occupiesSpace: true }),
  "footprint",
);
assert.equal(
  contactMode({ reserveFootprint: true }, { occupiesSpace: true }),
  "footprint",
);
assert.equal(
  contactMode({ occupiesSpace: true }, { occupiesSpace: true }),
  "volume",
);
assert.equal(
  contactMode({ occupiesSpace: false }, { occupiesSpace: true }),
  undefined,
);

assert.equal(isProtected({ protected: true }), true);
assert.equal(isProtected({}), false);
assert.equal(canStackOn({ stackable: true }, { occupiesSpace: true }), true);
assert.equal(
  canStackOn({ stackable: true, protected: true }, { occupiesSpace: true }),
  false,
);
assert.equal(canStackOn({ stackable: true }, { protected: true }), false);
assert.equal(isPickable({}), true);
assert.equal(isPickable({ pickable: false }), false);
assert.equal(blocksSight({}), true);
assert.equal(blocksSight({ occupiesSpace: false }), false);
assert.equal(blocksSight({ occupiesSpace: false, blocksSight: true }), true);

// 2D/2.5D sightline checks
const wall = {
  id: "wall-1",
  floorId: "f1",
  baseY: 0,
  topY: 3,
  shape: {
    center: { x: 0, z: 0 },
    height: 3,
    polygon: [
      { x: -1, z: -2 },
      { x: 1, z: -2 },
      { x: 1, z: 2 },
      { x: -1, z: 2 },
    ],
  },
  policy: { blocksSight: true },
};

const pillar = {
  id: "pillar-1",
  floorId: "f1",
  baseY: 0,
  topY: 4,
  shape: {
    center: { x: 4, z: 0 },
    radius: 0.5,
    height: 4,
    polygon: [],
  },
  policy: { occupiesSpace: true },
};

const glass = {
  id: "glass-1",
  floorId: "f1",
  baseY: 0,
  topY: 3,
  shape: {
    center: { x: 0, z: 0 },
    height: 3,
    polygon: [
      { x: -0.5, z: -5 },
      { x: 0.5, z: -5 },
      { x: 0.5, z: 5 },
      { x: -0.5, z: 5 },
    ],
  },
  policy: { occupiesSpace: true, blocksSight: false },
};

// Blocked by polygon wall and cylindrical pillar in order of t
const hits = checkSightlines(
  [pillar, glass, wall],
  [
    {
      id: "line-main",
      floorId: "f1",
      sourceId: "seat-a",
      targetId: "stage-1",
      from: { x: -5, y: 1.5, z: 0 },
      to: { x: 8, y: 1.5, z: 0 },
    },
  ],
);
assert.equal(hits.length, 2);
assert.equal(hits[0].blockerId, "wall-1");
assert.equal(hits[1].blockerId, "pillar-1");
assert.ok(hits[0].t < hits[1].t);

// Clears over the top of the wall
const clearHigh = checkSightlines(
  [wall],
  [
    {
      id: "line-high",
      floorId: "f1",
      from: { x: -5, y: 4, z: 0 },
      to: { x: 5, y: 4, z: 0 },
    },
  ],
);
assert.equal(clearHigh.length, 0);

// Different floor ignored
const otherFloor = checkSightlines(
  [wall],
  [
    {
      id: "line-f2",
      floorId: "f2",
      from: { x: -5, y: 1.5, z: 0 },
      to: { x: 5, y: 1.5, z: 0 },
    },
  ],
);
assert.equal(otherFloor.length, 0);

// Source/target skipped
const selfIgnored = checkSightlines(
  [wall],
  [
    {
      id: "line-self",
      sourceId: "wall-1",
      from: { x: -5, y: 1.5, z: 0 },
      to: { x: 5, y: 1.5, z: 0 },
    },
  ],
);
assert.equal(selfIgnored.length, 0);

// separation & checkClearance
assert.equal(separation(wall.shape, pillar.shape), 2.5);
const clearanceViolations = checkClearance([wall, pillar], 3.0);
assert.equal(clearanceViolations.length, 1);
assert.equal(clearanceViolations[0].aId, "wall-1");
assert.equal(clearanceViolations[0].bId, "pillar-1");
assert.equal(clearanceViolations[0].gap, 2.5);
assert.equal(checkClearance([wall, pillar], 2.0).length, 0);

// VenueEntity -> SpatialVolume bridge & checkEntitySightlines
const entities = [
  {
    id: "ent-wall",
    floorId: "f1",
    kind: "object",
    name: "Partition",
    position: { x: 0, y: 0, z: 0 },
    rotation: 0,
    width: 2,
    depth: 4,
    height: 3,
    spatial: { occupiesSpace: true, blocksSight: true },
  },
  {
    id: "ent-glass",
    floorId: "f1",
    kind: "object",
    name: "Glass",
    position: { x: 3, y: 0, z: 0 },
    rotation: 0,
    width: 1,
    depth: 4,
    height: 3,
    spatial: { occupiesSpace: true, blocksSight: false },
  },
];
const vols = toSpatialVolumes(entities, { floorId: "f1" });
assert.equal(vols.length, 2);
assert.equal(vols[0].baseY, 0);
assert.equal(vols[0].topY, 3);
const entHits = checkEntitySightlines(entities, [
  {
    id: "ent-line",
    floorId: "f1",
    from: { x: -5, y: 1.5, z: 0 },
    to: { x: 6, y: 1.5, z: 0 },
  },
]);
assert.equal(entHits.length, 1);
assert.equal(entHits[0].blockerId, "ent-wall");

// The batch broad phase must be equivalent to individual exact queries.
// Include ties, tangent circles, a near-endpoint hit and a cutout.
{
  const shapes = [
    wall,
    { ...wall, id: "tie" },
    pillar,
    glass,
    {
      ...wall,
      id: "hole",
      floorId: undefined,
      shape: {
        ...wall.shape,
        holes: [wall.shape.polygon.map(({ x, z }) => ({ x: x / 2, z: z / 2 }))],
      },
    },
  ];
  const rays = Array.from({ length: 130 }, (_, i) => ({
    id: String(i),
    floorId: i % 5 ? "f1" : "f2",
    sourceId: i % 7 ? "seat" : "tie",
    from: { x: -6, y: i % 6, z: i === 1 ? 2.000001 : ((i % 19) - 9) / 2 },
    to: { x: 8, y: 1, z: i === 1 ? 2.000001 : ((i % 13) - 6) / 2 },
  }));
  assert.deepEqual(
    checkEntitySightlines(entities, rays),
    checkSightlines(vols, rays),
  );
  const compare = () =>
    assert.deepEqual(
      checkSightlines(shapes, rays),
      rays.flatMap((ray) => checkSightlines(shapes, [ray])),
    );
  compare();
  shapes[1].policy = { blocksSight: false };
  shapes[2] = { ...pillar, shape: { ...pillar.shape, center: { x: 0, z: 1 } } };
  compare();
}

console.log("sightlines tests passed");
