import assert from "node:assert/strict";
import {
  createRowBlock,
  createRoundTable,
  createRectTable,
  createStandingZone,
  createStage,
  createStageEntity,
  createStandingZoneEntity,
  createRoundTableEntity,
  createRectTableEntity,
} from "../packages/venue-seating/dist/index.js";

// Row block preset
const rows = createRowBlock({
  name: "Floor A",
  rows: 5,
  cols: 10,
  layout: "arc",
});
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
const rect = createRectTable({
  name: "Press-1",
  width: 120,
  depth: 60,
  seats: 6,
});
assert.equal(rect.block.kind, "table");
assert.equal(rect.block.tableShape, "rect");
assert.equal(rect.block.w, 120);
assert.equal(rect.block.h, 60);

// Standing zone preset
const standing = createStandingZone({
  name: "Pit",
  width: 200,
  depth: 100,
  capacity: 150,
});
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

// Metric VenueEntity presets
const stageEnt = createStageEntity({
  id: "stage-1",
  floorId: "f1",
  name: "Main Stage",
  width: 12,
  depth: 6,
});
assert.equal(stageEnt.kind, "stage");
assert.equal(stageEnt.appearance.symbol, "platform");
assert.equal(stageEnt.spatial.protected, true);

const standingEnt = createStandingZoneEntity({
  id: "pit-1",
  floorId: "f1",
  name: "Pit",
  width: 10,
  depth: 5,
  capacity: 120,
});
assert.equal(standingEnt.kind, "standing");
assert.equal(standingEnt.capacity, 120);
assert.equal(standingEnt.spatial.reserveFootprint, true);

const roundEnt = createRoundTableEntity({
  id: "rt-1",
  floorId: "f1",
  name: "Table 1",
  diameter: 1.8,
});
assert.equal(roundEnt.width, 1.8);
assert.equal(roundEnt.depth, 1.8);
assert.equal(roundEnt.appearance.tableShape, "circle");

const rectEnt = createRectTableEntity({
  id: "rect-1",
  floorId: "f1",
  name: "Head Table",
  width: 2.4,
  depth: 0.9,
});
assert.equal(rectEnt.appearance.tableShape, "rect");

console.log("seating-presets tests passed");
