import assert from "node:assert/strict";
import { Container } from "pixi.js";
import { createOverlayTiles } from "../packages/venue-renderer/src/viewer-overlays.ts";
const layer = new Container();
const tiles = createOverlayTiles(layer, 1, (id) => ({
  position: { x: Number(id) * 512 + 16, z: 10 },
  floorId: "f",
}));
const view = { scale: { x: 1 }, x: 0, y: 0 };
const draw = () => tiles.draw(view, "f", 96, 840, 360, {}, 2);
const labelIds = () =>
  Array.from(tiles.visibleLabels("f", view, 840, 360), (entry) => entry[0]);
const ov = { ringColor: "#112233", label: "A" };
tiles.patch([
  ["1", ov],
  ["0", ov],
  ...Array.from({ length: 500 }, (_, n) => [String(n + 2), ov]),
]);
draw();
assert.deepEqual(labelIds(), ["1", "0"]);
const old = [...layer.children];
assert.equal(tiles.patch([["250", { ...ov, label: "B" }]]), false);
draw();
assert.deepEqual(layer.children, old);
assert.equal(tiles.patch([["0", { ...ov, label: "B" }]]), true);
draw();
assert.equal(old[0].destroyed, true);
assert.equal(old[1].destroyed, false);
assert.deepEqual(labelIds(), ["1", "0"]);
tiles.patch([
  ["1", null],
  ["1", ov],
]);
draw();
assert.deepEqual(labelIds(), ["0", "1"]);
view.x = -250 * 512;
draw();
assert.ok(old.every((n) => n.destroyed));
assert.equal(
  tiles.visibleLabels("f", view, 840, 360).find(([id]) => id === "250")[1]
    .label,
  "B",
);
tiles.invalidate();
assert.equal(layer.children.length, 0);
draw();
assert.ok(layer.children.length > 0);
tiles.clear();
assert.equal(layer.children.length, 0);
assert.deepEqual(labelIds(), []);
