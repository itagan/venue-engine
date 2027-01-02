import { createSceneSync } from "../../packages/venue-model/src/scene-sync";
import { describe, expect, it } from "vitest";
import { toVenueDocument } from "@itagan/venue-model";
import { block } from "@itagan/venue-placement";
import {
  createSceneSession,
  createVisualFeed,
  reviewSceneCommand,
  sceneSnapshot,
} from "../../packages/venue-engine/src/session";
import { isVenueError } from "@itagan/venue-geometry";

function makeDoc() {
  return toVenueDocument({
    id: "plan-1",
    name: "Test Hall",
    version: 1,
    metersPerUnit: 0.05,
    bands: [{ id: "b1", name: "Standard", color: "#3b82f6" }],
    areas: [
      {
        id: "a1",
        name: "Main",
        elevation: 0,
        blocks: [
          block("rows", "R1", 0, 0, "b1", { rows: 2, cols: 3 }),
          block("stage", "Stage", 0, -100, "b1", { w: 120, h: 40 }),
        ],
      },
    ],
  });
}

describe("sceneSnapshot", () => {
  it("clones and deeply freezes documents without mutating the source", () => {
    const doc = makeDoc();
    const snap = sceneSnapshot(doc, 1);

    expect(snap.geometryRevision).toBe(1);
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap.document)).toBe(true);
    expect(Object.isFrozen(snap.document.entities)).toBe(true);
    expect(Object.isFrozen(snap.document.entities[0].position)).toBe(true);
    expect(Object.isFrozen(snap.document.seats)).toBe(true);
    expect(Object.isFrozen(snap.document.seats[0].position)).toBe(true);
    expect(Object.isFrozen(doc)).toBe(false);
    expect(snap.document).not.toBe(doc);
  });

  it("rejects negative or non-integer revisions", () => {
    const doc = makeDoc();
    expect(() => sceneSnapshot(doc, -1)).toThrow();
    expect(() => sceneSnapshot(doc, 1.5)).toThrow();
  });
});

