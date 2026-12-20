import assert from "node:assert/strict";
import {
  findStandingOverlaps,
  summarizeVenueEntities,
  createSeatStateStore,
} from "@itagan/venue-model";
import { validateVenueDocument } from "@itagan/venue-model/viewer";
import { createSpatialIndex } from "@itagan/venue-geometry";
const position = { x: 0, y: 0, z: 0 };
const zone = {
  id: "z",
  floorId: "f",
  position,
  rotation: 90,
  width: 10,
  depth: 2,
  height: 0,
  name: "区",
  kind: "standing",
  capacity: 10,
};
const seat = {
  id: "a",
  entityId: "r",
  floorId: "f",
  position: { x: 0, y: 0, z: 4 },
  rotation: 0,
  rowLabel: "A",
  seatLabel: "1",
  accessible: false,
  companion: false,
  aisleBefore: false,
};
const doc = {
  schemaVersion: 1,
  id: "d",
  name: "图",
  coordinates: {
    unit: "m",
    plane: "XZ",
    up: "Y",
    rotation: "clockwise-degrees",
  },
  floors: [{ id: "f", name: "F", elevation: 0 }],
  entities: [zone, { ...zone, id: "r", kind: "rows" }],
  seats: [seat],
};
assert.equal(findStandingOverlaps(doc).length, 1);
const hits = (x, z, outline) =>
  findStandingOverlaps({
    ...doc,
    entities: [{ ...zone, outline }],
    seats: [{ ...seat, position: { x, y: 0, z } }],
  }).length;
assert.equal(hits(4, 0), 0);
assert.equal(hits(1.2, 5.2), 0);
const poly = [
  [0, 0],
  [4, 0],
  [4, 1],
  [1, 1],
  [1, 4],
  [0, 4],
].map(([x, z]) => ({ x, y: 0, z }));
assert.equal(hits(2, 2, poly), 0);
assert.equal(hits(1.2, 2, poly), 1);
assert.equal(validateVenueDocument(doc), undefined);
for (const invalid of [
  { presentation: { metersPerUnit: 0, palette: [] } },
  { entities: [{ ...zone, outline: [position] }, doc.entities[1]] },
  { floors: [{ id: 2 }] },
])
  assert.ok(validateVenueDocument({ ...doc, ...invalid }));
assert.throws(() =>
  summarizeVenueEntities({
    ...doc,
    entities: [{ ...zone, capacity: undefined }],
  }),
);
const store = createSeatStateStore();
assert.equal(
  store.patch([
    ["s", { alpha: 0 }],
    ["s", null],
  ]).size,
  0,
);
const grid = createSpatialIndex(
  Array.from({ length: 100 }, (_, i) => ({
    value: i,
    bounds: { minX: i, maxX: i, minY: 0, maxY: 1 },
  })),
  1,
);
assert.equal(
  grid.queryRect({ minX: -1e20, maxX: 1e20, minY: -1e20, maxY: 1e20 }).length,
  100,
);
assert.throws(() => grid.queryPoint(Infinity, 0));
import {
  sceneSnapshot,
  compareSeats,
  createExtensions,
} from "../packages/venue-engine/src/scene.ts";
const snap = sceneSnapshot(doc, 1),
  next = sceneSnapshot({ ...doc, seats: [] }, 2);
