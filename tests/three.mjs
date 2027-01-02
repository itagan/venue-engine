import { createThreeVenue } from "@itagan/venue-three";
import { createViewer } from "@itagan/venue-engine/scene";
import { Raycaster, Vector3 } from "three";
import assert from "node:assert/strict";
const floors = ["a", "b"].map((id, i) => ({ id, name: id, elevation: i * 4 }));
const entities = floors.map(({ id, elevation }) => ({
  floorId: id,
  id: "row" + id,
  name: id,
  position: { x: 0, y: elevation, z: 0 },
  rotation: 90,
  kind: "rows",
  width: 10,
  height: 1,
  depth: 2,
}));
const seats = entities.map((e) => ({
  id: "seat" + e.floorId,
  entityId: e.id,
  floorId: e.floorId,
  position: e.position,
  rotation: 90,
  rowLabel: "A",
  seatLabel: "1",
  accessible: false,
  companion: false,
  aisleBefore: false,
}));
const doc = {
  id: "d",
  name: "D",
  schemaVersion: 1,
  coordinates: {
    unit: "m",
    plane: "XZ",
    up: "Y",
    rotation: "clockwise-degrees",
  },
  floors,
  entities,
  seats,
};
const scene = createThreeVenue(doc),
  viewer = createViewer(doc);
const ray = new Raycaster(new Vector3(0, 10, 0), new Vector3(0, -1, 0));
assert.equal(scene.pick(ray).seatId, "seatb");
scene.switchFloor("a");
assert.equal(scene.pick(ray).seatId, "seata");
assert.deepEqual(
  scene.focus("seata").toArray(),
  Object.values(viewer.focusSeat("seata")),
);
scene.patch([["seata", { color: "#ff0000" }]]);
assert.deepEqual(
  [...scene.group.children[0].children[0].instanceColor.array],
  [1, 0, 0],
);
scene.dispose();
scene.dispose();
viewer.destroy();
assert.equal(scene.pick(ray), undefined);
import { PerspectiveCamera, BoxGeometry, MeshBasicMaterial } from "three";
const camera = new PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(0, 5, 4);
camera.lookAt(0, 0, 0);
const custom = new BoxGeometry(),
  material = new MeshBasicMaterial();