describe("createSceneSession", () => {
  it("commits pose edits, moves child seats, and supports undo/redo", () => {
    const doc = makeDoc();
    const rowEntity = doc.entities.find((e) => e.kind === "rows")!;
    const childSeat = doc.seats.find((s) => s.entityId === rowEntity.id)!;
    const initialSeatX = childSeat.position.x;

    const session = createSceneSession(sceneSnapshot(doc, 0));
    const cmd = {
      documentId: doc.id,
      baseRevision: 0,
      edits: [
        {
          entityId: rowEntity.id,
          position: {
            x: rowEntity.position.x + 10,
            y: rowEntity.position.y,
            z: rowEntity.position.z,
          },
          rotation: rowEntity.rotation,
        },
      ],
    };

    const previewed = session.preview(cmd);
    expect(
      previewed.seats.find((s) => s.id === childSeat.id)!.position.x,
    ).toBeCloseTo(initialSeatX + 10, 6);
    expect(session.snapshot.geometryRevision).toBe(0);

    const committed = session.commit(cmd);
    expect(committed.geometryRevision).toBe(1);
    expect(committed.change).toMatchObject({
      baseRevision: 0,
      revision: 1,
      entityIds: expect.arrayContaining([rowEntity.id]),
      seatIds: expect.arrayContaining([childSeat.id]),
    });
    expect(
      committed.document.seats.find((s) => s.id === childSeat.id)!.position.x,
    ).toBeCloseTo(initialSeatX + 10, 6);

    const undone = session.undo(1);
    expect(undone.geometryRevision).toBe(2);
    expect(
      undone.document.seats.find((s) => s.id === childSeat.id)!.position.x,
    ).toBeCloseTo(initialSeatX, 6);

    const redone = session.redo(2);
    expect(redone.geometryRevision).toBe(3);
    expect(
      redone.document.seats.find((s) => s.id === childSeat.id)!.position.x,
    ).toBeCloseTo(initialSeatX + 10, 6);
  });

  it("rejects mismatched revisions and locked entity edits with VenueError", () => {
    const doc = makeDoc();
    const rowEntity = doc.entities.find((e) => e.kind === "rows")!;
    const session = createSceneSession(sceneSnapshot(doc, 5), {
      locked: (id) => id === rowEntity.id,
    });

    try {
      session.commit({
        documentId: doc.id,
        baseRevision: 4,
        edits: [
          {
            entityId: rowEntity.id,
            position: rowEntity.position,
            rotation: 0,
          },
        ],
      });
      expect.unreachable("should throw REVISION_MISMATCH");
    } catch (err) {
      expect(isVenueError(err, "REVISION_MISMATCH")).toBe(true);
    }

    try {
      session.commit({
        documentId: doc.id,
        baseRevision: 5,
        edits: [
          {
            entityId: rowEntity.id,
            position: { x: 100, y: 0, z: 0 },
            rotation: 0,
          },
        ],
      });
      expect.unreachable("should throw ENTITY_LOCKED");
    } catch (err) {
      expect(isVenueError(err, "ENTITY_LOCKED")).toBe(true);
    }
  });

  it("supports seat component edits and reviewSceneCommand conflict review", () => {
    const doc = makeDoc();
    const seat = doc.seats[0];
    const stage = doc.entities.find((e) => e.kind === "stage")!;
    const before = sceneSnapshot(doc, 0);
    // Advance unrelated stage entity on the latest snapshot.
    const latestSession = createSceneSession(before);
    const latest = latestSession.commit({
      documentId: doc.id,
      baseRevision: 0,
      edits: [
        {
          entityId: stage.id,
          position: { x: stage.position.x + 5, y: 0, z: stage.position.z },
          rotation: 0,
        },
      ],
    });

    const seatCmd = {
      documentId: doc.id,
      baseRevision: 0,
      components: [
        {
          kind: "seat" as const,
          seatId: seat.id,
          position: {
            x: seat.position.x + 1,
            y: seat.position.y,
            z: seat.position.z,
          },
          rotation: seat.rotation,
        },
      ],
    };
    const reviewed = reviewSceneCommand(before, latest, seatCmd);
    expect(reviewed.command.baseRevision).toBe(latest.geometryRevision);
    expect(reviewed.command.components?.[0].kind).toBe("seat");
  });

  it("supports object add/replace/remove lifecycle for custom x- entities", () => {
    const doc = makeDoc();
    const session = createSceneSession(sceneSnapshot(doc, 0));
    const addedEntity = {
      id: "obj-1",
      floorId: doc.floors[0].id,
      kind: "x-podium" as const,
      name: "Podium",
      position: { x: 50, y: 0, z: 50 },
      rotation: 0,
      width: 2,
      depth: 2,
      height: 1,
      outline: [
        { x: 49, y: 0, z: 49 },
        { x: 51, y: 0, z: 49 },
        { x: 51, y: 0, z: 51 },
        { x: 49, y: 0, z: 51 },
      ],
      extension: { type: "podium", version: 1, fields: {} },
    };
    const s1 = session.commit({
      documentId: doc.id,
      baseRevision: 0,
      objects: [{ op: "add", entity: addedEntity }],
    });
    expect(s1.document.entities.some((e) => e.id === "obj-1")).toBe(true);

    const s2 = session.commit({
      documentId: doc.id,
      baseRevision: 1,
      objects: [
        { op: "replace", entity: { ...addedEntity, name: "Podium Updated" } },
      ],
    });
    expect(s2.document.entities.find((e) => e.id === "obj-1")?.name).toBe(
      "Podium Updated",
    );

    const s3 = session.commit({
      documentId: doc.id,
      baseRevision: 2,
      objects: [{ op: "remove", entityId: "obj-1" }],
    });
    expect(s3.document.entities.some((e) => e.id === "obj-1")).toBe(false);
  });

  it("I2/E2: blocks add/replace targeting a locked layer and exposes structured error context", () => {
    const doc = makeDoc();
    doc.layers = [
      { id: "layer-open", name: "Open", locked: false },
      { id: "layer-locked", name: "Locked", locked: true },
    ];
    const makeObj = (id: string, layerId: string) => ({
      id,
      floorId: doc.floors[0].id,
      layerId,
      kind: "x-podium" as const,
      name: id,
      position: { x: 10, y: 0, z: 10 },
      rotation: 0,
      width: 2,
      depth: 2,
      height: 1,
      outline: [
        { x: 9, y: 0, z: 9 },
        { x: 11, y: 0, z: 9 },
        { x: 11, y: 0, z: 11 },
        { x: 9, y: 0, z: 11 },
      ],
      extension: { type: "podium", version: 1, fields: {} },
    });
    doc.entities.push(
      makeObj("obj-open", "layer-open"),
      makeObj("obj-locked", "layer-locked"),
    );

    const session = createSceneSession(sceneSnapshot(doc, 0));

    // 1. Adding an entity into a locked layer throws ENTITY_LOCKED with entityId & layerId
    try {
      session.commit({
        documentId: doc.id,
        baseRevision: 0,
        objects: [{ op: "add", entity: makeObj("obj-new", "layer-locked") }],
      });
      expect.unreachable("should throw ENTITY_LOCKED on add");
    } catch (err) {
      expect(isVenueError(err, "ENTITY_LOCKED")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("obj-new");
        expect(err.context?.layerId).toBe("layer-locked");
      }
    }

    // 2. Replacing an unlocked entity to move it into a locked layer throws ENTITY_LOCKED
    try {
      session.commit({
        documentId: doc.id,
        baseRevision: 0,
        objects: [
          { op: "replace", entity: makeObj("obj-open", "layer-locked") },
        ],
      });
      expect.unreachable("should throw ENTITY_LOCKED on replace into locked");
    } catch (err) {
      expect(isVenueError(err, "ENTITY_LOCKED")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("obj-open");
        expect(err.context?.layerId).toBe("layer-locked");
      }
    }

    // 3. Replacing a locked entity out to an unlocked layer or removing it still throws ENTITY_LOCKED
    try {
      session.commit({
        documentId: doc.id,
        baseRevision: 0,
        objects: [
          { op: "replace", entity: makeObj("obj-locked", "layer-open") },
        ],
      });
      expect.unreachable("should throw ENTITY_LOCKED on replace out of locked");
    } catch (err) {
      expect(isVenueError(err, "ENTITY_LOCKED")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("obj-locked");
        expect(err.context?.layerId).toBe("layer-locked");
      }
    }

    try {
      session.commit({
        documentId: doc.id,
        baseRevision: 0,
        objects: [{ op: "remove", entityId: "obj-locked" }],
      });
      expect.unreachable("should throw ENTITY_LOCKED on remove");
    } catch (err) {
      expect(isVenueError(err, "ENTITY_LOCKED")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("obj-locked");
        expect(err.context?.layerId).toBe("layer-locked");
      }
    }

    // 4. Unlocking the layer allows add / replace / remove normally
    const unlockedDoc = structuredClone(doc);
    unlockedDoc.layers![1].locked = false;
    const unlockedSession = createSceneSession(sceneSnapshot(unlockedDoc, 0));
    const s1 = unlockedSession.commit({
      documentId: unlockedDoc.id,
      baseRevision: 0,
      objects: [{ op: "add", entity: makeObj("obj-new", "layer-locked") }],
    });
    expect(s1.document.entities.some((e) => e.id === "obj-new")).toBe(true);

    // 5. Structured error context on REVISION_MISMATCH and missing entity/seat
    try {
      unlockedSession.commit({
        documentId: unlockedDoc.id,
        baseRevision: 0,
        objects: [{ op: "remove", entityId: "obj-new" }],
      });
      expect.unreachable("should throw REVISION_MISMATCH");
    } catch (err) {
      expect(isVenueError(err, "REVISION_MISMATCH")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.baseRevision).toBe(0);
        expect(err.context?.currentRevision).toBe(1);
      }
    }

    try {
      unlockedSession.commit({
        documentId: unlockedDoc.id,
        baseRevision: 1,
        components: [
          {
            kind: "seat",
            seatId: "missing-seat",
            position: { x: 0, y: 0, z: 0 },
            rotation: 0,
          },
        ],
      });
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.seatId).toBe("missing-seat");
      }
    }

    // 6. undo/redo restoring structural changes are also blocked when target entity is locked
    let dynamicLocked = false;
    const dynSession = createSceneSession(sceneSnapshot(unlockedDoc, 0), {
      locked: (id) => dynamicLocked && id === "obj-dyn",
    });
    const d1 = dynSession.commit({
      documentId: unlockedDoc.id,
      baseRevision: 0,
      objects: [{ op: "add", entity: makeObj("obj-dyn", "layer-open") }],
    });
    dynamicLocked = true;
    try {
      dynSession.undo(d1.geometryRevision);
      expect.unreachable("should throw ENTITY_LOCKED on undo");
    } catch (err) {
      expect(isVenueError(err, "ENTITY_LOCKED")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("obj-dyn");
      }
    }
    dynamicLocked = false;
    const d2 = dynSession.undo(d1.geometryRevision);
    dynamicLocked = true;
    try {
      dynSession.redo(d2.geometryRevision);
      expect.unreachable("should throw ENTITY_LOCKED on redo");
    } catch (err) {
      expect(isVenueError(err, "ENTITY_LOCKED")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("obj-dyn");
      }
    }
  });
});

