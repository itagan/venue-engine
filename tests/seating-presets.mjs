import assert from "node:assert/strict";
import {
  createRowBlock,
  createRoundTable,
  createRectTable,
  createStandingZone,
  createStage,
} from "../packages/venue-seating/dist/index.js";

// Row block preset
const rows = createRowBlock({ name: "Floor A", rows: 5, cols: 10, layout: "arc" });
assert.equal(rows.block.kind, "rows");
assert.equal(rows.block.name, "Floor A");
assert.equal(rows.block.layout, "arc");
assert.equal(rows.block.curve, 24);
assert.equal(rows.spatial.occupiesSpace, true);
assert.equal(rows.spatial.blocksSight, false);
assert.equal(rows.spatial.pickable, true);

// Round table preset
const round = createRoundTable({ name: "VIP-1", diameter: 64, seats: 8 });
assert.equal(round.block.kind, "table");
assert.equal(round.block.tableShape, "circle");
assert.equal(round.block.w, 64);
assert.equal(round.block.h, 64);
assert.equal(round.block.capacity, 8);

// Rectangular table preset
const rect = createRectTable({ name: "Press-1", width: 120, depth: 60, seats: 6 });
assert.equal(rect.block.kind, "table");
assert.equal(rect.block.tableShape, "rect");
assert.equal(rect.block.w, 120);
assert.equal(rect.block.h, 60);

// Standing zone preset
const standing = createStandingZone({ name: "Pit", width: 200, depth: 100, capacity: 150 });
assert.equal(standing.block.kind, "standing");
assert.equal(standing.block.capacity, 150);
assert.equal(standing.spatial.occupiesSpace, false);
assert.equal(standing.spatial.reserveFootprint, true);
assert.equal(standing.spatial.blocksSight, false);

// Stage preset
const stage = createStage({ name: "Main Stage", width: 240, depth: 80 });
assert.equal(stage.block.kind, "stage");
assert.equal(stage.block.name, "Main Stage");
assert.equal(stage.spatial.occupiesSpace, true);
assert.equal(stage.spatial.protected, true);
assert.equal(stage.spatial.blocksSight, false);

console.log("seating-presets tests passed");