let disposals = 0;
custom.addEventListener("dispose", () => disposals++);
material.addEventListener("dispose", () => disposals++);
const themed = createThreeVenue(doc, {
  assets: new Map([["custom", { geometry: custom, material }]]),
  assetKey: () => "custom",
  label: (s) => "VIP " + s.seatLabel,
});
themed.switchFloor("a");
assert.equal(themed.group.children[0].children[0].geometry, custom);
assert.equal(themed.labels(camera, 500, 500)[0].text, "VIP 1");
assert.equal(themed.labels(camera, 500, 500, 0).length, 0);
themed.dispose();
assert.equal(disposals, 0);
custom.dispose();
material.dispose();
assert.equal(disposals, 2);
import { createThreeEditor } from "@itagan/venue-three";
import { sceneSnapshot } from "@itagan/venue-engine/scene";
const editor = createThreeEditor(sceneSnapshot(doc, 2));
editor.switchFloor("a");
const drag = editor.beginDrag(ray);
const movedRay = new Raycaster(new Vector3(2, 10, 1), new Vector3(0, -1, 0));
const command = drag(movedRay, 180);
editor.preview(command);
assert.equal(editor.pick(movedRay).seatId, "seata");
assert.equal(editor.snapshot.geometryRevision, 2);
editor.cancel();
assert.equal(editor.pick(ray).seatId, "seata");
assert.equal(editor.hasUndo, false);
editor.commit(command);
assert.equal(editor.view, editor.snapshot);
assert.equal(editor.hasUndo, true);
assert.throws(() => editor.commit(command));
assert.equal(editor.undo(3).geometryRevision, 4);
assert.equal(editor.pick(ray).seatId, "seata");
assert.equal(editor.hasRedo, true);
editor.redo(4);
assert.equal(editor.hasRedo, false);
assert.equal(editor.pick(movedRay).seatId, "seata");
editor.dispose();
const locked = createThreeEditor(sceneSnapshot(doc, 2), {
  locked: (id) => id === "seata",
});
assert.throws(() => locked.preview(command));
locked.dispose();
const wall = {
  ...entities[0],
  id: "wall",
  kind: "stage",
  rotation: 0,
  width: 4,
  depth: 4,
  height: 3,
  outline: [
    [-2, -2],
    [2, -2],
    [2, 1],
    [1, 1],
    [1, 2],
    [-2, 2],
  ].map(([x, z]) => ({ x, y: 0, z })),
};
const obstructed = createThreeVenue(
  { ...doc, entities: [...entities, wall] },
  { occlusion: true },
);
obstructed.switchFloor("a");
assert.equal(obstructed.pick(ray).entityId, "wall");
assert.equal(
  obstructed.pick(new Raycaster(new Vector3(1.5, 10, 1.5), ray.ray.direction)),
  undefined,
);
assert.equal(obstructed.labels(camera, 500, 500).length, 0);
obstructed.dispose();
const desk = {
  ...entities[0],
  id: "desk",
  kind: "table",
  height: 1,
  appearance: {
    color: "#333333",
    parts: [
      { id: "wing", x: 3, z: 0, width: 1, depth: 1 },
      { id: "fixed", x: -3, z: 0, width: 1, depth: 1 },
    ],
  },
};
const base = sceneSnapshot({ ...doc, entities: [...entities, desk] }, 0);
let hold = false;
const edit = createThreeEditor(base, {
  lockedPart: (_, id) => hold && id === "wing",
});
edit.switchFloor("a");
const down = (x, z) =>
  new Raycaster(new Vector3(x, 10, z), new Vector3(0, -1, 0));
assert.equal(edit.pick(down(0, 3)).partId, "wing");
const shift = edit.beginDrag(down(0, 3), "component")(down(0, 2));
edit.preview(shift);
assert.equal(edit.pick(down(0, 2)).partId, "wing");
assert.equal(edit.pick(down(0, 3)), undefined);
assert.equal(edit.pick(down(0, -3)).partId, "fixed");
edit.cancel();
edit.commit(shift);
hold = true;
assert.throws(() => edit.undo(1));
assert.equal(edit.snapshot.geometryRevision, 1);
hold = false;
const resize = {
  ...shift,
  baseRevision: 1,
  components: [{ ...shift.components[0], width: 2, height: 1.3 }],
};
edit.commit(resize);
assert.equal(edit.pick(down(0, 2.8)).partId, "wing");
assert.throws(() =>
  edit.commit({
    ...resize,
    baseRevision: 2,
    components: [{ ...resize.components[0], depth: 10 }],
  }),
);
const moveSeat = edit.beginDrag(ray, "component")(down(1, 1), 45);
const after = edit.commit(moveSeat);
assert.equal(after.document.seats[0].rotation, 45);
assert.equal(after.document.entities[0].rotation, 90);
assert.deepEqual(edit.focus("seata").toArray(), [1, 0, 1]);
edit.undo(3);
edit.patch([["seata", { color: "#ff3333" }]]);
const container = edit.group;
const newWall = {
  ...wall,
  extension: { type: "wall", version: 1, fields: {} },
};
const insert = {
  documentId: "d",
  baseRevision: 4,
  objects: [{ op: "add", entity: newWall }],
};
edit.preview(insert);
assert.equal(edit.group, container);
assert.equal(edit.pick(ray).entityId, "wall");
edit.cancel();
assert.equal(edit.pick(ray).seatId, "seata");
edit.commit(insert);
assert.equal(edit.pick(ray).entityId, "wall");
edit.undo(5);
assert.equal(edit.pick(ray).seatId, "seata");
edit.redo(6);
assert.equal(edit.pick(ray).entityId, "wall");
edit.dispose();
const emptyHistory = createThreeEditor(base);
emptyHistory.switchFloor("a");
emptyHistory.preview({ ...insert, baseRevision: 0 });
emptyHistory.undo(0);
assert.equal(emptyHistory.pick(ray).seatId, "seata");
emptyHistory.dispose();