describe("createVisualFeed", () => {
  it("applies full/incremental batches and flags stale or out-of-order updates", () => {
    const doc = makeDoc();
    const seatId = doc.seats[0].id;
    let lastFull = 0;
    let lastPatch = 0;
    const feed = createVisualFeed(doc.id, {
      setSeatStates: (states) => {
        lastFull = states.size;
      },
      patchSeatStates: (changes) => {
        lastPatch = [...changes].length;
      },
    });

    expect(feed.revision).toBe(-1);
    expect(
      feed.push({ scope: doc.id, revision: 1, changes: [[seatId, null]] }),
    ).toBe("resync");
    expect(
      feed.push(
        {
          scope: doc.id,
          revision: 1,
          changes: [[seatId, { color: "#ff0000" }]],
        },
        true,
      ),
    ).toBe("applied");
    expect(lastFull).toBe(1);
    expect(feed.revision).toBe(1);
    expect(
      feed.push({
        scope: doc.id,
        revision: 2,
        changes: [[seatId, { color: "#00ff00" }]],
      }),
    ).toBe("applied");
    expect(lastPatch).toBe(1);
    expect(feed.push({ scope: doc.id, revision: 1, changes: [] })).toBe(
      "stale",
    );
    expect(feed.push({ scope: doc.id, revision: 5, changes: [] })).toBe(
      "resync",
    );
  });
});