assert.deepEqual(compareSeats(snap, next, ["a"]).orphaned, ["a"]);
assert.throws(() => compareSeats(next, snap));
assert.throws(() => createExtensions([{ key: "a" }, { key: "a" }]));
assert.equal(
  createExtensions([
    { key: "p", style: (_, s) => ({ alpha: s.flags ? 0 : 1 }) },
  ]).style("s", { flags: 1 }).alpha,
  0,
);
import {
  solveAllocation,
  validatePreview,
  contiguousRun,
  createLookup,
} from "../packages/venue-engine/src/seating.ts";
const input = {
  revision: "1",
  people: ["a", "b", "c"],
  seats: ["1", "2"],
  candidates: [
    { personId: "a", seatId: "1", cost: 1 },
    { personId: "a", seatId: "2", cost: 3 },
    { personId: "b", seatId: "1", cost: 2 },
  ],
};
const result = await solveAllocation(input);
assert.equal(result.cost, 5);
assert.deepEqual(result.unassigned, [
  { personId: "c", reason: "no-candidate" },
]);
assert.throws(() => validatePreview({ ...input, revision: "2" }, result));
assert.equal(
  (await solveAllocation({ ...input, locked: [input.candidates[0]] }))
    .assignments.length,
  1,
);
await assert.rejects(
  solveAllocation({ ...input, locked: input.candidates.slice(0, 2) }),
);
await assert.rejects(solveAllocation(input, { timeoutMs: 0 }), {
  name: "TimeoutError",
});
await assert.rejects(solveAllocation(input, { signal: AbortSignal.abort() }), {
  name: "AbortError",
});
assert.deepEqual(
  createLookup(["12", "1", "１", "21"], (s) => [s]).search("1"),
  ["1", "１", "12", "21"],
);
assert.deepEqual(
  contiguousRun(
    [{ id: "1" }, { id: "2" }],
    2,
    () => false,
    () => 0,
  ),
  [],
);
import { parseVenueDocument } from "../packages/venue-engine/src/scene.ts";
assert.equal(
  parseVenueDocument({ ...doc, seats: [{ ...seat, id: 3 }] }).issues[0].path,
  "seats[0]",
);
assert.equal(parseVenueDocument(null).ok, false);
// Fixed-seed differential tests against exhaustive search on small sparse graphs.
let seed = 19;
const random = () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
for (let i = 0; i < 60; i++) {
  const people = ["a", "b", "c", "d"],
    seats = ["0", "1", "2", "3"];
  const candidates = people.flatMap((personId) =>
    seats.flatMap((seatId) =>
      random() < 0.5
        ? []
        : [{ personId, seatId, cost: Math.floor(random() * 9) }],
    ),
  );
  const preview = await solveAllocation({
    people,
    seats,
    candidates,
    revision: "1",
  });
  const best = (n, used) =>
    n === people.length
      ? 0
      : Math.min(
          100 + best(n + 1, used),
          ...candidates
            .filter((c) => c.personId === people[n] && !used.includes(c.seatId))
            .map((c) => c.cost + best(n + 1, used + c.seatId)),
        );
  assert.equal(preview.cost + 100 * preview.unassigned.length, best(0, ""));
}
for (let i = 0; i < 20; i++) {
  const rotation = random() * 360,
    t = (rotation * Math.PI) / 180;
  const seats = Array.from({ length: 120 }, (_, n) => ({
    ...seat,
    id: String(n),
    position: { x: random() * 12 - 6, y: 0, z: random() * 12 - 6 },
  }));
  const actual =
    findStandingOverlaps({
      ...doc,
      entities: [{ ...zone, rotation }, doc.entities[1]],
      seats,
    })[0]?.seatIds ?? [];
  const expected = seats
    .filter(
      ({ position: { x, z } }) =>
        Math.hypot(
          Math.max(0, Math.abs(x * Math.cos(t) + z * Math.sin(t)) - 5),
          Math.max(0, Math.abs(z * Math.cos(t) - x * Math.sin(t)) - 1),
        ) <= 0.22,
    )
    .map((s) => s.id);
  assert.deepEqual(actual, expected);
}
import {
  createSceneSession,
  createVisualFeed,
} from "../packages/venue-engine/src/scene.ts";
let locked = false;
const session = createSceneSession(snap, {
  locked: (id) => locked && id === "a",
  validate: (d) => (d.entities[1].position.x > 10 ? ["outside"] : []),
});
const move = {
  documentId: "d",
  baseRevision: 1,
  edits: [{ entityId: "r", position: { x: 5, y: 0, z: 0 }, rotation: 180 }],
};
const before = session.snapshot;
assert.throws(() => {
  before.document.seats[0].position.x = 9;
});
assert.equal(session.preview(move).seats[0].position.x, 1);
assert.equal(session.snapshot, before);
assert.throws(() =>
  session.commit({ ...move, edits: [...move.edits, ...move.edits] }),
);
assert.throws(() =>
  session.commit({
    ...move,
    edits: [{ ...move.edits[0], position: { x: 20, y: 0, z: 0 } }],
  }),
);
assert.equal(session.snapshot, before);
const moved = session.commit(move);
assert.equal(moved.document.entities[0], before.document.entities[0]);
assert.throws(() => session.commit(move));
locked = true;
assert.throws(() => session.undo(2));
assert.equal(session.snapshot, moved);
locked = false;
assert.deepEqual(session.undo(2).document, doc);
assert.deepEqual(session.redo(3).document, moved.document);
const feed = createVisualFeed("show", {
  setSeatStates: (s) => store.set(s),
  patchSeatStates: (c) => store.patch(c),
});
const message = {
  scope: "show",
  revision: 2,
  changes: [["a", { alpha: 0.5 }]],
};
assert.equal(feed.push(message), "resync");
assert.equal(feed.push(message, true), "applied");
assert.equal(feed.push({ ...message, revision: 4 }), "resync");
assert.equal(feed.push({ ...message, revision: 3 }), "resync");
assert.equal(
  feed.push({ ...message, revision: 4, changes: [] }, true),
  "applied",
);
assert.equal(feed.push(message), "stale");
assert.equal(store.get("a"), undefined);
assert.throws(() => feed.push({ ...message, scope: "other" }));
const tables = {
  revision: "1",
  people: ["p", "q"],
  seats: ["a", "b", "c"],
  candidates: [
    { personId: "p", seatId: "a", cost: 0 },
    { personId: "q", seatId: "b", cost: 0 },
    { personId: "q", seatId: "c", cost: 5 },
  ],
  rules: {
    tableBySeat: { a: "1", b: "2", c: "1" },
    pairs: [{ left: "p", right: "q", kind: "together" }],
  },
};
const together = await solveAllocation(tables);
assert.equal(together.cost, 5);
assert.equal(together.assignments.length, 2);
const apart = {
  ...tables,
  rules: { ...tables.rules, pairs: [{ left: "p", right: "q", kind: "apart" }] },
};
assert.equal((await solveAllocation(apart)).cost, 0);
assert.throws(() => validatePreview(apart, together));
await assert.rejects(
  solveAllocation({ ...apart, locked: together.assignments }),
);
const vip = await solveAllocation({
  revision: "1",
  people: ["p", "q"],
  seats: ["a"],
  priority: ["q"],
  candidates: [
    { personId: "p", seatId: "a", cost: 0 },
    { personId: "q", seatId: "a", cost: 8 },
  ],
});
assert.equal(vip.assignments[0].personId, "q");
import { remember, restore } from "../packages/venue-core/src/history.ts";
const history = [];
const states = Array.from({ length: 100 }, (_, i) =>
  JSON.stringify({
    p: "座位".repeat(3000),
    label: i + "🎫",
    tail: "s".repeat(300),
  }),
);
for (const state of states) remember(history, state);
assert.equal(history.length, 80);
assert.ok(history.join("").length < states[0].length * 2);
for (let i = 99; i >= 20; i--) assert.equal(restore(history), states[i]);
assert.equal(history.length, 0);
// 耦合规则、部分分配与优先级的联合穷举对照。
for (let round = 0; round < 200; round++) {
  const people = ["a", "b", "c", "d"],
    seats = round < 120 ? ["0", "1", "2"] : ["0", "1", "2", "3", "4"];
  const candidates = people.flatMap((personId) =>
    seats.flatMap((seatId) =>
      random() < 0.35
        ? []
        : [{ personId, seatId, cost: Math.floor(random() * 7) }],
    ),
  );
  const pairs = [
    { left: "a", right: "b", kind: round % 2 ? "apart" : "together" },
    { left: "a", right: "d", kind: "apart" },
  ];
  const tableBySeat = { 0: "one", 1: "one", 2: "two", 3: "two", 4: "three" };
  const input = {
    revision: "v",
    people,
    seats,
    candidates,
    priority: ["b"],
    rules: {
      pairs:
        round < 40
          ? pairs
          : [
              ...pairs,
              {
                left: "b",
                right: "d",
                kind: round % 2 ? "adjacent" : "nonadjacent",
              },
            ],
      neighbors: [["0", "2"]],
      tableBySeat,
      limits: [{ table: "one", people: ["b", "c", "d"], max: round % 3 }],
    },
  };
  const result = await solveAllocation(input);
  function exhaustive(i, used, assigned) {
    if (i === people.length) {
      if (
        ["b", "c", "d"].filter((id) => assigned[id] === "one").length >
        round % 3
      )
        return Infinity;
      if (
        round >= 40 &&
        assigned.bSeat &&
        assigned.dSeat &&
        ["02", "20"].includes(assigned.bSeat + assigned.dSeat) !==
          Boolean(round % 2)
      )
        return Infinity;
      for (const { left, right, kind } of pairs) {
        if (
          assigned[left] &&
          assigned[right] &&
          (assigned[left] === assigned[right]) !== (kind === "together")
        )
          return Infinity;
      }
      return 0;
    }
    const person = people[i];
    let best =
      (person === "b" ? 1100 : 1000) + exhaustive(i + 1, used, assigned);
    for (const c of candidates) {
      if (c.personId !== person || used.includes(c.seatId)) continue;
      best = Math.min(
        best,
        c.cost +
          exhaustive(i + 1, [...used, c.seatId], {
            ...assigned,
            [person]: tableBySeat[c.seatId],
            [person + "Seat"]: c.seatId,
          }),
      );
    }
    return best;
  }
  assert.equal(
    result.cost +
      result.unassigned.reduce(
        (n, u) => n + (u.personId === "b" ? 1100 : 1000),
        0,
      ),
    exhaustive(0, [], {}),
  );
}

