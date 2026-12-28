// node --import tsx tests/visual-matrix.mjs <0.41.0 dist directory>
// CPU only. Exclude data generation, include the confirmed-ID resolver.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createSceneSync } from "@itagan/venue-engine/scene";
import { visualDelta } from "../examples/docs/visual-delta.ts";
const base = await import(pathToFileURL(resolve(process.argv[2], "scene.js")));
const results = [];
for (const n of [10000, 60000]) {
  const ids = Array.from({ length: n }, (_, i) => String(i));
  const initial = new Map(
    ids.map((id) => [
      id,
      { colorKey: "a", flags: 1, color: undefined, alpha: 0.75 },
    ]),
  );
  for (const count of [1, 100, n]) {
    const changed = ids.slice(0, count);
    const variants = ["b", "a"].map(
      (colorKey) =>
        new Map(
          changed.map((id) => [
            id,
            { colorKey, flags: 1, color: undefined, alpha: 0.75 },
          ]),
        ),
    );
    const snapshots = variants.map(
      (values) => new Map([...initial, ...values]),
    );
    const modes = ["priorPatch", "patch", "knownIds", "priorFull", "full"];
    const runs = modes.map((mode) => {
      const sync = (
        mode.startsWith("prior") ? base.createSceneSync : createSceneSync
      )({
        patchMarkers() {},
        patchSeatStates() {},
        setSeatStates() {},
        patchSeatOverlays() {},
      });
      sync.seatStates.update(initial);
      let source;
      const q = visualDelta(sync, {
        state: (id) => source.get(id),
        overlay: () => null,
      });
      const ms = [];
      // Odd counts alternate the final state. Amortize timer overhead for microsecond patches.
      const full = mode.toLowerCase().endsWith("full");
      const iterations = full || count === n ? 1 : count === 1 ? 2001 : 101;
      return {
        ms,
        sample(i) {
          const start = performance.now();
          for (let k = 0; k < iterations; k++) {
            source = variants[(i + k) % 2];
            if (mode === "knownIds") {
              for (const id of changed) q.mark(id);
              q.flush();
            } else if (full) sync.seatStates.update(snapshots[i % 2]);
            else sync.seatStates.patch(source);
          }
          const elapsed = (performance.now() - start) / iterations;
          if (i >= 4) ms.push(+elapsed.toFixed(7));
          if (i === 8)
            assert.deepEqual(sync.snapshot().seatStates, snapshots[0]);
        },
      };
    });
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < runs.length; j++)
        runs[(i + j) % runs.length].sample(i);
    results.push({
      n,
      count,
      ...Object.fromEntries(modes.map((mode, i) => [mode, runs[i].ms])),
    });
  }
}
console.log(JSON.stringify({ node: process.version, results }, null, 2));
