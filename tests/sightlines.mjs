import assert from "node:assert/strict";
import {
  contactMode,
  isProtected,
  canStackOn,
  isPickable,
  blocksSight,
  checkSightlines,
} from "../packages/venue-engine/dist/space.js";

// SpatialPolicy helpers
assert.equal(contactMode({ protected: true }, { occupiesSpace: true }), "footprint");
assert.equal(contactMode({ reserveFootprint: true }, { occupiesSpace: true }), "footprint");
assert.equal(contactMode({ occupiesSpace: true }, { occupiesSpace: true }), "volume");
assert.equal(contactMode({ occupiesSpace: false }, { occupiesSpace: true }), undefined);

assert.equal(isProtected({ protected: true }), true);
assert.equal(isProtected({}), false);
assert.equal(canStackOn({ stackable: true }, { occupiesSpace: true }), true);
assert.equal(canStackOn({ stackable: true, protected: true }, { occupiesSpace: true }), false);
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

console.log("sightlines tests passed");
