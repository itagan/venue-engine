// Same-process CPU benchmark. Never use as device or frame-time evidence.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const { createSeatStateStore, createVisualFeed, createSceneSync } =
  await import(
    pathToFileURL(
      resolve(process.argv[2] ?? "packages/venue-engine/dist", "scene.js"),
    ).href
  );
const rows = [];
for (const seats of [10000, 60000]) {
  const entries = Array.from({ length: seats }, (_, i) => [
    String(i),
    { flags: 0 },
  ]);
  for (const count of [1, 100, seats]) {
    const inputs = [1, 2].map((flags) =>
      entries.slice(0, count).map(([id]) => [id, { flags }]),
    );
    for (const path of ["feed", "sync"]) {
      const store = createSeatStateStore();
      const target = {
        setSeatStates: store.set,
        patchSeatStates: store.patch,
        patchMarkers() {},
      };
      const feed = createVisualFeed("a", target);
      const sync = createSceneSync(target);
      if (path === "feed")
        feed.push({ scope: "a", revision: 0, changes: entries }, true);
      else sync.update({ seatStates: new Map(entries) });
      let revision = 0;
      const iterations = count === seats ? 1 : count === 1 ? 1000 : 50;
      const samples = [];
      for (let i = 0; i < 12; i++) {
        const start = performance.now();
        for (let j = 0; j < iterations; j++) {
          const changes = inputs[revision++ % 2];
          if (path === "feed")
            feed.push({ scope: "a", revision, changes }, count === seats);
          else if (count === seats)
            sync.update({ seatStates: new Map(changes) });
          else sync.patch({ seatStates: changes });
        }
        const ms = (performance.now() - start) / iterations;
        if (i >= 3) samples.push(ms);
        assert.equal(store.get("0").flags, revision % 2 ? 1 : 2);
        assert.equal(store.version, revision + 1);
      }
      rows.push({
        seats,
        count,
        path,
        medianMs: samples.sort((a, b) => a - b)[4],
      });
    }
  }
}
process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