const lifecycle = [];
const tool = {
  type: "booth",
  version: 1,
  describe: ({ height }) => ({ name: "展台", height, color: "#112233" }),
};
assert.throws(() =>
  createExtensions([
    { key: "one", setup: () => () => lifecycle.push(1) },
    {
      key: "two",
      setup() {
        throw Error("fail");
      },
      dispose() {
        lifecycle.push(2);
      },
    },
  ]),
);
assert.deepEqual(lifecycle, [2, 1]);
assert.throws(() => createExtensions([{ key: "x", tools: [tool, tool] }]));
const registry = createExtensions([{ key: "expo", tools: [tool] }]);
const draft = registry.begin("booth");
draft.add(0, 0);
draft.add(2, 2);
draft.add(0, 2);
draft.add(2, 0);
assert.throws(() => draft.finish("object", "f", 0, { height: 1 }));
draft.undo();
const booth = draft.finish("object", "f", 0, { height: 1 });
const extended = { ...doc, entities: [...doc.entities, booth] };
sceneSnapshot(extended, 1);
assert.deepEqual(registry.validate(extended), []);
assert.throws(() => draft.undo());
const pendingDraft = registry.begin("booth");
registry.dispose();
registry.dispose();
assert.throws(() => pendingDraft.add(0, 0));
const limited = {
  ...input,
  rules: {
    pairs: [],
    tableBySeat: { 1: "A", 2: "A" },
    limits: [{ table: "A", people: ["a", "b"], max: 1 }],
  },
  priority: ["b"],
};
const limitedPreview = await solveAllocation(limited);
assert.deepEqual(limitedPreview.assignments, [{ personId: "b", seatId: "1" }]);
assert.throws(() => validatePreview(limited, result));
await assert.rejects(
  solveAllocation({ ...limited, locked: result.assignments }),
);
import { createRemoteSolver } from "../packages/venue-engine/src/seating.ts";
import { listen } from "../examples/solver/server.mjs";
import { once } from "node:events";
const service = listen();
try {
  await once(service, "listening");
  const remote = createRemoteSolver(async (body, signal) => {
    const res = await fetch(
      "http://127.0.0.1:" + service.address().port + "/solve",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal,
      },
    );
    assert.equal(res.status, 200);
    return res.json();
  });
  assert.deepEqual(await remote(limited), limitedPreview);
  await assert.rejects(createRemoteSolver(async () => result)(limited));
  await assert.rejects(
    createRemoteSolver(() => new Promise(() => {}))(limited, { timeoutMs: 5 }),
    { name: "TimeoutError" },
  );
} finally {
  service.close();
}