import { createTransformHandles } from "@itagan/venue-three";
{
  const host = createThreeEditor(
    sceneSnapshot(
      { ...doc, groups: [{ id: "set", name: "A", members: ["rowa"] }] },
      1,
    ),
  );
  const handles = createTransformHandles(host, { step: 0.5, angleStep: 15 });
  handles.select("set");
  const down = (x, z) =>
    new Raycaster(new Vector3(x, 10, z), new Vector3(0, -1, 0));
  assert.equal(handles.pick(down(0.5, 0)), "x");
  assert.ok(handles.begin(down(0.5, 0)));
  handles.update(down(1.63, 0.4));
  assert.equal(host.snapshot.geometryRevision, 1);
  assert.equal(handles.command.edits[0].position.x, 1);
  handles.cancel();
  assert.equal(handles.group.position.x, 0);
  assert.ok(handles.begin(down(1, 0), "yaw"));
  handles.update(down(0.02, 1));
  assert.equal(handles.commit().document.seats[0].rotation, 180);
  assert.equal(host.undo(2).document.seats[0].rotation, 90);
  assert.equal(handles.begin(down(0, 0), "y"), false);
  const side = (y) =>
    new Raycaster(new Vector3(0, y, 8), new Vector3(0, 0, -1));
  assert.ok(handles.begin(side(0.5), "y"));
  handles.update(side(1.9));
  assert.equal(handles.commit().document.seats[0].position.y, 1.5);
  handles.dispose();
  handles.dispose();
  host.dispose();
}
{
  const plus = { ...seats[0], id: "plus", position: { x: 2, y: 0, z: 0 } };
  let blocked = true;
  const host = createThreeEditor(
    sceneSnapshot({ ...base.document, seats: [...seats, plus] }, 1),
    { locked: (id) => blocked && id === "plus" },
  );
  const h = createTransformHandles(host, { step: 0.5 });
  h.select({ seats: ["seata", "plus"] });
  assert.throws(() => h.select({ seats: ["seata", "seatb"] }), /同层/);
  h.select({ seats: ["seata", "plus"] });
  assert.ok(h.begin(down(1, 0), "x"));
  assert.throws(() => h.update(down(2, 0)), /锁定/);
  assert.equal(host.snapshot.geometryRevision, 1);
  blocked = false;
  assert.ok(h.begin(down(2, 0), "yaw"));
  h.update(down(1, 1));
  assert.equal(h.command.components.length, 2);
  assert.equal(h.commit().document.seats.at(-1).position.z, 1);
  host.undo(2);
  h.select({
    parts: [
      { entityId: "desk", partId: "wing" },
      { entityId: "desk", partId: "fixed" },
    ],
  });
  assert.equal(h.begin(down(1, 0), "yaw"), false);
  assert.ok(h.begin(down(0, 0), "z"));
  h.update(down(0, 1));
  assert.deepEqual(
    h
      .commit()
      .document.entities.at(-1)
      .appearance.parts.map((p) => p.x),
    [4, -2],
  );
  host.undo(4);
  h.select({ entities: ["rowa", "desk"] });
  assert.ok(h.begin(down(0, 0), "x"));
  h.update(down(0.9, 0));
  const moved = h.commit();
  assert.equal(moved.document.seats[0].position.x, 1);
  assert.equal(moved.document.entities.at(-1).position.x, 1);
  assert.equal(host.undo(6).document.entities.at(-1).position.x, 0);
  h.dispose();
  host.dispose();
}
import { reviewSceneCommand } from "@itagan/venue-engine/scene";
{
  const before = sceneSnapshot(doc, 1);
  const host = createThreeEditor(before);
  const h = createTransformHandles(host, {
    pivot: { x: 1, y: 0, z: 0 },
    angleStep: 90,
  });
  h.select({ seats: ["seata"] });
  assert.ok(h.begin(down(2, 0), "yaw"));
  h.update(down(1, 1));
  const change = h.command;
  assert.equal(change.components[0].position.z, -1);
  const other = structuredClone(doc);
  other.seats[1].position = { x: 2, y: 4, z: 0 };
  const current = sceneSnapshot(other, 2);
  const reviewed = reviewSceneCommand(before, current, change);
  assert.equal(reviewed.command.baseRevision, 2);
  assert.equal(change.baseRevision, 1);
  assert.equal(reviewed.preview.seats[1].position.x, 2);
  assert.throws(
    () => reviewSceneCommand(before, current, change, { locked: () => true }),
    /锁定/,
  );
  other.entities[0].rotation = 45;
  assert.throws(
    () => reviewSceneCommand(before, sceneSnapshot(other, 3), change),
    /已变更/,
  );
  h.dispose();
  host.dispose();
}

