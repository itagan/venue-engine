import { sample } from "./fixtures.ts";
import assert from "node:assert/strict";
import {
  block,
  seats,
  createSeatStateStore,
  createSpatialIndex,
} from "@itagan/venue-model";
import {
  splitRows,
  mergeGrids,
  mergeCurved,
  createEditor,
  validate,
} from "@itagan/venue-core";
const ids = (b) =>
  seats(b)
    .map((s) => s.id)
    .sort();
for (const layout of ["linear", "arc", "fan"]) {
  const b = block("rows", "左区", 0, 0, "0", {
    layout,
    rows: 3,
    cols: 6,
    curve: layout === "arc" ? 12 : 0,
  });
  delete b.seatNamespace;
  b.overrides["0-4"] = { removed: true };
  const old = ids(b);
  const [left, right] = JSON.parse(JSON.stringify(splitRows(b, 3)));
  assert.deepEqual([...ids(left), ...ids(right)].sort(), old);
  const merged =
    layout === "linear" ? mergeGrids(left, right) : mergeCurved(left, right);
  assert.deepEqual(ids(merged), old);
  delete merged.overrides["0-4"]?.removed;
  assert.ok(ids(merged).includes(b.id + "/0-4"));
  left.cols++;
  assert.equal(ids(left).filter((id) => ids(right).includes(id)).length, 0);
}
import { identityError, toVenueDocument, world } from "@itagan/venue-model";
import { createViewer } from "@itagan/venue-model/viewer";
const inventory = (plan) =>
  plan.areas.flatMap((a) => a.blocks.flatMap((b) => seats(b)));
const plan = sample();
const row = block("rows", "东看台", 10, -10, "0", {
  cols: 5,
  rows: 2,
  z: 2,
  rise: 0.5,
  rotation: 90,
});
plan.areas[0].blocks = [row];
plan.areas[0].elevation = 4;
plan.metersPerUnit = 0.1;
const doc = toVenueDocument(plan);
const first = doc.seats[0],
  last = doc.seats[9];
const pos = world(row, seats(row)[9]);
assert.deepEqual(last.position, { x: pos.x * 0.1, y: 6.5, z: pos.y * 0.1 });
assert.ok(!("band" in first));
assert.equal(first.id, inventory(plan)[0].id);
const ed = createEditor(plan);
ed.edit(() => (ed.area.value.blocks = splitRows(ed.area.value.blocks[0], 2)));
const split = ed.exportPlan();
assert.deepEqual(
  inventory(split)
    .map((s) => s.id)
    .sort(),
  inventory(plan)
    .map((s) => s.id)
    .sort(),
);
ed.undo();
assert.deepEqual(ids(ed.area.value.blocks[0]), ids(row));
ed.redo();
assert.deepEqual(ed.exportPlan(), split);
ed.select([ed.area.value.blocks[1].id]);
ed.duplicate(true);
ed.newArea(true);
assert.equal(identityError(ed.exportPlan()), undefined);
const bad = ed.exportPlan();
bad.areas[0].blocks[0].seatIds["0-0"] = last.id;
assert.match(validate(bad), /座位 ID/);
assert.throws(() => toVenueDocument(bad), /座位 ID/);
assert.throws(() => toVenueDocument({ ...plan, metersPerUnit: 0 }), VenueError);
const viewer = createViewer(doc);
const id = first.id;
first.position.x = 999;
assert.notEqual(viewer.getSeat(id).position.x, 999);
let changed = 0;
const off = viewer.onChange(() => changed++);
viewer.select([id, id]);
assert.throws(() => viewer.select([id, "missing"]), VenueError);
assert.deepEqual(viewer.selection, [id]);
const other = doc.seats.at(-1);
assert.deepEqual(viewer.focusSeat(other.id), other.position);
assert.equal(viewer.floorId, other.floorId);
off();
viewer.select([]);
assert.equal(changed, 2);
assert.equal(viewer.edit, undefined);
assert.throws(
  () => createViewer({ ...doc, seats: [first, first] }),
  VenueError,
);
viewer.destroy();
ed.destroy();
console.log(
  "Stable IDs, legacy slots, splits, copy, undo, projections and isolated viewer passed",
);

