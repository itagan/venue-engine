// Run with tsx. Optional argument points to a previous viewer-overlays.ts next to theme.ts.
import { Container } from "pixi.js";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createOverlayTiles } from "../packages/venue-renderer/src/viewer-overlays.ts";
const count = 60000;
const records = Array.from({ length: count }, (_, i) => [
  String(i),
  { label: String(i), ringColor: "#123456" },
]);
function seat(id) {
  const i = Number(id);
  return {
    floorId: "hall",
    position: { x: (i % 300) * 128, z: Math.floor(i / 300) * 128 },
  };
}
function run(create) {
  const root = new Container();
  const tiles = create(root, 1, seat);
  tiles.patch(records);
  const view = { scale: { x: 1 }, x: -36200, y: -23600 };
  const draw = () => tiles.draw(view, "hall", 96, 800, 600, {}, 2);
  draw();
  const expected = [];
  const times = { stable: [], patch: [], labels: [] };
  for (let i = 0; i < 120; i++) {
    const t = performance.now();
    draw();
    const t1 = performance.now();
    tiles.patch([["55785", { label: String(i), ringColor: "#123456" }]]);
    draw();
    const t2 = performance.now();
    const visible = [];
    const entries =
      tiles.visibleLabels?.("hall", view, 800, 600) ?? tiles.labels;
    for (const [id, ov] of entries) {
      const { x, z } = seat(id).position;
      if (
        x + view.x >= -40 &&
        x + view.x <= 840 &&
        z + view.y >= -24 &&
        z + view.y <= 624
      )
        visible.push(ov.label);
    }
    const t3 = performance.now();
    expected.push([root.children.length, visible]);
    if (i >= 20) {
      times.stable.push(t1 - t);
      times.patch.push(t2 - t1);
      times.labels.push(t3 - t2);
    }
  }
  assert.ok(expected[119][1].includes("119"));
  tiles.clear();
  return {
    expected,
    p95: Object.fromEntries(
      Object.entries(times).map(([k, a]) => [
        k,
        +a.sort((a, b) => a - b)[94].toFixed(4),
      ]),
    ),
  };
}
const previous =
  process.argv[2] &&
  run((await import(pathToFileURL(process.argv[2]).href)).createOverlayTiles);
const next = run(createOverlayTiles);
if (previous) assert.deepEqual(next.expected, previous.expected);
console.log({ count, previous: previous?.p95, next: next.p95 });
