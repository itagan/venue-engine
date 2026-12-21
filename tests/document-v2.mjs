import assert from "node:assert/strict";
import {
  CURRENT_SCHEMA_VERSION,
  migrateVenueDocument,
  parseVenueDocument,
  validateVenueDocument,
  createSceneSession,
  sceneSnapshot,
  isVenueError,
} from "../packages/venue-engine/dist/scene.js";

const baseDoc = {
  schemaVersion: 1,
  id: "doc-v2",
  name: "Exhibition Hall",
  coordinates: {
    unit: "m",
    up: "Y",
    plane: "XZ",
    rotation: "clockwise-degrees",
  },
  floors: [
    { id: "f1", name: "Floor 1", elevation: 0 },
    { id: "f2", name: "Floor 2", elevation: 5 },
  ],
  layers: [
    { id: "bg", name: "Base", zIndex: 0, visible: true },
    { id: "booths", name: "Booths", floorId: "f1", zIndex: 10, locked: false },
    { id: "hidden", name: "Draft", floorId: "f1", zIndex: 20, visible: false },
  ],
  underlays: [
    {
      floorId: "f1",
      url: "/assets/hall-f1.png",
      width: 60,
      depth: 40,
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      opacity: 0.6,
    },
  ],
  entities: [
    {
      id: "booth-a",
      floorId: "f1",
      layerId: "booths",
      kind: "object",
      name: "Booth A1",
      position: { x: 4, y: 0, z: 2 },
      rotation: 0,
      width: 3,
      depth: 3,
      height: 2.5,
      appearance: { color: "#2b6cb0", symbol: "box" },
      spatial: { occupiesSpace: true, blocksSight: true, pickable: true },
    },
  ],
  seats: [],
};

// Valid v1 document with layers & underlays
assert.equal(validateVenueDocument(baseDoc), undefined);
const parsedV1 = parseVenueDocument(baseDoc);
assert.equal(parsedV1.ok, true);

// Migration v1 -> v2 (non-mutating)
assert.equal(CURRENT_SCHEMA_VERSION, 2);
const upgraded = migrateVenueDocument(baseDoc);
assert.equal(upgraded.schemaVersion, 2);
assert.equal(baseDoc.schemaVersion, 1);
assert.equal(validateVenueDocument(upgraded), undefined);

// Invalid layer references
assert.equal(
  parseVenueDocument({
    ...upgraded,
    entities: [{ ...upgraded.entities[0], layerId: "missing-layer" }],
  }).ok,
  false,
);

// Entity on f2 referencing f1-only layer
assert.equal(
  parseVenueDocument({
    ...upgraded,
    entities: [{ ...upgraded.entities[0], floorId: "f2", layerId: "booths" }],
  }).ok,
  false,
);

// Invalid underlay opacity
assert.equal(
  parseVenueDocument({
    ...upgraded,
    underlays: [{ ...upgraded.underlays[0], opacity: 1.5 }],
  }).ok,
  false,
);

// Invalid schemaVersion
assert.equal(
  parseVenueDocument({
    ...upgraded,
    schemaVersion: 3,
  }).ok,
  false,
);

// Locked layer blocks entity edits in createSceneSession
const lockedDoc = {
  ...upgraded,
  layers: [
    ...upgraded.layers,
    { id: "frozen", name: "Frozen", floorId: "f1", locked: true },
  ],
  entities: [{ ...upgraded.entities[0], layerId: "frozen" }],
};
const lockedSession = createSceneSession(sceneSnapshot(lockedDoc, 1));
assert.throws(
  () =>
    lockedSession.commit({
      documentId: lockedDoc.id,
      baseRevision: 1,
      edits: [
        { entityId: "booth-a", position: { x: 10, y: 0, z: 2 }, rotation: 0 },
      ],
    }),
  (e) => isVenueError(e, "ENTITY_LOCKED") && e.context?.layerId === "frozen",
);

console.log("document-v2 tests passed");
