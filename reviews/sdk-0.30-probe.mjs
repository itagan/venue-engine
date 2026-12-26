// npm run build && node reviews/sdk-0.30-probe.mjs
// Standalone diagnostics against built public entry points. Timings exclude setup and GPU work.
import { PerformanceObserver } from "node:perf_hooks";
import { cpus } from "node:os";
import { block, createEditor } from "@itagan/venue-engine/core";
import { createSceneSession } from "@itagan/venue-engine/scene";
import {
  createSeatStateStore,
  createSeatStateSync,
  createViewer,
  rebuildEntityFromParametric,
  syncVenueDocumentFromPlan,
  toVenueDocument,
} from "@itagan/venue-engine";
import { createSceneProfiles } from "@itagan/venue-engine/profiles";

function changeFor(id) {
  return { documentId: "hall", baseRevision: 0, revision: 1, blockIds: [id] };
}
function plan(count, options = {}) {
  const blocks = Array.from({ length: count }, (_, i) =>
    block("rows", "R" + i, (i % 25) * 300, Math.floor(i / 25) * 240, "a", {
      id: "B" + i,
      seatNamespace: "N" + i,
      rows: 1,
      cols: 10,
      ...options,
    }),
  );
  return {
    id: "hall",
    name: "Hall",
    version: 1,
    metersPerUnit: 0.05,
    bands: [{ id: "a", name: "A", color: "#456789" }],
    areas: [{ id: "F", name: "Main", elevation: 0, blocks }],
  };
}

function diagnostics() {
  const input = plan(2, {
    cols: 4,
    rows: 2,
    aisles: "2",
    rise: 0.3,
    numbering: "odd",
  });
  const before = toVenueDocument(input);
  const seats = before.seats.slice(0, 8);
  const rebuilt = rebuildEntityFromParametric(before.entities[0], seats);
  const ed = createEditor(input);
  const [first, second] = ed.area.value.blocks;
  const initial = ed.shapes.value[1].list.length;
  ed.edit(() => {
    first.x++;
    second.overrides["0-0"] = { removed: true };
  });
  const incremental = syncVenueDocumentFromPlan(
    before,
    ed.plan.value,
    ed.lastChange,
  );
  const mixed = {
    initial,
    dirty: ed.lastChange.blockIds,
    cached: ed.shapes.value[1].list.length,
    incremental: incremental.seats.length,
    full: toVenueDocument(ed.plan.value).seats.length,
  };
  const error = new Error("host");
  const start = first.x;
  try {
    ed.edit(() => {
      first.x++;
      throw error;
    });
  } catch (e) {
    if (e !== error) throw e;
  }
  const leakedMove = ed.area.value.blocks[0].x - start;
  ed.destroy();
  input.areas[0].blocks[1].seatIds = { "0-0": seats[0].id };
  let duplicateRejected = false;
  try {
    syncVenueDocumentFromPlan(before, input, changeFor("B1"));
  } catch (error) {
    if (error.code !== "INVALID_DOCUMENT") throw error;
    duplicateRejected = true;
  }
  const profiles = createSceneProfiles();
  const custom = profiles.define("probe", { markers: { limit: 8 } });
  custom.markers.limit = 9;
  return {
    mixed,
    leakedMove,
    duplicateRejected,
    profileLimitAfterReturnMutation: profiles.resolve("probe").markers.limit,
    rebuild: {
      retained: rebuilt.retained.length,
      moved: rebuilt.seats.filter(
        (s, i) =>
          Math.hypot(
            ...["x", "y", "z"].map((k) => s.position[k] - seats[i].position[k]),
          ) > 1e-8,
      ).length,
      aisles: [seats, rebuilt.seats].map(
        (list) => list.filter((s) => s.aisleBefore).length,
      ),
      labels: [seats, rebuilt.seats].map((list) =>
        list.slice(0, 4).map((s) => s.seatLabel),
      ),
    },
  };
}

function median(fn) {
  for (let i = 0; i < 3; i++) fn();
  const ms = Array.from({ length: 11 }, () => {
    const start = performance.now();
    fn();
    return performance.now() - start;
  });
  return +ms.sort((a, b) => a - b)[5].toFixed(3);
}

