import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkSightlines as current } from "../packages/venue-engine/dist/space.js";

const { checkSightlines: prior } = await import(
  pathToFileURL(resolve(process.argv[2], "space.js"))
);
const results = [];
for (const seats of [1000, 10000, 20000])
  for (const targets of [1, 3])
    for (const count of [8, 64]) {
      const volumes = Array.from({ length: count }, (_, i) => {
        const x = ((i * 31) % 101) - 50,
          z = ((i * 43) % 97) + 1;
        return {
          id: String(i),
          shape: {
            center: { x, z },
            height: 3,
            ...(i % 4 ? {} : { radius: 0.6 }),
            polygon: [
              { x: x - 1, z },
              { x: x + 1, z },
              { x: x + 1, z: z + 1 },
              { x: x - 1, z: z + 1 },
            ],
          },
        };
      });
      const lines = Array.from({ length: seats * targets }, (_, i) => ({
        id: String(i),
        from: {
          x: ((i % seats) % 100) - 50,
          y: 1.6,
          z: 1 + (Math.floor((i % seats) / 100) * 10000) / seats,
        },
        to: { x: [0, -10, 10][Math.floor(i / seats)], y: 2, z: 0 },
      }));
      const expected = prior(volumes, lines);
      assert.deepEqual(current(volumes, lines), expected);
      const sample = (fn) => {
        const start = performance.now();
        const hits = fn(volumes, lines);
        const ms = performance.now() - start;
        assert.equal(hits.length, expected.length);
        return +ms.toFixed(3);
      };
      // Record first timed calls separately from repeated hot queries.
      const first = [sample(prior), sample(current)];
      for (let i = 0; i < 5; i++) {
        sample(prior);
        sample(current);
      }
      const before = [],
        after = [];
      for (let i = 0; i < 5; i++) {
        if (i % 2) after.push(sample(current));
        before.push(sample(prior));
        if (!(i % 2)) after.push(sample(current));
      }
      const median = (a) => [...a].sort((a, b) => a - b)[2];
      results.push({
        seats,
        targets,
        count,
        hits: expected.length,
        first,
        before,
        after,
        changePct: +((median(after) / median(before) - 1) * 100).toFixed(1),
      });
    }
console.log(
  JSON.stringify(
    {
      node: process.version,
      peakRssKiB: process.resourceUsage().maxRSS,
      results,
    },
    null,
    2,
  ),
);
