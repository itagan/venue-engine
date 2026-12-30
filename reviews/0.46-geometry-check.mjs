import assert from "node:assert/strict";
import * as next from "../packages/venue-engine/dist/geometry.js";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
// Pass the geometry.js from a separate, complete baseline dist directory.
assert.ok(
  process.argv[2],
  "Usage: node reviews/0.46-geometry-check.mjs <baseline-dist>/geometry.js",
);
const old = await import(pathToFileURL(resolve(process.argv[2])));
assert.notEqual(old, next, "Use a separate baseline build");
let seed = 46;
const rand = (n) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
const box = () => {
  const minX = (rand(1000) - 500) / 4,
    minY = (rand(1000) - 500) / 4;
  return { minX, minY, maxX: minX + rand(120) / 4, maxY: minY + rand(120) / 4 };
};
// Deterministic cases on both sides of the 32-element grid threshold.
for (let k = 0; k < 30; k++) {
  const data = Array.from(
    { length: [0, 8, 32, 33, 80, 250][k % 6] },
    (_, i) => ({ bounds: box(), value: i, id: String(i) }),
  );
  const cell = [1, 8, 20, 256][k % 4];
  const a = old.createAlignmentIndex(data, cell),
    b = next.createAlignmentIndex(data, cell);
  const c = old.createSpatialIndex(data, cell),
    d = next.createSpatialIndex(data, cell);
  for (let j = 0; j < 500; j++) {
    const bounds = box(),
      { minX: x, minY: y } = bounds;
    assert.deepEqual(c.queryPoint(x, y), d.queryPoint(x, y));
    assert.deepEqual(c.queryRect(bounds), d.queryRect(bounds));
    const options = {
      bounds: j % 2 ? box() : undefined,
      gridStep: [0, 0.25, 1][j % 3],
      snap: j % 4 !== 0,
      snapTolerance: rand(25) / 4,
      displayTolerance: rand(14) / 10,
      excludeIds: new Set(["1", "5"]),
    };
    const dx = (rand(100) - 50) / 7,
      dy = (rand(100) - 50) / 8;
    assert.deepEqual(
      old.snapBoxTranslation(bounds, dx, dy, a, options),
      next.snapBoxTranslation(bounds, dx, dy, b, options),
    );
    assert.deepEqual(
      old.snapPointToGuides(x, y, a, options),
      next.snapPointToGuides(x, y, b, options),
    );
  }
}

// Compare identity rather than coordinates: overlapping seats can differ in ID.
const beforeHit = old.createSeatLookup(),
  afterHit = next.createSeatLookup();
let hitCases = 0;
for (const length of [0, 32, 499, 500, 1200]) {
  const shape = {
    list: Array.from({ length }, (_, id) => ({
      id,
      x: rand(500) - 250,
      y: rand(501) - 250,
      angle: [0, 30, 90, -45, 123][id % 5],
    })),
  };
  for (let i = 0; i < 1000; i++) {
    const point = { x: rand(551) - 275, y: rand(550) - 275 };
    const half = [3, 9, 16, 30, 257][i % 5];
    for (const circle of [true, false])
      for (const nearest of [true, false]) {
        assert.equal(
          afterHit(shape, point, half, circle, nearest),
          beforeHit(shape, point, half, circle, nearest),
        );
        hitCases++;
      }
  }
}
for (let i = 0; i < 1000; i++) {
  const polygon = Array.from({ length: 8 }, () => ({
    x: (rand(100) - 50) / 100,
    y: (rand(101) - 50) / 100,
  }));
  const item = {
    w: rand(1000),
    h: rand(750),
    mirrored: i % 2 === 0,
    polygon,
    holes: [polygon.slice(0, 4), polygon.slice(4)],
  };
  assert.deepEqual(next.polygonPoints(item), old.polygonPoints(item));
  assert.deepEqual(next.polygonHolePoints(item), old.polygonHolePoints(item));
}
// An exact right endpoint may be absent from the old minor ticks because
// of accumulated floating point error. No other difference is expected.
let recoveredEndpoints = 0;
for (let i = 0; i < 5000; i++) {
  const start = (((i * 7) % 511) - 260) / 13;
  const end = start + 1 + (i % 351) / 10;
  const scale = [0.01, 0.23, 1, 2, 10, 80, 240, 420, 500, 1000][i % 10];
  const before = old.rulerTicks(start, end, scale);
  const after = next.rulerTicks(start, end, scale);
  if (after.length === before.length + 1) {
    const extra = after.pop();
    assert.ok(!extra.major && Math.abs(extra.value - end) < 1e-9);
    recoveredEndpoints++;
  }
  // Signed zero is the same ruler position. Compare the actual label too.
  assert.equal(after.length, before.length);
  assert.ok(
    after.every(
      (tick, j) =>
        tick.value === before[j].value &&
        tick.label === before[j].label &&
        tick.major === before[j].major,
    ),
  );
}

const data = Array.from({ length: 10000 }, (_, i) => {
  const x = (i % 100) * 20,
    y = Math.floor(i / 100) * 20;
  return {
    id: String(i),
    bounds: { minX: x, maxX: x + 16, minY: y, maxY: y + 16 },
    value: i,
  };
});
// Alternate builds after warm-up. Report medians per batch, never a timing gate.
function workload(api) {
  const spatial = api.createSpatialIndex(data, 32);
  const alignment = api.createAlignmentIndex(data, 8);
  return {
    build: () => api.createSpatialIndex(data, 32).size,
    point: (i) => spatial.queryPoint(i % 1999, (i * 7) % 1999).length,
    rect: (i) =>
      spatial.queryRect({
        minX: i % 1800,
        minY: (i * 7) % 1800,
        maxX: (i % 1800) + 104,
        maxY: ((i * 7) % 1800) + 104,
      }).length,
    axis: (i) =>
      alignment.queryAxisWindow("x", i % 1999, (i % 1999) + 18).length,
    snap: (i) =>
      api.snapPointToGuides(
        (i % 1999) + 0.05,
        ((i * 73) % 1999) + 0.15,
        alignment,
      ).guides.length,
  };
}
const jobs = [workload(old), workload(next)];
const counts = { build: 10, point: 50000, rect: 3000, axis: 3000, snap: 1000 };
const metrics = {};
for (const [name, count] of Object.entries(counts)) {
  const times = [[], []];
  for (let run = 0; run < 10; run++) {
    const sums = [];
    for (const side of run % 2 ? [1, 0] : [0, 1]) {
      const job = jobs[side][name];
      let sum = 0;
      const start = performance.now();
      for (let i = 0; i < count; i++) sum += job(i);
      if (run) times[side].push(performance.now() - start);
      sums.push(sum);
    }
    assert.equal(sums[0], sums[1], name);
  }
  const [baselineMs, currentMs] = times.map(
    (samples) => +samples.sort((a, b) => a - b)[4].toFixed(2),
  );
  metrics[name] = { count, baselineMs, currentMs };
}
process.stdout.write(
  JSON.stringify(
    {
      matchedCases: 60000,
      hitCases,
      polygonCases: 1000,
      rulerCases: 5000,
      recoveredEndpoints,
      metrics,
    },
    null,
    2,
  ) + "\n",
);