let freezeBooth = false;
const objects = createSceneSession(snap, {
  locked: (id) => freezeBooth && id === "object",
});
const objCmd = (...ops) => ({
  documentId: doc.id,
  baseRevision: objects.snapshot.geometryRevision,
  objects: ops,
});
const add = { op: "add", entity: booth };
const remove = { op: "remove", entityId: "object" };
const replace = {
  op: "replace",
  entity: { ...booth, name: "新展位", height: 3 },
};
assert.equal(objects.preview(objCmd(add)).entities.length, 3);
assert.equal(objects.snapshot.geometryRevision, 1);
objects.commit(objCmd(add));
objects.commit(objCmd(replace));
assert.throws(() =>
  objects.commit(objCmd(remove, { op: "remove", entityId: "r" })),
);
assert.equal(objects.snapshot.document.entities.at(-1).height, 3);
objects.commit(objCmd(remove));
freezeBooth = true;
assert.throws(() => objects.undo(4));
freezeBooth = false;
assert.equal(objects.undo(4).document.entities.at(-1).height, 3);
assert.deepEqual(objects.undo(5).document, extended);
assert.deepEqual(objects.undo(6).document, doc);
assert.deepEqual(objects.redo(7).document, extended);
const movedBooth = objects.commit({
  documentId: "d",
  baseRevision: 8,
  edits: [{ entityId: "object", position: { x: 1, y: 0, z: 1 }, rotation: 90 }],
});
assert.equal(objects.redo(9), movedBooth);
assert.equal(objects.undo(9).document.entities.at(-1).rotation, 0);
assert.throws(() =>
  objects.commit(objCmd({ ...replace, entity: { ...booth, outline: [] } })),
);
const adjacentJob = {
  ...input,
  rules: {
    tableBySeat: { 1: "A", 2: "B" },
    pairs: [{ left: "a", right: "b", kind: "adjacent" }],
    neighbors: [["1", "2"]],
  },
};
assert.equal(
  (await solveAllocation({ ...adjacentJob, locked: [input.candidates[2]] }))
    .cost,
  5,
);
await assert.rejects(
  solveAllocation({
    ...adjacentJob,
    locked: result.assignments,
    rules: { ...adjacentJob.rules, neighbors: [] },
  }),
);
await assert.rejects(
  solveAllocation({
    ...adjacentJob,
    rules: { ...adjacentJob.rules, neighbors: [["1", "3"]] },
  }),
);
const mixed = createSceneSession(snap);
const mixedResult = mixed.commit({ ...move, objects: [add] });
assert.throws(() => {
  mixedResult.document.entities[1].position.x = 100;
});
assert.deepEqual(mixed.undo(2).document, doc);
assert.deepEqual(mixed.redo(3).document, mixedResult.document);