function measure(count) {
  const input = plan(count);
  const doc = toVenueDocument(input);
  const session = createSceneSession({ document: doc, geometryRevision: 0 });
  const command = {
    documentId: doc.id,
    baseRevision: 0,
    edits: doc.entities.map((e) => ({
      entityId: e.id,
      position: { ...e.position, x: e.position.x + 1 },
      rotation: 0,
    })),
  };
  const store = createSeatStateStore();
  const sync = createSeatStateSync({
    patchSeatStates: (c) => store.patch(c),
    setSeatStates: (s) => store.set(s),
  });
  const original = new Map(doc.seats.map((s) => [s.id, { flags: 1 }]));
  const modified = new Map(original);
  const changes = doc.seats.slice(0, 100).map((s) => [s.id, { flags: 2 }]);
  const reset = changes.map(([id]) => [id, { flags: 1 }]);
  for (const [id, state] of changes) modified.set(id, state);
  sync.update(original);
  input.areas[0].blocks[0].x++;
  const editor = createEditor(input);
  editor.select(["B0"]);
  const hostEdit = median(() =>
    editor.edit(() => {
      editor.area.value.blocks[0].x++;
    }),
  );
  const nudge = median(() => editor.nudge(1, 0));
  editor.destroy();
  return {
    entities: count,
    seats: doc.seats.length,
    hostEdit,
    nudge,
    viewer: median(() => createViewer(doc).destroy()),
    projectOne: median(() =>
      syncVenueDocumentFromPlan(doc, input, changeFor("B0")),
    ),
    sync100AndRestore: median(() => {
      sync.update(modified);
      sync.update(original);
    }),
    patch100AndRestore: median(() => {
      store.patch(changes);
      store.patch(reset);
    }),
    previewAll: median(() => session.preview(command)),
  };
}

// Run each short operation in its own process to avoid timing a single call.
async function isolated(operation) {
  const input = plan(1000);
  const doc = toVenueDocument(input);
  const store = createSeatStateStore();
  store.set(new Map(doc.seats.map((s) => [s.id, { flags: 1 }])));
  const changes = doc.seats.slice(0, 100).map((s) => [s.id, { flags: 2 }]);
  const reset = changes.map(([id]) => [id, { flags: 1 }]);
  input.areas[0].blocks[0].x++;
  const project = operation === "projectOne";
  if (!project && operation !== "patch100AndRestore")
    throw new Error("Unknown operation");
  const run = project
    ? () => syncVenueDocumentFromPlan(doc, input, changeFor("B0")).seats.length
    : () => store.patch(changes).size + store.patch(reset).size;
  const loops = project ? 1000 : 10000;
  for (let i = 0; i < loops / 5; i++) run();
  const gc = [];
  const observer = new PerformanceObserver((entries) =>
    gc.push(...entries.getEntries()),
  );
  observer.observe({ entryTypes: ["gc"] });
  const startHeap = process.memoryUsage().heapUsed;
  const start = performance.now();
  let sum = 0;
  for (let i = 0; i < loops; i++) sum += run();
  const ms = performance.now() - start;
  const heapDelta = process.memoryUsage().heapUsed - startHeap;
  await new Promise((resolve) => setImmediate(resolve));
  gc.push(...observer.takeRecords());
  observer.disconnect();
  if (sum !== loops * (project ? 10000 : 200))
    throw new Error("Unexpected operation result");
  return {
    operation,
    loops,
    meanMs: +(ms / loops).toFixed(6),
    heapDelta,
    gcCount: gc.length,
    gcMs: +gc.reduce((n, x) => n + x.duration, 0).toFixed(3),
  };
}

const result = process.argv[2]
  ? await isolated(process.argv[2])
  : {
      node: process.version,
      cpu: cpus()[0].model,
      diagnostics: diagnostics(),
      medianMs: [100, 500, 1000].map(measure),
    };
console.log(JSON.stringify(result, null, 2));
