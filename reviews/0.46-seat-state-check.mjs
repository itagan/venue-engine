import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as current from "../packages/venue-engine/dist/index.js";

assert.ok(
  process.argv[2] && globalThis.gc,
  "Usage: node --expose-gc reviews/0.46-seat-state-check.mjs <baseline-dist>/index.js",
);
const baseline = await import(pathToFileURL(resolve(process.argv[2])));
assert.notEqual(baseline, current, "Use a separate baseline build");

// Compare order as well as values, dirty keys, and version increments.
const stores = [baseline, current].map((api) => api.createSeatStateStore());
const mixedBatches = 1000;
let seed = 46;
const random = (n) =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
for (let i = 0; i < mixedBatches; i++) {
  const rows = Array.from({ length: random(90) }, () => [
    "s" + random(64),
    { flags: random(11) },
  ]);
  const kind = random(6);
  const patch = rows.map(([id, state]) => [id, random(3) ? state : null]);
  const results = stores.map((store) => {
    const dirty =
      kind === 0
        ? store.set(new Map(rows))
        : kind === 1
          ? store.set(Object.fromEntries(rows))
          : kind === 2
            ? store.patch(new Map(patch))
            : kind === 3
              ? store.clear()
              : store.patch(patch);
    return {
      version: store.version,
      dirty: [...dirty],
      entries: [...store.entries()],
    };
  });
  assert.deepEqual(results[0], results[1]);
}
const size = 50000;
const snapshot = new Map(
  Array.from({ length: size }, (_, i) => ["seat" + i, { flags: i }]),
);
const record = Object.fromEntries(snapshot);
const updates = new Map(
  Array.from(snapshot, ([id, { flags }]) => [id, { flags: flags + 1 }]),
);
const operations = {
  sameMap: (s) => s.set(snapshot),
  sameRecord: (s) => s.set(record),
  samePatch: (s) => s.patch(snapshot),
  changeAll: (s) => s.patch(updates),
  clear: (s) => s.clear(),
};
const metrics = {};
for (const [key, operation] of Object.entries(operations)) {
  const samples = [[], []];
  for (let round = 0; round < 14; round++) {
    for (const index of [round % 2, 1 - (round % 2)]) {
      const store = [baseline, current][index].createSeatStateStore(snapshot);
      globalThis.gc();
      const start = performance.now();
      const dirty = operation(store);
      const elapsed = performance.now() - start;
      assert.equal(dirty.size, key.startsWith("same") ? 0 : size);
      assert.equal(
        store.get("seat49999")?.flags,
        key === "clear" ? undefined : key === "changeAll" ? size : size - 1,
      );
      if (round >= 3) samples[index].push(elapsed);
    }
  }
  const [baselineMs, currentMs] = samples.map((a) =>
    Number(a.sort((a, b) => a - b)[5].toFixed(2)),
  );
  metrics[key] = { baselineMs, currentMs };
}
process.stdout.write(
  JSON.stringify({ mixedBatches, size, metrics }, null, 2) + "\n",
);
