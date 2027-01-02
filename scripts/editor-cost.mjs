// Run after npm run build. Report trends separately from release budgets.
import assert from "node:assert/strict";
import { identityError } from "@itagan/venue-engine";
import { createEditor } from "@itagan/venue-engine/core";
import { block } from "@itagan/venue-engine/layout";

const rounds = 11;
const modes = process.argv.includes("--all")
  ? ["auto", "custom"]
  : process.argv.includes("--custom-ids")
    ? ["custom"]
    : ["auto"];
for (const mode of modes)
  for (const count of [100, 1000]) {
    const blocks = Array.from({ length: count }, (_, i) => {
      const b = block("rows", "R" + i, i * 240, 0, "a", { rows: 10, cols: 10 });
      if (mode === "custom") {
        b.seatIds = { "0-0": `custom-${i}-0-0` };
      }
      return b;
    });
    const plan = {
      version: 1,
      id: "cost",
      name: "Hall",
      metersPerUnit: 0.03,
      bands: [{ id: "a", name: "A", color: "#123456" }],
      areas: [{ id: "f", name: "Floor", elevation: 0, blocks }],
    };
    const ed = createEditor(plan);
    const samples = [];
    for (let i = 0; i < rounds + 2; i++) {
      const x = i + 1;
      const start = performance.now();
      ed.execute(
        [{ op: "pose", blockId: blocks[0].id, value: { x } }],
        ed.editBase,
      );
      const committed = performance.now();
      const dirty = ed.dirty.value;
      const read = performance.now();
      const tx = ed.beginTransaction();
      tx.preview(() => {
        ed.area.value.blocks[0].x = -x;
      });
      const previewed = performance.now();
      tx.cancel();
      const cancelled = performance.now();
      // Independent identity scan, not a timing breakdown of execute().
      const error = identityError(ed.plan.value);
      const checked = performance.now();
      assert.equal(error, undefined);
      assert.ok(dirty);
      assert.equal(ed.area.value.blocks[0].x, x);
      assert.equal(ed.past.value.length, i + 1);
      if (i >= 2)
        samples.push({
          execute: committed - start,
          dirty: read - committed,
          beginPreview: previewed - read,
          cancel: cancelled - previewed,
          identity: checked - cancelled,
        });
    }
    const medianMs = Object.fromEntries(
      Object.keys(samples[0]).map((k) => [
        k,
        Number(
          samples
            .map((s) => s[k])
            .sort((a, b) => a - b)
            .at(Math.floor(rounds / 2))
            .toFixed(3),
        ),
      ]),
    );
    console.log(
      JSON.stringify({
        node: process.version,
        mode,
        count,
        seats: count * 100,
        rounds,
        medianMs,
        historyUnits: ed.past.value.reduce((n, s) => n + s.length, 0),
        samples,
      }),
    );
    ed.destroy();
  }
