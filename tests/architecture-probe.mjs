// Run after npm run build. Diagnostic only, no machine-specific thresholds.
import { build } from "vite";
import { gzipSync } from "node:zlib";
import {
  createViewer,
  createSeatStateStore,
  validateVenueDocument,
  summarizeVenueEntities,
  findStandingOverlaps,
} from "@itagan/venue-engine";

console.log(process.version, process.platform, process.arch);
for (const [path, name] of [
  ["", "seatId"],
  ["", "createViewer"],
  ["", "toVenueDocument"],
  ["/geometry", "pointDistance"],
  ["/viewer", "createPixiViewer"],
  ["/objects", "mountObjectEditor"],
  ["/editor", "VenueEditor"],
]) {
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    plugins: [
      {
        name: "consumer",
        resolveId(id) {
          if (id === "probe") return id;
        },
        load(id) {
          if (id === "probe")
            return `import { ${name} } from "@itagan/venue-engine${path}"; globalThis.probe = ${name}`;
        },
      },
    ],
    build: {
      write: false,
      rollupOptions: { input: "probe", external: ["pixi.js"] },
    },
  });
  const chunks = output.filter((x) => x.type === "chunk");
  console.log(
    name,
    chunks.reduce((n, x) => n + gzipSync(x.code).length, 0),
    "gzip bytes",
    chunks.flatMap((x) => x.imports),
  );
}

function fixture(n) {
  const position = { x: 0, y: 0, z: 0 };
  const base = { floorId: "f", rotation: 0, position };
  return {
    schemaVersion: 1,
    id: "d",
    name: "probe",
    coordinates: {
      unit: "m",
      plane: "XZ",
      up: "Y",
      rotation: "clockwise-degrees",
    },
    floors: [{ id: "f", name: "F", elevation: 0 }],
    entities: [
      {
        ...base,
        id: "r",
        kind: "rows",
        name: "R",
        width: 200,
        depth: 1000,
        height: 1,
      },
    ],
    seats: Array.from({ length: n }, (_, i) => ({
      ...base,
      id: String(i),
      entityId: "r",
      position: { x: i % 100, y: 0, z: Math.floor(i / 100) },
      rowLabel: String(Math.floor(i / 100)),
      seatLabel: String(i % 100),
      accessible: false,
      companion: false,
      aisleBefore: false,
    })),
  };
}
function median(fn) {
  fn();
  return Array.from({ length: 9 }, () => {
    const start = performance.now();
    fn();
    return performance.now() - start;
  })
    .sort((a, b) => a - b)[4]
    .toFixed(3);
}
for (const n of [10000, 50000, 100000]) {
  const doc = fixture(n);
  const store = createSeatStateStore();
  const changes = doc.seats.slice(0, 100).map((s) => [s.id, { colorKey: "a" }]);
  const clear = changes.map(([id]) => [id, null]);
  console.log(n, "median ms", {
    createViewer: median(() => createViewer(doc)),
    patch100AndClear: median(() => {
      store.patch(changes);
      store.patch(clear);
    }),
  });
}
const doc = fixture(1);
doc.entities.push({
  ...doc.entities[0],
  id: "z",
  kind: "standing",
  rotation: 90,
  width: 10,
  depth: 2,
  capacity: 10,
});
for (const [x, z] of [
  [0, 4],
  [4, 0],
]) {
  doc.seats[0].position = { x, y: 0, z };
  console.log({
    x,
    z,
    expected: x === 0,
    detected: !!findStandingOverlaps(doc).length,
  });
}
delete doc.entities[1].capacity;
console.log("missing capacity", validateVenueDocument(doc));
try {
  summarizeVenueEntities(doc);
} catch (error) {
  console.log(error.message);
}
doc.entities[1].capacity = 10;
doc.presentation = { metersPerUnit: 0, palette: [] };
console.log("zero scale validation", validateVenueDocument(doc));
const { solveAllocation } = await import("@itagan/venue-engine/seating");
for (const n of [100, 1000, 10000]) {
  const people = Array.from({ length: n }, (_, i) => String(i));
  const candidates = people.flatMap((personId, i) =>
    [0, 1, 2].map((cost) => ({
      personId,
      seatId: people[(i + cost) % n],
      cost,
    })),
  );
  const start = performance.now();
  const result = await solveAllocation({
    people,
    seats: people,
    revision: "1",
    candidates,
  });
  console.log(
    "independent minima",
    n,
    result.assignments.length,
    result.cost,
    (performance.now() - start).toFixed(2),
    "ms",
  );
}
// Every pair competes for one preferred seat. Unlike the independent fixture,
// this exercises reassignment and the priority objective.
for (const n of [100, 1000]) {
  const people = Array.from({ length: n }, (_, i) => String(i));
  const candidates = people.flatMap((personId, i) =>
    [0, 1].map((cost) => ({
      personId,
      seatId: people[i - (i % 2) + cost],
      cost,
    })),
  );
  const start = performance.now();
  const preview = await solveAllocation({
    people,
    seats: people,
    candidates,
    revision: "1",
    priority: [people[1]],
  });
  if (preview.assignments.length !== n || preview.cost !== n / 2)
    throw Error("配对结果不符");
  console.log(
    "competing pairs",
    n,
    preview.cost,
    (performance.now() - start).toFixed(2),
    "ms",
  );
}