import { createAssemblyIndex } from "../packages/venue-engine/src/scene.ts";
{
  const groups = [
    { id: "outer", name: "Main", members: ["inner", "r"] },
    { id: "inner", name: "侧台", members: ["z"] },
  ];
  const obstacle = {
    ...zone,
    id: "wall",
    rotation: 0,
    width: 2,
    depth: 2,
    position: { x: 6, y: 0, z: 0 },
  };
  let lock = false;
  const editor = createSceneSession(
    sceneSnapshot({ ...doc, entities: [...doc.entities, obstacle] }, 0),
    { locked: (id) => lock && id === "outer" },
  );
  const grouping = { documentId: "d", baseRevision: 0, groups };
  for (const invalid of [
    [...groups, { id: "loop", name: "", members: ["loop"] }],
    [...groups, { id: "other", name: "", members: ["r"] }],
    [{ id: "a", name: "", members: ["z"] }],
    [{ id: "g", name: "", members: ["unknown"] }],
  ]) {
    assert.throws(
      () => editor.commit({ ...grouping, groups: invalid }),
      /组合/,
    );
  }
  const combined = editor.commit(grouping);
  const index = createAssemblyIndex(combined);
  const move = index.plan("outer", {
    translation: { x: 3.95, y: 0, z: 0 },
    tolerance: 0.1,
  });
  assert.equal(move.command.edits.length, 2);
  assert.equal(move.collisions.length, 2);
  assert.equal(move.translation.x, 4);
  assert.throws(
    () =>
      index.plan("inner", {
        translation: { x: 5, y: 0, z: 0 },
        rejectCollisions: true,
      }),
    /碰撞/,
  );
  assert.deepEqual(
    index.plan("outer", { translation: { x: 5, y: 2, z: 0 } }).collisions,
    [],
  );
  const turn = index.plan("outer", {
    translation: { x: 1.12, y: 0, z: 0 },
    grid: 0.5,
    rotation: 90,
  });
  lock = true;
  assert.throws(() => editor.commit(turn.command), /锁定/);
  assert.throws(() => editor.undo(1), /锁定/);
  lock = false;
  assert.equal(editor.commit(turn.command).document.seats[0].position.x, -3);
  assert.throws(() => editor.commit(turn.command), /修订/);
  assert.deepEqual(editor.undo(2).document, combined.document);
  assert.equal(editor.undo(3).document.groups, undefined);
  assert.deepEqual(editor.redo(4).document.groups, groups);
}