{
  const ghost = {
    ...wall,
    id: "ghost-wall",
    spatial: { pickable: false },
  };
  const s = createThreeVenue({ ...doc, entities: [...entities, ghost] });
  s.switchFloor("a");
  assert.equal(s.pick(ray).seatId, "seata");
  s.dispose();
}

for (const hidden of [true, false]) {
  const masked = createThreeVenue({
    ...doc,
    schemaVersion: 2,
    layers: [{ id: "mask", name: "Mask", visible: !hidden }],
    entities: entities.map((e) => ({
      ...e,
      layerId: "mask",
      spatial: { pickable: hidden },
    })),
  });
  assert.equal(masked.pick(ray), undefined);
  if (hidden) assert.throws(() => masked.focus("seata"));
  else assert.ok(masked.focus("seata"));
  masked.dispose();
}

// Floor plans are non-pickable. Text and sparse markers share camera coordinates.
import { OrthographicCamera } from "three";
const top = new OrthographicCamera(-5, 5, 5, -5, 0.1, 50);
top.position.set(0, 10, 0);
top.up.set(0, 0, -1);
top.lookAt(0, 0, 0);
const caption = {
  ...entities[0],
  kind: "text",
  id: "note",
  appearance: { caption: "出口", color: "#fedcba", fontSize: 16 },
};
const marked = createThreeVenue({
  ...doc,
  schemaVersion: 2,
  layers: [{ id: "hide", name: "Hide", visible: false }],
  entities: [
    ...entities,
    caption,
    { ...caption, id: "hidden", layerId: "hide" },
  ],
  underlays: [
    {
      floorId: "b",
      url: "plan",
      width: 6,
      depth: 4,
      rotation: 90,
      opacity: 0.6,
    },
  ],
});
marked.setUnderlayImages(new Map([["plan", {}]]));
const plane = marked.group.children[1].children.at(-1);
assert.equal(plane.position.y, 4);
assert.equal(plane.material.opacity, 0.6);
assert.equal(plane.rotation.y, -Math.PI / 2);
assert.equal(marked.pick(ray).seatId, "seatb");
let freed = 0;
plane.material.map.addEventListener("dispose", () => freed++);
marked.setUnderlayImages(new Map());
assert.equal(freed, 1);
const pin = {
  id: "me",
  label: "我",
  anchor: { kind: "seat", id: "seata" },
  priority: 9,
  offset: { x: 0, y: 0 },
};
const lazyMarkers = createThreeVenue(doc, {
  lazyFloors: true,
  initialFloor: "b",
});
lazyMarkers.setMarkers([pin]);
assert.equal(lazyMarkers.projectMarkers(top, 500, 500).length, 0);
lazyMarkers.switchFloor("a");
assert.equal(lazyMarkers.projectMarkers(top, 500, 500)[0]?.id, "me");
lazyMarkers.dispose();
marked.setMarkers([
  pin,
  { ...pin, id: "other", anchor: { kind: "entity", id: "rowb" } },
  { ...pin, id: "hidden", anchor: { kind: "entity", id: "hidden" } },
  {
    ...pin,
    id: "behind",
    anchor: { kind: "point", floorId: "a", x: 0, y: 11, z: 0 },
  },
]);
const projected = () => marked.projectMarkers(top, 500, 500);
assert.deepEqual(
  projected().map((p) => p.id),
  ["me", "other"],
);
assert.notEqual(projected()[0].y, projected()[1].y);
marked.switchFloor("a");
marked.group.position.x = 1;
assert.deepEqual(
  projected().map((p) => p.x),
  [300],
);
assert.throws(() =>
  marked.patchMarkers([
    ["me", null],
    ["bad", { ...pin, id: "bad", anchor: { kind: "seat", id: "missing" } }],
  ]),
);
assert.equal(projected().length, 1);
const notes = marked.projectText(top, 500, 500);
assert.deepEqual(
  notes.map((n) => [n.text, n.x, n.color, n.rotation]),
  [["出口", 300, "#fedcba", 90]],
);
marked.switchFloor("b");
assert.deepEqual(marked.projectText(top, 500, 500), []);
assert.deepEqual(
  projected().map((p) => p.id),
  ["other"],
);
marked.dispose();
assert.throws(projected);
const moving = createThreeEditor(sceneSnapshot(doc, 2));
moving.switchFloor("a");
moving.setMarkers([pin]);
const markerX = () => moving.projectMarkers(top, 500, 500)[0].x;
assert.equal(markerX(), 250);
moving.preview(command);
assert.equal(markerX(), 350);
moving.cancel();
assert.equal(markerX(), 250);
moving.commit(command);
assert.equal(markerX(), 350);
moving.undo(3);
assert.equal(markerX(), 250);
moving.dispose();