it("rejects reentrant updates and resets without rolling back revisions", () => {
  const batch = (revision: number) => ({ scope: "A", revision, changes: [] });
  const feed = createVisualFeed("A", {
    setSeatStates() {},
    patchSeatStates() {
      for (const nested of [
        () => feed.push(batch(3), true),
        () => feed.reset("B"),
      ]) {
        expect(nested).toThrow(expect.objectContaining({ code: "CONFLICT" }));
      }
    },
  });
  feed.push(batch(1), true);
  expect(feed.push(batch(2))).toBe("applied");
  expect(feed.scope).toBe("A");
  expect(feed.revision).toBe(2);
  expect(feed.push(batch(3))).toBe("applied");
  expect(feed.revision).toBe(3);
});

it("requires a full recovery after a partially delivered batch", () => {
  const feed = createVisualFeed("A", {
    setSeatStates() {},
    patchSeatStates() {
      throw Error("offline");
    },
  });
  const batch = { scope: "A", revision: 2, changes: [] };
  feed.push({ ...batch, revision: 1 }, true);
  expect(() => feed.push(batch)).toThrow("offline");
  expect(feed.revision).toBe(1);
  expect(feed.requiredSnapshotRevision).toBe(2);
  expect(feed.push(batch)).toBe("resync");
  expect(feed.push(batch, true)).toBe("applied");
  expect(feed.requiredSnapshotRevision).toBeUndefined();
  feed.reset("B");
  expect(() => feed.push(batch, true)).toThrow();
  expect(feed.revision).toBe(-1);
});

