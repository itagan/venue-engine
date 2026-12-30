// Size + relative-performance budgets. Run after `npm run build`.
//   node tests/budgets.mjs          check against reviews/budgets.json
//   node tests/budgets.mjs --details  show per-entry chunk sizes and remaining bytes
//   node tests/budgets.mjs --write  refresh baseline (review the diff before committing)
// Sizes: transitive gzip bytes per entry, geometry at baseline, others +4% over the reviewed baseline. Perf: median ms divided by a CPU
// calibration loop (machine-independent ratio), 3x tolerance, so it only catches real regressions.
import assert from "node:assert/strict";
import ts from "typescript";
import { basename, dirname, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import {
  createViewer,
  createSeatStateStore,
} from "../packages/venue-engine/dist/index.js";
import { solveAllocation } from "../packages/venue-seating/dist/index.js";

const pkg = JSON.parse(
  readFileSync("packages/venue-engine/package.json", "utf8"),
);
const sizes = {};
// Count a shared chunk once per entry, but read and compress it once per run.
// Include re-exports, side-effect imports and literal dynamic imports.
const chunks = new Map();
const breakdown = new Map();
function entryBytes(id, entry) {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    let chunk = chunks.get(file);
    if (!chunk) {
      const code = readFileSync(file, "utf8");
      const imports = ts
        .preProcessFile(code, true, true)
        .importedFiles.map(({ fileName }) => fileName)
        .filter((name) => name.startsWith("./") || name.startsWith("../"));
      chunk = { bytes: gzipSync(code).length, imports };
      chunks.set(file, chunk);
    }
    for (const name of chunk.imports) walk(resolve(dirname(file), name));
  };
  walk(entry);
  const parts = [...seen].map((file) => ({
    file: basename(file),
    bytes: chunks.get(file).bytes,
  }));
  breakdown.set(
    id,
    parts.sort((a, b) => b.bytes - a.bytes),
  );
  return parts.reduce((total, part) => total + part.bytes, 0);
}
for (const dir of ["venue-engine", "venue-three", "venue-seating"]) {
  const meta = JSON.parse(
    readFileSync("packages/" + dir + "/package.json", "utf8"),
  );
  for (const [key, entry] of Object.entries(meta.exports)) {
    const id = dir === "venue-engine" ? key : meta.name + key.slice(1);
    sizes[id] = entryBytes(id, resolve("packages", dir, entry.import));
  }
}
const median = (fn, n = 7) => {
  fn();
  return Array.from({ length: n }, () => {
    const t = performance.now();
    fn();
    return performance.now() - t;
  }).sort((a, b) => a - b)[n >> 1];
};
const calibration = median(() => {
  const a = Array.from(
    { length: 200000 },
    (_, i) => (i * 2654435761) % 1000003,
  );
  a.sort((x, y) => x - y);
});
const pos = { x: 0, y: 0, z: 0 };
const base = { floorId: "f", rotation: 0, position: pos };
const doc = (n) => ({
  schemaVersion: 1,
  id: "d",
  name: "b",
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
});
const d50k = doc(50000);
const store = createSeatStateStore();
const changes = d50k.seats.slice(0, 100).map((s) => [s.id, { colorKey: "a" }]);
const clear = changes.map(([id]) => [id, null]);
const N = 2000;
const request = {
  revision: "r",
  people: Array.from({ length: N }, (_, i) => "p" + i),
  seats: Array.from({ length: N }, (_, i) => "s" + i),
  candidates: Array.from({ length: N }, (_, i) =>
    [0, 1, 2].map((k) => ({
      personId: "p" + i,
      seatId: "s" + ((i + k) % N),
      cost: k,
    })),
  ).flat(),
};
const jobs = {
  createViewer50k: () => createViewer(d50k),
  patch100AndClear: () => {
    store.patch(changes);
    store.patch(clear);
  },
};
const perf = {};
for (const [k, fn] of Object.entries(jobs))
  perf[k] = +(median(fn) / calibration).toFixed(4);
const times = [];
for (let i = 0; i < 5; i++) {
  const t = performance.now();
  await solveAllocation(request);
  times.push(performance.now() - t);
}
perf.solve2000x3 = +(times.sort((a, b) => a - b)[2] / calibration).toFixed(4);

const file = "reviews/budgets.json";
const current = { version: pkg.version, sizes, perf };
if (process.argv.includes("--write")) {
  writeFileSync(file, JSON.stringify(current, null, 2) + "\n");
  console.log("budgets baseline written", current);
} else {
  const base = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(base.version, pkg.version, "budget baseline version drift");
  for (const field of ["sizes", "perf"]) {
    assert.deepEqual(
      Object.keys(base[field]).sort(),
      Object.keys(current[field]).sort(),
      field + " baseline keys changed",
    );
  }
  const errors = [];
  for (const [k, v] of Object.entries(sizes)) {
    const ceiling =
      k === "./geometry" ? base.sizes[k] : Math.floor(base.sizes[k] * 1.04);
    const remaining = ceiling - v;
    if (process.argv.includes("--details") || remaining < 0)
      console.log(k, { gzipBytes: v, remaining, chunks: breakdown.get(k) });
    if (remaining < 0) errors.push(`size ${k}: ${v} > ${ceiling}`);
  }
  for (const [k, v] of Object.entries(perf))
    if (v > base.perf[k] * 3)
      errors.push(`perf ${k}: ${v} > ${base.perf[k]} x3`);
  assert.deepEqual(errors, [], "budget regressions:\n" + errors.join("\n"));
  console.log("budgets ok", current);
}