import { projectDocument } from "../packages/venue-renderer/src/project.ts";
import {
  polygonPoints,
  createSeatLookup,
  VenueError,
} from "@itagan/venue-geometry";
import { geometry, buildStands } from "@itagan/venue-placement";

const preview = sample();
preview.metersPerUnit = 0.042;
const fan = block("rows", "扇区", 0, 0, "1", {
  layout: "fan",
  rows: 3,
  cols: 7,
  fanAngle: 35,
  mirrored: true,
});
const polygon = [
  { x: -0.5, y: -0.5 },
  { x: 0.5, y: -0.5 },
  { x: 0, y: 0.5 },
];
const shapes = [
  ...buildStands(fan, { x: 51, y: 19 }, [42, 77], []),
  block("standing", "Standing", 80, -10, "0", {
    mirrored: true,
    rotation: 37,
    polygon,
    capacity: 456,
  }),
  block("table", "桌位", -80, 12, "1", { tableShape: "rect", rotation: 110 }),
  block("rows", "自由排", 20, 40, "1", {
    rotation: 23,
    rows: 3,
    mirrored: true,
    overrides: {
      "0-0": { removed: true },
      "0-1": {
        band: "0",
        note: "sensitive",
        rowLabel: "甲",
        offset: { x: 2, y: 1 },
      },
    },
  }),
];
preview.areas[0].blocks.push(...shapes);
const snapshot = JSON.parse(JSON.stringify(toVenueDocument(preview)));
assert.ok(!JSON.stringify(snapshot).includes("sensitive"));
const projection = projectDocument(snapshot),
  lookup = createSeatLookup();
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " vs " + b);
for (const area of preview.areas) {
  const layer = projection.floors.get(area.id);
  assert.deepEqual(
    layer.map((s) => s.b.id),
    area.blocks.map((b) => b.id),
  );
  for (const [i, b] of area.blocks.entries()) {
    const original = geometry(b),
      copy = layer[i];
    for (const key of ["w", "h", "cy"]) close(copy[key], original[key]);
    if (b.kind === "standing") assert.equal(copy.b.capacity, b.capacity);
    if (b.layout === "fan") assert.ok(copy.joined);
    polygonPoints(b)?.forEach((p, k) => {
      const q = polygonPoints(copy.b)[k];
      close(q.x, p.x);
      close(q.y, p.y);
    });
    assert.equal(copy.list.length, original.list.length);
    original.list.forEach((s, k) => {
      const q = copy.list[k];
      close(q.x, s.x);
      close(q.y, s.y);
      close(q.angle, s.angle);
      assert.equal(q.id, s.id);
      assert.equal(q.band, s.band);
      assert.equal(q.num, String(s.num));
      assert.equal(q.autoRow, s.autoRow);
      assert.equal(!!q.note, !!s.note);
      assert.equal(lookup(copy, q)?.id, lookup(original, s)?.id);
    });
  }
}
assert.throws(
  () =>
    projectDocument({
      ...snapshot,
      presentation: { metersPerUnit: 0, palette: [] },
    }),
  VenueError,
);
assert.throws(
  () =>
    createViewer({
      ...snapshot,
      entities: [{ ...snapshot.entities[0], rotation: NaN }],
    }),
  VenueError,
);
console.log(
  "Document independently preserves geometry, labels, zones, seat picking and joined stands",
);