import {
  serializeScene,
  restoreScene,
} from "../packages/venue-engine/src/scene.ts";
{
  const table = {
    ...zone,
    id: "round",
    kind: "table",
    width: 2,
    depth: 2,
    height: 1,
    rotation: 0,
    appearance: { tableShape: "circle" },
  };
  const desk = {
    ...table,
    id: "u",
    width: 8,
    appearance: {
      parts: [
        { id: "left", x: -3, z: 0, width: 1, depth: 4 },
        { id: "right", x: 3, z: 0, width: 1, depth: 4 },
      ],
    },
  };
  const pillar = {
    id: "pillar",
    floorId: "f",
    name: "柱",
    role: "obstacle",
    position: { x: 6, y: 0, z: 0 },
    width: 0.5,
    depth: 0.5,
    rotation: 45,
  };
  const base = sceneSnapshot(
    {
      ...doc,
      entities: [table, desk],
      features: [pillar],
      seats: [],
      groups: [
        { id: "a", name: "桌", members: ["round"] },
        { id: "b", name: "厅", members: ["a", "u"] },
      ],
    },
    5,
  );
  const text = serializeScene(base);
  const back = restoreScene(text, { documentId: "d", minimumRevision: 5 });
  assert.deepEqual(back, base);
  assert.throws(() =>
    restoreScene(text, { documentId: "d", minimumRevision: 6 }),
  );
  assert.throws(() =>
    restoreScene(text.replace('"members":["round"]', '"members":["b"]')),
  );
  const index = createAssemblyIndex(back);
  const at = (x, z = 0) => ({ translation: { x, y: 0, z } });
  assert.deepEqual(index.plan("a", at(0)).collisions, []);
  assert.equal(index.plan("round", at(2)).collisions[0].otherPartId, "right");
  assert.equal(index.plan("round", at(6)).collisions[0].feature, true);
  assert.equal(index.plan("round", at(7.2, 1.2)).collisions.length, 0);
  assert.equal(index.avoid("round", at(6), 0.25, 1), undefined);
  assert.equal(index.avoid("round", at(6), 0.25, 8).collisions.length, 0);
  assert.equal(index.plan(["a", "round", "u"], at(0)).command.edits.length, 2);
}