it("coalesces resync notifications while rejecting snapshots behind the latest gap", () => {
  const batch = (revision: number, scope = "A") => ({
    scope,
    revision,
    changes: [],
  });
  const notices: [string, number, number][] = [];
  const feed = createVisualFeed(
    "A",
    {
      setSeatStates() {},
      patchSeatStates() {},
    },
    {
      onResync(scope, last, minimum) {
        notices.push([scope, last, minimum]);
        expect(feed.requiredSnapshotRevision).toBe(minimum);
        expect(() => feed.push(batch(minimum), true)).toThrow(
          expect.objectContaining({ code: "CONFLICT" }),
        );
        expect(() => feed.reset()).toThrow(
          expect.objectContaining({ code: "CONFLICT" }),
        );
      },
    },
  );
  expect(feed.requiredSnapshotRevision).toBe(0);
  expect(feed.push(batch(0))).toBe("resync");
  expect(feed.push(batch(0), true)).toBe("applied");
  expect(feed.requiredSnapshotRevision).toBeUndefined();
  expect(feed.push(batch(3))).toBe("resync");
  expect(feed.push(batch(4))).toBe("resync");
  expect(feed.push(batch(3), true)).toBe("resync");
  expect(feed.push(batch(0))).toBe("stale");
  expect(feed.requiredSnapshotRevision).toBe(4);
  expect(notices).toEqual([
    ["A", -1, 0],
    ["A", 0, 3],
  ]);
  expect(feed.push(batch(4), true)).toBe("applied");
  expect(feed.push(batch(5))).toBe("applied");
  expect(feed.push(batch(7))).toBe("resync");
  feed.reset("B");
  expect(feed.requiredSnapshotRevision).toBe(0);
  expect(() => feed.push(batch(8), true)).toThrow(
    expect.objectContaining({ code: "INVALID_ARGUMENT" }),
  );
  expect(feed.push(batch(1, "B"))).toBe("resync");
  expect(notices.slice(-2)).toEqual([
    ["A", 5, 7],
    ["B", -1, 1],
  ]);
});

it("keeps the recovery watermark when a notification throws and allows retry", () => {
  let attempts = 0;
  const feed = createVisualFeed(
    "A",
    {
      setSeatStates() {},
      patchSeatStates() {},
    },
    {
      onResync() {
        if (++attempts === 1) throw Error("request failed");
      },
    },
  );
  const batch = { scope: "A", revision: 2, changes: [] };
  expect(() => feed.push(batch)).toThrow("request failed");
  expect(feed.revision).toBe(-1);
  expect(feed.requiredSnapshotRevision).toBe(2);
  expect(feed.push(batch)).toBe("resync");
  expect(attempts).toBe(2);
  expect(feed.push(batch, true)).toBe("applied");
});