// SeatStateStore incremental dirty-ID tracking
{
  const store = createSeatStateStore({ s1: { colorKey: "sold" } });
  assert.equal(store.version, 1);
  assert.deepEqual([...store.patch([["s1", { colorKey: "sold" }]])], []);
  assert.equal(store.version, 1);
  const d1 = store.patch([
    ["s1", { colorKey: "held" }],
    ["s2", { colorKey: "sold" }],
  ]);
  assert.deepEqual([...d1].sort(), ["s1", "s2"]);
  assert.equal(store.version, 2);
  const d2 = store.patch([["s1", null]]);
  assert.deepEqual([...d2], ["s1"]);
  assert.equal(store.get("s1"), undefined);
  assert.equal(store.clear().size, 1);
  assert.equal(store.version, 4);
}

// SpatialIndex grid lookup parity (100 items triggers grid path)
{
  const items = Array.from({ length: 100 }, (_, i) => {
    const x = (i % 10) * 100;
    const y = Math.floor(i / 10) * 100;
    return {
      bounds: { minX: x, minY: y, maxX: x + 50, maxY: y + 50 },
      value: i,
    };
  });
  const index = createSpatialIndex(items, 128);
  assert.deepEqual(index.queryPoint(25, 25), [0]);
  assert.deepEqual(index.queryPoint(525, 325), [35]);
  assert.deepEqual(index.queryPoint(9999, 9999), []);
  assert.deepEqual(
    index.queryRect({ minX: 0, minY: 0, maxX: 140, maxY: 140 }),
    [0, 1, 10, 11],
  );
}
console.log("SeatStateStore and SpatialIndex unit assertions passed");

import { readPlan } from "@itagan/venue-model";
{
  const legacy = sample();
  legacy.vendor = { custom: true };
  for (const a of legacy.areas)
    for (const b of a.blocks) delete b.seatNamespace;
  const saved = JSON.stringify(legacy);
  const result = readPlan(saved);
  assert.deepEqual(result.plan, JSON.parse(saved));
  assert.deepEqual(result.document, toVenueDocument(JSON.parse(saved)));
  const reopened = readPlan(createEditor(result.plan).exportPlan());
  assert.deepEqual(reopened.document, result.document);
  assert.deepEqual(reopened.plan.vendor, legacy.vendor);
  assert.throws(() => readPlan({ ...legacy, metersPerUnit: 0 }), /比例/);
  assert.throws(
    () => readPlan({ ...legacy, bands: legacy.bands.slice(1) }),
    /样式组/,
  );
  assert.throws(() => readPlan(result.document), /Plan/);
  assert.throws(() => readPlan(bad), /座位 ID/);
}

// JSON null must never silently become zero during coordinate arithmetic.
for (const [key, value] of [
  ["x", null],
  ["rotation", "90"],
  ["height", null],
  ["gap", null],
  ["step", 0],
  ["rows", 1.2],
  ["cols", -1],
  ["extra", -8],
]) {
  const invalid = structuredClone(plan);
  const target = invalid.areas[0].blocks[0];
  target[key] = value;
  const matches = (message) =>
    message?.includes(target.id) && message.includes(invalid.areas[0].name);
  assert.throws(
    () => readPlan(invalid),
    (e) => matches(e.message),
  );
  assert.ok(matches(validate(invalid)));
}
{
  const duplicate = structuredClone(plan);
  duplicate.areas[0].blocks.push(structuredClone(row));
  assert.throws(
    () => readPlan(duplicate),
    (e) => e.message.includes(row.id) && e.message.includes("东看台"),
  );
}

const lookupSeat = createSeatLookup();
for (const n of [1, 501]) {
  const list = Array.from({ length: n }, (_, i) => ({
    x: 31 + i * 100,
    y: 0,
    angle: 45,
  }));
  const block = { list };
  assert.equal(lookupSeat(block, { x: 49, y: 0 }, 15), list[0]);
  assert.equal(lookupSeat(block, { x: 43, y: 0 }, 15, true), list[0]);
  assert.equal(lookupSeat(block, { x: 43, y: 12 }, 15, true), undefined);
  assert.equal(lookupSeat(block, { x: 49, y: 0 }), undefined);
}