// Compare disputed pair assignments with all permutations and both orientations.
for (let trial = 0; trial < 60; trial++) {
  const people = ["a", "b", "c", "d", "e", "f"],
    seats = ["0", "1", "2", "3", "4", "5"];
  const candidates = people.flatMap((personId) =>
    seats.map((seatId) => ({
      personId,
      seatId,
      cost: Math.floor(random() * 9),
    })),
  );
  const job = {
    revision: "pairs",
    people,
    seats,
    candidates,
    rules: {
      pairs: [0, 2, 4].map((i) => ({
        left: people[i],
        right: people[i + 1],
        kind: "adjacent",
      })),
      neighbors: [
        ["0", "1"],
        ["2", "3"],
        ["4", "5"],
      ],
      tableBySeat: Object.fromEntries(seats.map((id) => [id, "T"])),
    },
  };
  const exact = (i, left) =>
    i === 6
      ? 0
      : Math.min(
          ...left.map((x) => {
            const score = (p, s) => candidates[6 * p + s].cost;
            return (
              Math.min(
                score(i, x) + score(i + 1, x + 1),
                score(i, x + 1) + score(i + 1, x),
              ) +
              exact(
                i + 2,
                left.filter((y) => y !== x),
              )
            );
          }),
        );
  const out = await solveAllocation(job);
  assert.equal(out.cost, exact(0, [0, 2, 4]));
  assert.equal(out.assignments.length, 6);
}

