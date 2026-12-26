// Run after npm run build. Synthetic, deterministic identity and cost fixtures.
import assert from "node:assert/strict";
import { block, createEditor } from "@itagan/venue-engine/core";
import {
  syncVenueDocumentFromPlan,
  toVenueDocument,
} from "@itagan/venue-engine";
import { solveAllocation } from "@itagan/venue-seating";

function project(count, mixed) {
  const blocks = Array.from({ length: count }, (_, i) => {
    const kind = mixed ? ["rows", "table", "stage", "text"][i % 4] : "rows";
    const b = block(
      kind,
      "B" + i,
      (i % 20) * 300,
      Math.floor(i / 20) * 260,
      "a",
      { id: "B" + i, seatNamespace: "S" + i, rows: 1, cols: 10 },
    );
    if (kind === "rows") {
      b.seatIds = {};
      for (let c = 0; c < 10; c++) {
        const key = "0-" + c;
        b.seatIds[key] = "slot-" + i + "-" + c;
        if ((10 * i + c) % 4 === 0) b.overrides[key] = { accessible: true };
      }
    }
    return b;
  });
  const plan = {
    id: "hall",
    name: "Hall",
    version: 1,
    metersPerUnit: 0.05,
    bands: [{ id: "a", name: "A", color: "#456789" }],
    areas: [0, 1].map((i) => ({
      id: "F" + i,
      name: "Floor " + i,
      elevation: i * 4,
      blocks: blocks.slice((count * i) / 2, (count * (i + 1)) / 2),
    })),
  };
  const doc = toVenueDocument(plan);
  const editor = createEditor(plan);
  const parse = JSON.parse;
  let parsedBytes = 0;
  // Instrument this synchronous command only, restoring the runtime even on failure.
  JSON.parse = (text, reviver) => {
    parsedBytes += Buffer.byteLength(text);
    return parse(text, reviver);
  };
  const start = performance.now();
  let change;
  try {
    change = editor.execute(
      [{ op: "pose", blockId: "B0", value: { x: 23 } }],
      0,
    );
  } finally {
    JSON.parse = parse;
  }
  const editMs = performance.now() - start;
  assert.deepEqual(change.blockIds, ["B0"]);
  assert.equal(editor.plan.value.areas[0].blocks[0].x, 23);
  const t = performance.now();
  const next = syncVenueDocumentFromPlan(doc, editor.plan.value, change);
  const syncMs = performance.now() - t;
  assert.deepEqual(next, toVenueDocument(editor.plan.value));
  editor.destroy();
  const reused = next.entities.filter((e, i) => e === doc.entities[i]).length;
  assert.equal(reused, count - 1);
  assert.equal(
    next.seats.filter((s, i) => s === doc.seats[i]).length,
    doc.seats.length - 10,
  );
  return {
    count,
    mixed,
    floors: 2,
    seats: doc.seats.length,
    bytes: Buffer.byteLength(JSON.stringify(plan)),
    parsedBytes,
    reused,
    editMs,
    syncMs,
  };
}
async function solve(n, total, width) {
  const seats = Array.from({ length: total }, (_, i) => "s" + i);
  const people = Array.from({ length: n }, (_, i) => "p" + i);
  const candidates = people.flatMap((personId, i) =>
    Array.from({ length: width }, (_, k) => ({
      personId,
      seatId: seats[(i + k) % total],
      cost: k,
    })),
  );
  const t = performance.now();
  const result = await solveAllocation(
    { revision: "rc1", people, seats, candidates },
    { timeoutMs: 5000 },
  );
  const elapsedMs = performance.now() - t;
  assert.equal(result.assignments.length, n);
  assert.equal(new Set(result.assignments.map((a) => a.seatId)).size, n);
  assert.equal(result.cost, 0);
  return {
    n,
    total,
    width,
    edges: candidates.length,
    assigned: result.assignments.length,
    cost: result.cost,
    elapsedMs,
  };
}
const projection = [project(200, true), project(1000, false)];
const allocation = [];
for (const [n, total] of [
  [2000, 2000],
  [5000, 5500],
  [10000, 11000],
])
  for (const width of [3, 24]) allocation.push(await solve(n, total, width));
console.log(JSON.stringify({ projection, allocation }, null, 2));