// At equal pixels per metre a top-down camera must match the planar layout,
// including priority, collision displacement, styles and viewport culling.
import { createMarkerStore } from "@itagan/venue-engine/scene";
const planar = createMarkerStore(doc, (id) => seats.find((s) => s.id === id));
const spatial = createThreeVenue(doc);
spatial.switchFloor("a");
const pins = Array.from({ length: 500 }, (_, i) => ({
  id: String(i),
  label: "P" + i,
  style: "guide",
  priority: i % 5,
  anchor: {
    kind: "point",
    floorId: i % 3 ? "a" : "b",
    x: (i % 15) - 7,
    z: (i % 17) - 8,
  },
}));
pins.push(pin);
planar.update(pins.map((p) => [p.id, p]));
spatial.setMarkers(pins);
const options = { limit: 60, styles: { guide: { background: "#123456" } } };
const measure = (label) => label.length * 8;
const frame = {
  floorId: "a",
  originX: 250,
  originY: 250,
  scale: 1.5,
  width: 500,
  height: 500,
};
const expected = planar.project(frame, options, measure);
const actual = spatial.projectMarkers(top, 500, 500, options, measure);
assert.ok(expected.length > 20);
assert.deepEqual(actual, expected);
spatial.dispose();
planar.clear();

// Marker interaction consumes the tap before raycasting. Projection output is host-owned.
const taps = createThreeVenue(doc);
taps.switchFloor("a");
const clickable = { ...pin, interactive: true };
taps.setMarkers([clickable, { ...clickable, id: "second", priority: 1 }]);
const events = [];
const off = taps.onPickTarget((hit) => events.push(hit));
const framePins = taps.projectMarkers(top, 500, 500, { avoidOverlap: false });
framePins[0].x = 0;
assert.equal(taps.pickMarker(250, 250), "me");
assert.equal(taps.pickTarget(250, 250, ray).kind, "marker");
assert.equal(events.length, 0);
const forbidden = {
  intersectObjects() {
    throw Error("marker tap must skip raycasting");
  },
};
taps.activateTarget(250, 250, forbidden);
assert.deepEqual(events, [{ kind: "marker", id: "me", anchor: pin.anchor }]);
taps.patchMarkers([
  ["me", pin],
  ["second", null],
]);
assert.equal(taps.pickMarker(250, 250), undefined);
taps.projectMarkers(top, 500, 500);
taps.activateTarget(250, 250, ray);
assert.deepEqual(events[1], { kind: "seat", id: "seata", entityId: "rowa" });
off();
taps.setMarkers([clickable]);
taps.projectMarkers(top, 500, 500);
taps.switchFloor("b");
assert.equal(taps.pickMarker(250, 250), undefined);
taps.activateTarget(250, 250, ray);
assert.equal(events.length, 2);
taps.dispose();
assert.throws(() => taps.pickMarker(250, 250));