describe("geometry and visual replay", () => {
  function fixture(strictGeometry = false) {
    const document = makeDoc();
    const input = { document, draftId: "A:1" };
    const calls: number[] = [];
    const mismatches: number[] = [];
    let failGeometry = false,
      failVisual = false;
    const states = new Map<string, number>();
    const sync = createSceneSync({
      strictGeometry,
      onGeometryMismatch: (_, n) => mismatches.push(n),
      replaceGeometry(doc) {
        if (failGeometry) throw Error("geometry");
        calls.push(doc.seats[0].position.x);
        states.clear();
      },
      patchMarkers() {},
      patchSeatStates(delta) {
        for (const [id, state] of delta) {
          if (state) states.set(id, state.flags!);
          else states.delete(id);
          if (failVisual) throw Error("visual");
        }
      },
    });
    const frame = {
      seatStates: new Map([[document.seats[0].id, { flags: 1 }]]),
    };
    return {
      input,
      frame,
      sync,
      states,
      calls,
      mismatches,
      fail(g: boolean, v: boolean) {
        failGeometry = g;
        failVisual = v;
      },
    };
  }
  it("detects in-place seat moves, equal copies and a reopened scene", () => {
    const { input, sync, frame, calls, states } = fixture();
    const seats = input.document.seats;
    const first = seats[0].position.x;
    expect(sync.update(frame, input)).toBe(true);
    expect(sync.update(frame, structuredClone(input))).toBe(false);
    seats[0].position.x += 1;
    expect(sync.update(frame, input)).toBe(true);
    expect(states.get(seats[0].id)).toBe(1);
    sync.update(frame, { ...input, draftId: "A:2" });
    expect(calls).toEqual([first, first + 1, first + 1]);
    sync.reset();
    expect(sync.update(frame, input)).toBe(true);
  });
  it.each([true, false])(
    "separates preview sequence and revision in strict=%s",
    (strict) => {
      const { input, sync, frame, mismatches } = fixture(strict);
      const next = { ...input, geometryRevision: 3, previewSequence: 0 };
      sync.update(frame, next);
      next.document.seats[0].position.x++;
      expect(sync.update(frame, next)).toBe(strict);
      next.previewSequence++;
      expect(sync.update(frame, next)).toBe(true);
      expect(mismatches).toEqual(strict ? [3] : []);
      expect(sync.update(frame, input)).toBe(true);
      expect(() =>
        sync.update(frame, { ...next, geometryRevision: -1 }),
      ).toThrow();
    },
  );
  it("retries failed geometry, then only the failed channel", () => {
    const { input, sync, frame, fail, calls, states } = fixture();
    fail(true, false);
    expect(() => sync.update(frame, input)).toThrow("geometry");
    fail(false, true);
    expect(() => sync.update(frame, input)).toThrow("visual");
    fail(false, false);
    expect(sync.update(frame, input)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(states.size).toBe(1);
    expect(sync.update(frame, input)).toBe(false);
  });
});

describe("geometry-scoped replay", () => {
  it("keeps optional fields when the host supplies reactive proxies", () => {
    const document = makeDoc();
    document.room = undefined;
    let mounts = 0;
    const sync = createSceneSync({
      replaceGeometry() {
        mounts++;
      },
      patchMarkers() {},
      patchSeatStates() {},
    });
    const input = { draftId: "a", document: new Proxy(document, {}) };
    sync.update({}, input);
    expect(sync.update({}, input)).toBe(false);
    expect(mounts).toBe(1);
  });
  it("fences writes after partial geometry replacement and replays the previous revision", () => {
    const document = makeDoc();
    const previous = { document, draftId: "A", geometryRevision: 0 };
    const broken = structuredClone(previous);
    broken.geometryRevision = 1;
    broken.document.seats[0].id = "replacement";
    const id = document.seats[0].id;
    let geometryId = "";
    const rendered = new Map<string, number>();
    const target = {
      replaceGeometry(next: typeof document) {
        geometryId = next.seats[0].id;
        rendered.clear();
        if (geometryId === "replacement") throw Error("after geometry write");
      },
      patchMarkers() {},
      patchSeatStates(
        changes: Iterable<readonly [string, { flags?: number } | null]>,
      ) {
        for (const [id, value] of changes)
          if (value) rendered.set(id, value.flags!);
          else rendered.delete(id);
      },
    };
    const sync = createSceneSync(target);
    const frame = { seatStates: new Map([[id, { flags: 1 }]]) };
    sync.update(frame, previous);
    expect(() => sync.update({}, broken)).toThrow("after geometry write");
    expect(geometryId).toBe("replacement");
    expect(sync.snapshot().seatStates).toEqual(frame.seatStates);
    const candidate = { ...target };
    for (const op of [
      () => sync.snapshot({ requireConfirmed: true }),
      () => sync.seatStates.snapshot({ requireConfirmed: true }),
      () => sync.fork(candidate),
      () => sync.update(frame),
      () => sync.patch({}),
      () => sync.seatStates.patch([[id, { flags: 9 }]]),
      () => sync.markers.clear(),
    ])
      expect(op).toThrow(expect.objectContaining({ code: "CONFLICT" }));
    expect(rendered.size).toBe(0);
    expect(sync.update(frame, previous)).toBe(true);
    expect(geometryId).toBe(id);
    expect(rendered.get(id)).toBe(1);
    const forked = sync.fork(candidate);
    expect(forked.seatStates.patch([["replacement", { flags: 7 }]])).toBe(
      false,
    );
    expect(forked.update(frame, previous)).toBe(false);
  });

  it("drops stale anchors and states on same-count replacement and retry", () => {
    const document = makeDoc();
    const id = document.seats[0].id;
    const input = { draftId: "a", document };
    const sync = createSceneSync({
      replaceGeometry() {},
      patchMarkers() {},
      patchSeatStates() {},
    });
    const frame = {
      markers: new Map([
        ["m", { id: "m", label: "a", anchor: { kind: "seat" as const, id } }],
      ]),
      seatStates: new Map([
        [id, { flags: 1 }],
        [document.entities[0].id, { flags: 2 }],
      ]),
      seatOverlays: new Map([[id, { label: "S" }]]),
    };
    sync.update(frame, input);
    expect(sync.snapshot().seatStates.has(id)).toBe(true);
    document.seats[0].id = "fresh";
    sync.update(frame, input);
    expect([...sync.snapshot().seatStates.keys()]).toEqual([
      document.entities[0].id,
    ]);
    expect(sync.snapshot().seatOverlays.size).toBe(0);
    expect(sync.snapshot().markers.size).toBe(0);
    expect(sync.update(frame, input)).toBe(false);
    expect(sync.seatStates.patch([[id, { flags: 1 }]])).toBe(false);
    expect(sync.patch({ markers: frame.markers })).toBe(false);
    expect(sync.patch({ seatStates: [["fresh", { flags: 1 }]] })).toBe(true);
    sync.reset();
    expect(sync.patch({ seatStates: [[id, { flags: 1 }]] })).toBe(true);
  });
});

it("keeps the last value per ID in a full feed including tombstones", () => {
  let state: ReadonlyMap<string, { flags?: number }> = new Map();
  const feed = createVisualFeed("a", {
    setSeatStates: (v) => {
      state = v;
    },
    patchSeatStates() {},
  });
  feed.push(
    {
      scope: "a",
      revision: 0,
      changes: [
        ["gone", { flags: 1 }],
        ["kept", null],
        ["gone", null],
        ["kept", { flags: 2 }],
      ],
    },
    true,
  );
  expect([...state]).toEqual([["kept", { flags: 2 }]]);
});

it("rejects a foreign scope without consuming recovery or mutating the target", () => {
  const writes: string[] = [],
    requests: number[] = [];
  const feed = createVisualFeed(
    "A",
    {
      setSeatStates() {
        writes.push("full");
      },
      patchSeatStates() {
        writes.push("patch");
      },
    },
    { onResync: (_, __, revision) => requests.push(revision) },
  );
  const batch = (scope: string, revision: number) => ({
    scope,
    revision,
    changes: [],
  });
  feed.push(batch("A", 1), true);
  expect(feed.push(batch("A", 4))).toBe("resync");
  for (const full of [false, true])
    for (const invalid of [
      batch("B", 0),
      batch("B", 100),
      batch("A", -1),
      batch("A", 1.5),
      batch("A", Number.MAX_SAFE_INTEGER + 1),
    ])
      expect(() => feed.push(invalid, full)).toThrow(
        expect.objectContaining({ code: "INVALID_ARGUMENT" }),
      );
  expect(feed.revision).toBe(1);
  expect(feed.requiredSnapshotRevision).toBe(4);
  expect(feed.push(batch("A", 3), true)).toBe("resync");
  expect(requests).toEqual([4]);
  expect(writes).toEqual(["full"]);
  expect(feed.push(batch("A", 4), true)).toBe("applied");
  expect(feed.push(batch("A", 5))).toBe("applied");
  expect(writes).toEqual(["full", "full", "patch"]);
});

it("isolates preview and rejects writes from policy callbacks even on failure", () => {
  const doc = makeDoc();
  const e = doc.entities[0];
  const command = {
    documentId: doc.id,
    baseRevision: 0,
    edits: [
      { entityId: e.id, position: { ...e.position, x: 10 }, rotation: 0 },
    ],
  };
  let nested = false;
  const session = createSceneSession(sceneSnapshot(doc, 0), {
    validate() {
      if (!nested) {
        nested = true;
        session.commit(command);
      }
      return [];
    },
  });
  expect(() => session.preview(command)).toThrow(
    expect.objectContaining({ code: "CONFLICT" }),
  );
  expect(session.snapshot.geometryRevision).toBe(0);
  session.commit(command);
  expect(session.undo(1).document).toEqual(doc);
});

function partFixture() {
  const doc = makeDoc();
  const entity = {
    id: "stand",
    floorId: "a1",
    kind: "object" as const,
    name: "Stand",
    position: { x: 0, y: 0, z: 0 },
    width: 1,
    depth: 1,
    height: 1,
    rotation: 0,
    outline: [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
    ],
    appearance: {
      color: "#123456",
      parts: [{ id: "leg", x: 0, z: 0, width: 1, depth: 1 }],
    },
    extension: { type: "stand", version: 1, fields: {} },
  };
  doc.entities.push(entity);
  return { doc, entity, base: { documentId: doc.id, baseRevision: 0 } };
}
it("checks named parts on both sides of structural commands and history", () => {
  const { doc, entity, base } = partFixture();
  let locked = "leg";
  const session = createSceneSession(sceneSnapshot(doc, 0), {
    lockedPart: (id, p) => id === entity.id && p === locked,
  });
  const replacement = structuredClone(entity);
  replacement.appearance.parts[0].id = "cap";
  const cmd = {
    ...base,
    objects: [{ op: "replace" as const, entity: replacement }],
  };
  expect(() => session.preview(cmd)).toThrow(
    expect.objectContaining({ code: "PART_LOCKED" }),
  );
  expect(() =>
    session.commit({
      ...base,
      objects: [{ op: "remove", entityId: entity.id }],
    }),
  ).toThrow(/锁定/);
  locked = "cap";
  expect(() => session.commit(cmd)).toThrow(/锁定/);
  locked = "";
  const saved = session.commit(cmd);
  locked = "leg";
  expect(() => session.undo(1)).toThrow(/锁定/);
  expect(session.snapshot).toBe(saved);
  locked = "";
  session.undo(1);
  locked = "cap";
  expect(() => session.redo(2)).toThrow(/锁定/);
  locked = "";
  session.redo(2);
  expect(session.view.geometryRevision).toBe(3);
});
it("rejects nested membership changes involving locked layers even without a host policy", () => {
  const { doc, base, entity } = partFixture();
  doc.layers = [{ id: "reserved", name: "Locked", locked: true }];
  doc.entities.at(-1)!.layerId = "reserved";
  doc.groups = [{ id: "inner", name: "I", members: [entity.id] }];
  const session = createSceneSession(sceneSnapshot(doc, 0));
  expect(() =>
    session.commit({
      ...base,
      groups: [...doc.groups!, { id: "outer", name: "O", members: ["inner"] }],
    }),
  ).toThrow(expect.objectContaining({ code: "ENTITY_LOCKED" }));
  expect(session.view.geometryRevision).toBe(0);
});
it("rejects non-object kinds on incoming object edits", () => {
  const { doc, base, entity } = partFixture();
  const session = createSceneSession(sceneSnapshot(doc, 0));
  for (const op of ["add", "replace"] as const)
    expect(() =>
      session.commit({
        ...base,
        objects: [
          {
            op,
            entity: {
              ...entity,
              id: op === "add" ? "new" : entity.id,
              kind: "rows",
            },
          },
        ],
      }),
    ).toThrow();
});
