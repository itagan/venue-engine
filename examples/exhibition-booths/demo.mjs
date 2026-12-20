import assert from "node:assert/strict";
import {
  CURRENT_SCHEMA_VERSION,
  parseVenueDocument,
  toSpatialVolumes,
  checkClearance,
  createSceneSession,
  sceneSnapshot,
  isVenueError,
} from "@itagan/venue-engine/scene";

// Pure non-seating spatial scenario: Exhibition Hall Booths
// Uses ONLY @itagan/venue-engine/scene (zero seating/stage/Pixi/Three imports)
const doc = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  id: "expo-hall-a",
  name: "Hall A Expo",
  coordinates: {
    unit: "m",
    up: "Y",
    plane: "XZ",
    rotation: "clockwise-degrees",
  },
  floors: [{ id: "f1", name: "Ground Hall", elevation: 0 }],
  layers: [
    { id: "booths", name: "Booths", floorId: "f1", zIndex: 10, visible: true },
    { id: "draft", name: "Draft Notes", floorId: "f1", zIndex: 20, visible: false },
  ],
  underlays: [
    {
      floorId: "f1",
      url: "/assets/expo-hall-a.png",
      width: 80,
      depth: 50,
      opacity: 0.45,
    },
  ],
  entities: [
    {
      id: "booth-a1",
      floorId: "f1",
      layerId: "booths",
      kind: "object",
      name: "Booth A1",
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      width: 4,
      depth: 3,
      height: 2.8,
      outline: [
        { x: -2, y: 0, z: -1.5 },
        { x: 2, y: 0, z: -1.5 },
        { x: 2, y: 0, z: 1.5 },
        { x: -2, y: 0, z: 1.5 },
      ],
      extension: { type: "expo-booth", version: 1, fields: { powerKw: 5 } },
      appearance: { color: "#2563eb", symbol: "box" },
      spatial: { occupiesSpace: true, blocksSight: true, pickable: true },
    },
    {
      id: "booth-a2",
      floorId: "f1",
      layerId: "booths",
      kind: "object",
      name: "Booth A2",
      position: { x: 5.5, y: 0, z: 0 },
      rotation: 0,
      width: 4,
      depth: 3,
      height: 2.8,
      outline: [
        { x: 3.5, y: 0, z: -1.5 },
        { x: 7.5, y: 0, z: -1.5 },
        { x: 7.5, y: 0, z: 1.5 },
        { x: 3.5, y: 0, z: 1.5 },
      ],
      extension: { type: "expo-booth", version: 1, fields: { powerKw: 3 } },
      appearance: { color: "#0f766e", symbol: "box" },
      spatial: { occupiesSpace: true, blocksSight: true, pickable: true },
    },
  ],
  seats: [],
};

// 1. Validate v2 document with layers + underlays + custom object booths
const parsed = parseVenueDocument(doc);
assert.equal(parsed.ok, true);

// 2. Check minimum aisle clearance (1.5m gap fails a 2.0m fire-aisle rule, passes 1.2m)
const volumes = toSpatialVolumes(doc.entities, { floorId: "f1" });
const tooNarrow = checkClearance(volumes, 2.0);
assert.equal(tooNarrow.length, 1);
assert.equal(tooNarrow[0].gap, 1.5);
assert.equal(checkClearance(volumes, 1.2).length, 0);

// 3. Session editing with locked-booth enforcement & structured VenueError
const session = createSceneSession(sceneSnapshot(doc, 1), {
  locked: (id) => id === "booth-a1",
});
assert.throws(
  () =>
    session.commit({
      documentId: doc.id,
      baseRevision: 1,
      edits: [
        { entityId: "booth-a1", position: { x: 1, y: 0, z: 0 }, rotation: 0 },
      ],
    }),
  (err) => isVenueError(err, "ENTITY_LOCKED") && err.context?.entityId === "booth-a1",
);

// Moving unlocked booth-a2 widens aisle to 2.5m and passes 2.0m clearance check
const next = session.commit({
  documentId: doc.id,
  baseRevision: 1,
  edits: [
    { entityId: "booth-a2", position: { x: 6.5, y: 0, z: 0 }, rotation: 0 },
  ],
});
assert.equal(
  checkClearance(toSpatialVolumes(next.document.entities, { floorId: "f1" }), 2.0)
    .length,
  0,
);

console.log("exhibition-booths example passed");