// One alpha buffer per faded batch, including patches replayed on lazy floors.
{
  const model = createThreeVenue(
    {
      ...doc,
      seats: [
        ...seats.map((s) => ({ ...s, disabled: true })),
        { ...seats[1], id: "neighbor", position: { x: 1, y: 4, z: 0 } },
      ],
    },
    { lazyFloors: true, theme: { seat: { disabled: { color: "#ff0000" } } } },
  );
  model.patch([["seatb", { alpha: 0.25 }]]);
  model.switchFloor("b");
  const [batch] = model.group.children[1].children;
  assert.equal(batch.count, 2);
  assert.deepEqual([...batch.geometry.attributes.venueAlpha.array], [0.25, 1]);
  assert.equal(
    model.group.children[0].children[0].geometry.attributes.venueAlpha,
    undefined,
  );
  assert.deepEqual([...batch.instanceColor.array.slice(0, 3)], [1, 0, 0]);
  const version = batch.instanceColor.version;
  model.patch([["seatb", { alpha: -1 }]]);
  assert.equal(batch.instanceColor.version, version);
  assert.equal(batch.geometry.attributes.venueAlpha.getX(0), 0);
  assert.equal(model.pick(ray).seatId, "seatb");
  model.patch([["seatb", { alpha: 0.5, color: "#0000ff" }]]);
  assert.deepEqual([...batch.instanceColor.array.slice(0, 3)], [0, 0, 1]);
  model.patch([["seatb", null]]);
  assert.deepEqual([...batch.instanceColor.array.slice(0, 3)], [1, 0, 0]);
  assert.equal(batch.geometry.attributes.venueAlpha.getX(0), 1);
  const alpha = batch.geometry.attributes.venueAlpha;
  const solid = batch.material;
  const before = batch.instanceColor.version;
  alpha.clearUpdateRanges();
  batch.instanceColor.clearUpdateRanges();
  model.patch([["neighbor", { alpha: 0.5 }]]);
  assert.equal(batch.instanceColor.version, before);
  assert.deepEqual(alpha.updateRanges, [{ start: 1, count: 1 }]);
  const faded = batch.material;
  assert.notEqual(solid, faded);
  model.patch([["seatb", { alpha: 0.25, color: "#00ff00" }]]);
  assert.deepEqual(alpha.updateRanges, [{ start: 0, count: 2 }]);
  assert.deepEqual(batch.instanceColor.updateRanges, [{ start: 0, count: 3 }]);
  model.patch([["neighbor", null]]);
  assert.equal(batch.material, faded);
  model.patch([["seatb", null]]);
  assert.equal(batch.material, solid);
  model.patch([["seatb", { alpha: 0 }]]);
  assert.equal(batch.material, faded);
  assert.equal(batch.geometry.attributes.venueAlpha, alpha);
  model.dispose();
}