{
  const box = {
    ...zone,
    id: "box",
    kind: "stage",
    rotation: 0,
    width: 0.2,
    depth: 0.2,
    height: 1,
    position: { x: 1, y: 0, z: 3 },
  };
  const obstacle = {
    id: "thin",
    role: "obstacle",
    name: "柱",
    floorId: "f",
    position: { x: 2.333, y: 0, z: 3 },
    rotation: 0,
    width: 0.001,
    depth: 0.5,
  };
  const room = { origin: "northwest-floor", width: 10, depth: 8, height: 3 };
  const index = createAssemblyIndex(
    sceneSnapshot(
      { ...doc, room, entities: [box], seats: [], features: [obstacle] },
      0,
    ),
  );
  const go = (x, z = 0) => ({ translation: { x, y: 0, z } });
  assert.equal(index.plan("box", go(4)).collisions.length, 0);
  assert.equal(
    index.plan("box", { ...go(4), continuous: true }).collisions[0].reason,
    "path",
  );
  assert.equal(
    index.plan("box", { ...go(0, 2), continuous: true }).collisions.length,
    0,
  );
  assert.equal(index.plan("box", go(-1)).collisions[0].reason, "room");
  assert.equal(
    index.plan("box", { ...go(0), roomMargin: 1 }).collisions[0].reason,
    "room",
  );
  assert.equal(
    index.plan("box", { ...go(0), translation: { x: 0, y: 2.1, z: 0 } })
      .collisions[0].reason,
    "room",
  );
  const pivot = { x: 2.333, z: 3 };
  const bar = { ...box, position: { ...pivot, y: 0 }, width: 3, depth: 0.1 };
  const spin = createAssemblyIndex(
    sceneSnapshot(
      {
        ...doc,
        room,
        entities: [bar],
        seats: [],
        features: [{ ...obstacle, position: { ...obstacle.position, z: 4 } }],
      },
      0,
    ),
  );
  assert.equal(
    spin.plan("box", { ...go(0), rotation: 180, continuous: true })
      .collisions[0].otherId,
    "thin",
  );
  const chairs = [
    { ...seat, entityId: "box", position: { x: 1, y: 0, z: 4 } },
    { ...seat, id: "b", entityId: "two", position: { x: 2, y: 0, z: 4 } },
  ];
  const seating = createAssemblyIndex(
    sceneSnapshot(
      {
        ...doc,
        room,
        entities: [box, { ...box, id: "two", position: { x: 5, y: 0, z: 3 } }],
        seats: chairs,
      },
      1,
    ),
  );
  assert.equal(
    seating.plan("box", { ...go(0.5), seatRadius: 0.2, seatClearance: 0.15 })
      .collisions[0].otherSeatId,
    "b",
  );
  assert.equal(
    seating.plan("box", {
      ...go(2),
      seatRadius: 0.2,
      seatClearance: 0.15,
      continuous: true,
    }).collisions[0].swept,
    true,
  );
  assert.throws(() => seating.plan("box", { ...go(2), seatRadius: -1 }));
}
import {
  adjacentRun,
  solveWithDiagnostics,
} from "../packages/venue-engine/src/seating.ts";
{
  const people = ["a", "b", "c", "d", "e", "f"],
    seats = people;
  const rules = {
    pairs: [
      ...adjacentRun(people.slice(0, 3)),
      ...adjacentRun(people.slice(3)),
    ],
    neighbors: seats.slice(1).map((s, i) => [seats[i], s]),
    tableBySeat: Object.fromEntries(seats.map((s) => [s, "row"])),
  };
  assert.throws(() => adjacentRun(["a", "a"]));
  for (let seed = 0; seed < 12; seed++) {
    const cost = (i, j) => ((seed + 3) * (i + 1) * (j + 2) + i) % 11;
    const request = {
      revision: "runs",
      people,
      seats,
      rules,
      candidates: people.flatMap((personId, i) =>
        seats.map((seatId, j) => ({ personId, seatId, cost: cost(i, j) })),
      ),
    };
    const out = await solveWithDiagnostics(request);
    const permutations = [];
    for (const first of [0, 3])
      for (const a of [1, -1])
        for (const b of [1, -1])
          permutations.push(
            [
              first + 1 - a,
              first + 1,
              first + 1 + a,
              4 - first - b,
              4 - first,
              4 - first + b,
            ].reduce((s, j, i) => s + cost(i, j), 0),
          );
    assert.equal(out.complete, true);
    assert.equal(out.preview.cost, Math.min(...permutations));
  }
  const impossible = {
    revision: "blocked",
    people,
    seats,
    rules,
    candidates: people.map((personId, i) => ({
      personId,
      seatId: seats[[0, 2, 1, 3, 4, 5][i]],
      cost: 0,
    })),
  };
  const partial = await solveWithDiagnostics(impossible);
  assert.equal(partial.complete, false);
  assert.ok(partial.witnesses.some((w) => w.reason === "no-adjacent-edge"));
  await assert.rejects(solveWithDiagnostics(impossible, { timeoutMs: 0 }), {
    name: "TimeoutError",
  });
}
import { diagnoseAllocation } from "../packages/venue-engine/src/seating.ts";
{
  const input = {
    revision: "blocked",
    people: ["A", "B", "C"],
    seats: ["1", "2", "3"],
    candidates: [
      { personId: "A", seatId: "1", cost: 0 },
      { personId: "B", seatId: "1", cost: 0 },
      { personId: "C", seatId: "2", cost: 0 },
      { personId: "C", seatId: "3", cost: 0 },
    ],
  };
  assert.deepEqual(diagnoseAllocation(input), [
    { reason: "subset-capacity", people: ["B", "A"], seatCount: 1 },
  ]);
  assert.equal(
    diagnoseAllocation({ ...input, locked: [input.candidates[0]] })[0].reason,
    "reserved",
  );
  input.candidates.push({ personId: "A", seatId: "2", cost: 0 });
  assert.deepEqual(diagnoseAllocation(input), []);
}
