// Run from venue-engine after npm run build. No files are changed by this probe.
import { isDeepStrictEqual } from "node:util";
import { block, createEditor } from "@itagan/venue-engine/core";
import {
  createSeatStateStore,
  createSeatStateSync,
  syncVenueDocumentFromPlan,
  toVenueDocument,
  validateVenueDocument,
} from "@itagan/venue-engine";
import { createVisualFeed, createSceneSync } from "@itagan/venue-engine/scene";
function projection() {
  const plan = {
    id: "hall",
    version: 1,
    name: "Hall",
    metersPerUnit: 0.05,
    bands: [{ id: "a", name: "A", color: "#456789" }],
    areas: [
      {
        id: "F",
        name: "Main",
        elevation: 0,
        blocks: ["A", "B"].map((id, i) =>
          block("rows", id, i * 300, 0, "a", {
            id,
            seatNamespace: id,
            rows: 1,
            cols: 2,
          }),
        ),
      },
    ],
  };
  const left = createEditor(plan),
    right = createEditor(plan);
  const move = (ed, blockId, x) =>
    ed.execute([{ op: "pose", blockId, value: { x } }], ed.geometryRevision);
  move(left, "A", 10);
  move(right, "A", 20);
  const previous = toVenueDocument(left.plan.value, 1);
  const correct = toVenueDocument(right.plan.value, 1);
  const change = move(right, "B", 350);
  const full = toVenueDocument(right.plan.value, 2);
  const project = (doc) =>
    syncVenueDocumentFromPlan(doc, right.plan.value, change);
  const fork = project(previous);
  const result = {
    matchedBase: isDeepStrictEqual(project(correct), full),
    foreignBase: isDeepStrictEqual(fork, full),
    foreignPassesValidation: !validateVenueDocument(fork),
    foreignX: fork.entities[0].position.x,
    expectedX: full.entities[0].position.x,
  };
  left.destroy();
  right.destroy();
  return result;
}
function visual() {
  const store = createSeatStateStore(),
    sync = createSeatStateSync({
      setSeatStates: (s) => store.set(s),
      patchSeatStates: (s) => store.patch(s),
    });
  const value = { flags: 1 };
  sync.update(new Map([["a", value]]));
  value.flags = 2;
  const sent = sync.update(new Map([["a", { flags: 2 }]]));
  let nested;
  const feed = createVisualFeed("A", {
    setSeatStates() {},
    patchSeatStates() {
      try {
        nested = feed.push({ scope: "A", revision: 3, changes: [] }, true);
      } catch (error) {
        if (error.code !== "CONFLICT") throw error;
        nested = error.code;
      }
    },
  });
  feed.push({ scope: "A", revision: 1, changes: [] }, true);
  const outer = feed.push({
    scope: "A",
    revision: 2,
    changes: [["a", { flags: 2 }]],
  });
  const target = {
    patchMarkers() {},
    patchSeatStates() {},
    patchSeatOverlays() {
      this.delivered = true;
    },
    delivered: false,
  };
  createSceneSync(target).seatOverlays.patch([["a", null]]);
  return {
    mutatedInput: { sent, stored: store.get("a").flags, expected: 2 },
    reentrant: { nested, outer, finalRevision: feed.revision },
    overlayReceiverPreserved: target.delivered,
  };
}

const geometry = projection();
const state = visual();
console.log(JSON.stringify({ geometry, state }, null, 2));
if (!geometry.matchedBase || !geometry.foreignBase ||
    state.reentrant.nested !== "CONFLICT" || state.reentrant.outer !== "applied" ||
    state.reentrant.finalRevision !== 2 || !state.overlayReceiverPreserved ||
    !state.mutatedInput.sent || state.mutatedInput.stored !== state.mutatedInput.expected) {
  process.exitCode = 1;
}
