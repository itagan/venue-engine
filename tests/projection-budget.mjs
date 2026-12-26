// Run against built packages. Alternate fresh processes to avoid warmed-cache bias.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { block, createPlanProjection } from "@itagan/venue-engine/core";
import {
  toVenueDocument,
  syncVenueDocumentFromPlan,
} from "@itagan/venue-engine";
const mode = process.argv[2];
if (!mode) {
  const samples = { checked: [], owned: [] };
  for (let i = 0; i < 5; i++) {
    const order = Object.keys(samples);
    if (i % 2) order.reverse();
    for (const key of order)
      samples[key].push(
        Number(
          execFileSync(process.execPath, [fileURLToPath(import.meta.url), key]),
        ),
      );
  }
  console.log(samples);
  assert.ok(
    samples.owned.sort((a, b) => a - b)[2] <= 0.6,
    "single-block projection exceeded 0.6ms",
  );
} else {
  const blocks = Array.from({ length: 1000 }, (_, i) =>
    block("rows", "A", i * 300, 0, "a", {
      id: "b" + i,
      rows: 1,
      cols: 10,
      seatNamespace: "s" + i,
    }),
  );
  const plan = {
    id: "p",
    name: "P",
    version: 1,
    metersPerUnit: 1,
    bands: [{ id: "a", name: "A", color: "#abcdef" }],
    areas: [{ id: "f", name: "F", elevation: 0, blocks }],
  };
  const p = createPlanProjection(plan);
  let doc = mode === "owned" ? p.document : toVenueDocument(plan);
  const initial = doc;
  const b = blocks[500];
  let revision = 0;
  function step() {
    b.x++;
    doc =
      mode === "owned"
        ? p.replace(doc, [b])
        : syncVenueDocumentFromPlan(doc, plan, {
            baseRevision: revision,
            revision: ++revision,
            documentId: "p",
            blockIds: [b.id],
          });
  }
  for (let i = 0; i < 10; i++) step();
  const n = mode === "owned" ? 500 : 25;
  const start = performance.now();
  for (let i = 0; i < n; i++) step();
  const elapsed = (performance.now() - start) / n;
  assert.equal(
    doc.entities.filter((e, i) => e === initial.entities[i]).length,
    999,
  );
  assert.equal(doc.seats.filter((e, i) => e === initial.seats[i]).length, 9990);
  assert.deepEqual(doc, toVenueDocument(plan));
  console.log(elapsed);
}
