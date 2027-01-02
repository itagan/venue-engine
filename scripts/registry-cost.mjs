// Run after building. Supply a previous seating dist/index.js for paired samples.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import * as current from "../packages/venue-seating/dist/index.js";
const modules = process.argv[2]
  ? [await import(pathToFileURL(process.argv[2]).href), current]
  : [current];
const ids = Array.from({ length: 2000 }, (_, i) => String(i));
const base = {
  revision: "1",
  people: ids,
  seats: ids,
  candidates: ids.flatMap((personId, i) =>
    [0, 1, 2].map((cost) => ({
      personId,
      seatId: ids[(i + cost) % ids.length],
      cost,
    })),
  ),
};
const result = {
  revision: "1",
  assignments: ids.map((personId) => ({ personId, seatId: personId })),
  cost: 0,
  unassigned: [],
};
const blocks = ids.map((personId, i) => ({
  personIds: [personId],
  seatIds: [personId, ids[(i + 1) % ids.length], ids[(i + 2) % ids.length]],
  cost: 0,
}));
for (const [scenario, request, probes] of [
  ["standard", base, 1],
  ["four", base, 4],
  ["blocks", { ...base, candidates: [], candidateBlocks: blocks }, 1],
  [
    "nested",
    {
      ...base,
      candidates: base.candidates.map((c) => ({
        ...c,
        meta: { tags: ["seat"] },
      })),
    },
    1,
  ],
]) {
  const regs = modules.map((m) => {
    const reg = m.createSolverRegistry();
    for (let j = 1; j <= probes; j++)
      reg.register({
        id: String(j),
        supports: () => j === probes,
        solve: async () => result,
      });
    return reg;
  });
  const samples = regs.map(() => []);
  for (let i = 0; i < 13; i++) {
    const order = Array.from(regs.keys());
    if (i % 2) order.reverse();
    for (const k of order) {
      const start = performance.now();
      const actual = await regs[k].solve(request);
      const elapsed = performance.now() - start;
      assert.deepEqual(actual, result);
      if (i > 1) samples[k].push(elapsed);
    }
  }
  console.log(
    JSON.stringify({
      node: process.version,
      scenario,
      medianMs: samples.map((s) => s.toSorted((a, b) => a - b)[5]),
      samples,
    }),
  );
}
