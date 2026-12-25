import assert from "node:assert/strict";
import {
  VenueError,
  isVenueError,
  createViewer,
  migrateVenueDocument,
  restoreScene,
  createSceneSession,
  sceneSnapshot,
} from "../packages/venue-engine/dist/scene.js";

const doc = {
  schemaVersion: 1,
  id: "err-doc",
  name: "Error Test",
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
      kind: "object",
      name: "Obj",
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      width: 2,
      depth: 2,
      height: 1,
    },
  ],
  seats: [],
};

// VenueError extends Error (not RangeError)
const err = new VenueError("INVALID_ARGUMENT", "bad param", { field: "x" });
assert.ok(err instanceof Error);
assert.equal(err instanceof RangeError, false);
assert.ok(isVenueError(err));
assert.ok(isVenueError(err, "INVALID_ARGUMENT"));
assert.equal(isVenueError(err, "UNKNOWN_FLOOR"), false);
assert.equal(err.context?.field, "x");

// createViewer structured error codes
const viewer = createViewer(doc);
assert.throws(
  () => viewer.switchFloor("missing"),
  (e) => isVenueError(e, "UNKNOWN_FLOOR") && e.context?.floorId === "missing",
);
assert.throws(
  () => viewer.focusSeat("missing-seat"),
  (e) =>
    isVenueError(e, "UNKNOWN_SEAT") && e.context?.seatId === "missing-seat",
);
viewer.destroy();

// migrateVenueDocument invalid doc
assert.throws(
  () => migrateVenueDocument({ ...doc, schemaVersion: 99 }),
  (e) => isVenueError(e, "INVALID_DOCUMENT"),
);

// restoreScene invalid snapshot
assert.throws(
  () => restoreScene(JSON.stringify({ format: "bad", version: 1 })),
  (e) => isVenueError(e, "SNAPSHOT_INVALID"),
);

// createSceneSession locked entity error code
const session = createSceneSession(sceneSnapshot(doc, 1), {
  locked: (id) => id === "e1",
});
assert.throws(
  () =>
    session.preview({
      documentId: "err-doc",
      baseRevision: 1,
      edits: [{ entityId: "e1", position: { x: 1, y: 0, z: 0 }, rotation: 0 }],
    }),
  (e) => isVenueError(e, "ENTITY_LOCKED") && e.context?.entityId === "e1",
);

console.log("venue-error tests passed");

// Solver / rules / assembly validation errors carry stable codes (VenueError extends Error).
{
  const { solveAllocation } =
    await import("../packages/venue-seating/dist/index.js");
  await assert.rejects(
    solveAllocation({ revision: " ", people: [], seats: [], candidates: [] }),
    (e) => isVenueError(e, "INVALID_ARGUMENT") && !(e instanceof RangeError),
  );
}
console.log("venue-error: structured solver errors ok");

// Namespaced custom entity kinds (x-*) validate without borrowing "stage".
{
  const { validateVenueDocument, isCustomEntityKind, migrateVenueDocument } =
    await import("../packages/venue-engine/dist/scene.js");
  const ent = (kind, extra = {}) => ({
    ...doc.entities[0],
    id: "c1",
    kind,
    width: 1,
    depth: 1,
    height: 1,
    ...extra,
  });
  const ext = { type: "pillar", version: 1, fields: {} };
  const base = { ...doc, entities: [ent("x-pillar", { extension: ext })] };
  assert.equal(validateVenueDocument(base), undefined);
  assert.ok(
    validateVenueDocument({ ...base, entities: [ent("x-pillar")] }),
    "custom kind requires extension",
  );
  assert.ok(
    validateVenueDocument({
      ...base,
      entities: [ent("pillar", { extension: ext })],
    }),
    "non-namespaced unknown kind rejected",
  );
  assert.ok(
    validateVenueDocument({
      ...base,
      entities: [ent("x-Bad_Kind", { extension: ext })],
    }),
  );
  assert.equal(isCustomEntityKind("x-pillar"), true);
  assert.equal(migrateVenueDocument(base).entities[0].kind, "x-pillar");
}
console.log("venue-error: custom kinds ok");
