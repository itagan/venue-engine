import { describe, it, expect, vi } from "vitest";
import {
  createSceneSync,
  type SceneSyncTarget,
  type SceneSyncPatch,
} from "../../packages/venue-model/src/scene-sync";
import {
  createSeatStateSync,
  type SeatVisualState,
  type SeatOverlay,
} from "../../packages/venue-model/src/seat-state";
import type { VenueMarker } from "../../packages/venue-model/src/markers";

function apply<T>(
  values: Map<string, T>,
  changes: Iterable<readonly [string, T | null]>,
) {
  for (const [id, value] of changes)
    if (value === null) values.delete(id);
    else values.set(id, value);
}
function renderer(overlays = true) {
  const markers = new Map<string, VenueMarker>();
  const seatStates = new Map<string, SeatVisualState>();
  const seatOverlays = new Map<string, SeatOverlay>();
  const target: SceneSyncTarget = {
    patchMarkers: (delta) => apply(markers, delta),
    patchSeatStates: (delta) => apply(seatStates, delta),
    patchSeatOverlays: overlays
      ? (delta) => apply(seatOverlays, delta)
      : undefined,
  };
  return { target, markers, seatStates, seatOverlays };
}
function sample(n: number) {
  const pin: VenueMarker = {
    id: "p",
    label: String(n),
    anchor: { kind: "seat", id: "s" },
    offset: { x: n, y: 0 },
  };
  return {
    markers: new Map([["p", pin]]),
    seatStates: new Map([["s", { flags: n }]]),
    seatOverlays: new Map([
      ["s", { icon: { url: "avatar", offset: { x: n, y: 0 } } }],
    ]),
  };
}

describe("visual synchronization recovery", () => {
  it("repairs partial target writes even when the next snapshot equals the previous one", () => {
    const r = renderer();
    let fail = false;
    const patchSeatStates = vi.fn<SceneSyncTarget["patchSeatStates"]>(
      (changes) => {
        apply(r.seatStates, changes);
        if (fail) throw Error("after write");
      },
    );
    const sync = createSceneSync({ ...r.target, patchSeatStates });
    sync.update(sample(1));
    fail = true;
    expect(() =>
      sync.patch({
        markers: sample(2).markers,
        seatStates: [
          ["extra", { flags: 9 }],
          ["s", null],
        ],
        seatOverlays: sample(2).seatOverlays,
      }),
    ).toThrow();
    expect(sync.snapshot().seatStates).toEqual(sample(1).seatStates);
    expect(sync.snapshot().markers).toEqual(sample(2).markers);
    expect(r.seatOverlays).toEqual(sample(1).seatOverlays);
    expect(() => sync.snapshot({ requireConfirmed: true })).toThrow(
      expect.objectContaining({ code: "CONFLICT" }),
    );
    const candidate = renderer();
    expect(() => sync.fork(candidate.target)).toThrow(
      expect.objectContaining({ code: "CONFLICT" }),
    );
    expect(candidate.markers.size).toBe(0);
    fail = false;
    expect(sync.update(sample(1))).toBe(true);
    expect(r.seatStates).toEqual(sample(1).seatStates);
    expect(sync.update(sample(1))).toBe(false);
    expect(patchSeatStates).toHaveBeenCalledTimes(3);
    expect(
      sync.fork(candidate.target).snapshot({ requireConfirmed: true }),
    ).toEqual(sample(1));
  });
  it("repairs only failed IDs and a fresh patch, including a failed clear", () => {
    const r = renderer();
    let fail = false;
    const sent: string[][] = [];
    const channel = createSeatStateSync({
      patchSeatStates(changes) {
        const delta = new Map(changes);
        sent.push([...delta.keys()].sort());
        apply(r.seatStates, delta);
        if (fail) throw Error("offline");
      },
    });
    const all = new Map(
      Array.from(
        { length: 50000 },
        (_, i) => [String(i), { flags: 1 }] as const,
      ),
    );
    channel.update(all);
    fail = true;
    expect(() => channel.patch([["0", null]])).toThrow();
    fail = false;
    channel.patch([
      ["2", { flags: 5 }],
      ["2", { flags: 6 }],
    ]);
    expect(sent.at(-1)).toEqual(["0", "2"]);
    expect(r.seatStates.get("0")?.flags).toBe(1);
    expect(r.seatStates.get("2")?.flags).toBe(6);
    fail = true;
    expect(() => channel.clear()).toThrow();
    fail = false;
    channel.update(all);
    expect(r.seatStates.size).toBe(50000);
    channel.clear();
    expect(r.seatStates.size).toBe(0);
  });
  it("clears a failed initial replacement and handles a late retry", () => {
    const r = renderer();
    let fail = true;
    const sync = createSeatStateSync({
      ...r.target,
      setSeatStates(values) {
        r.seatStates.clear();
        apply(r.seatStates, values);
        if (fail) throw Error("offline");
      },
    });
    expect(() => sync.update(sample(1).seatStates)).toThrow();
    expect(sync.size).toBe(0);
    fail = false;
    sync.clear();
    expect(r.seatStates.size).toBe(0);
    sync.update(sample(2).seatStates);
    expect(r.seatStates.get("s")?.flags).toBe(2);
  });
  it("retries clear when an empty replacement failed on a reused 2D target", () => {
    const r = renderer();
    r.seatStates.set("stale", { flags: 9 });
    const setSeatStates = vi.fn(
      (values: ReadonlyMap<string, SeatVisualState>) => {
        r.seatStates.clear();
        apply(r.seatStates, values);
      },
    );
    setSeatStates.mockImplementationOnce(() => {
      throw Error("before clear");
    });
    const sync = createSceneSync({ ...r.target, setSeatStates });

    expect(() => sync.update({ seatStates: new Map() })).toThrow(
      "before clear",
    );
    expect(sync.snapshot().seatStates.size).toBe(0);
    sync.clear();
    expect(setSeatStates).toHaveBeenCalledTimes(2);
    expect(r.seatStates.size).toBe(0);
  });

  it("requires a complete state replay after a partially applied full replacement", () => {
    const world3d = createSceneSync(renderer(false).target);
    world3d.update(sample(1));

    const r = renderer();
    r.seatStates.set("stale", { flags: 9 });
    const setSeatStates = vi.fn(
      (values: ReadonlyMap<string, SeatVisualState>) => {
        r.seatStates.clear();
        apply(r.seatStates, values);
      },
    );
    setSeatStates.mockImplementationOnce((values) => {
      apply(r.seatStates, values);
      throw Error("before removing old states");
    });
    const sync = createSceneSync({ ...r.target, setSeatStates });
    const saved = world3d.snapshot();

    expect(() => sync.update(saved)).toThrow("before removing old states");
    expect(sync.snapshot().markers).toEqual(saved.markers);
    expect(sync.snapshot().seatStates.size).toBe(0);
    expect(r.seatOverlays.size).toBe(0);

    expect(() => sync.patch({ seatStates: sample(2).seatStates })).toThrow(
      expect.objectContaining({ code: "CONFLICT" }),
    );
    expect(r.seatStates.get("stale")).toEqual({ flags: 9 });
    expect(sync.update(saved)).toBe(true);
    expect(sync.snapshot()).toEqual(saved);
    expect(r.seatStates).toEqual(saved.seatStates);
    expect(r.seatOverlays).toEqual(saved.seatOverlays);
  });

  it("rejects reentrant calls before touching any sibling, including through iterators", () => {
    const r = renderer();
    const sync = createSceneSync({
      ...r.target,
      patchSeatStates(changes) {
        for (const fn of [
          sync.reset,
          sync.clear,
          () => sync.markers.clear(),
          () => sync.patch({ markers: sample(2).markers }),
        ]) {
          expect(fn).toThrow(expect.objectContaining({ code: "CONFLICT" }));
        }
        apply(r.seatStates, changes);
      },
    });
    sync.update(sample(1));
    function* delta() {
      expect(sync.reset).toThrow();
      yield ["s", { flags: 2 }] as const;
    }
    sync.seatStates.patch(delta());
    expect(r.markers).toEqual(sample(1).markers);
    expect(sync.seatStates.size).toBe(1);
    sync.reset();
    expect(sync.markers.size).toBe(0);
    expect(r.markers.size).toBe(1);
  });
  it("keeps the source locked during replay and usable after destination failure", () => {
    const live = renderer();
    const sync = createSceneSync(live.target);
    sync.update(sample(1));
    expect(() => sync.fork(live.target)).toThrow(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
    const failed = renderer();
    expect(() =>
      sync.fork({
        ...failed.target,
        patchSeatStates() {
          expect(() => sync.patch({ markers: sample(2).markers })).toThrow(
            expect.objectContaining({ code: "CONFLICT" }),
          );
          throw Error("destination failed");
        },
      }),
    ).toThrow("destination failed");
    expect(failed.markers).toEqual(sample(1).markers);
    expect(sync.snapshot({ requireConfirmed: true })).toEqual(sample(1));
    expect(sync.update(sample(2))).toBe(true);
    const retry = renderer();
    expect(sync.fork(retry.target).snapshot()).toEqual(sample(2));
    expect(live.seatStates).toEqual(retry.seatStates);
  });

  it("retains detached 2D icons through a 3D round trip, including partial updates", () => {
    const a = createSceneSync(renderer().target);
    const c = renderer();
    a.update(sample(1));
    const detached = a.snapshot();
    detached.seatOverlays.get("s")!.icon!.offset!.x = 42;
    detached.markers.clear();
    expect(a.snapshot()).toEqual(sample(1));
    const b = a.fork(renderer(false).target);
    expect(b.seatOverlays).toBeUndefined();
    const delta: SceneSyncPatch = {
      seatStates: sample(2).seatStates,
      markers: [["p", null]],
    };
    b.patch(delta);
    const next = b.fork(c.target);
    expect(c.seatStates).toEqual(sample(2).seatStates);
    expect(c.seatOverlays).toEqual(sample(1).seatOverlays);
    expect(c.markers.size).toBe(0);
    next.patch({ seatOverlays: [["s", null]] });
    expect(next.update({ seatOverlays: new Map() })).toBe(false);
    expect(c.seatOverlays.size).toBe(0);
  });
});

it("keeps mixed snapshots, patches, duplicate IDs and target changes equivalent", () => {
  let r = renderer(),
    sync = createSceneSync(r.target);
  const expected = renderer();
  let seed = 32;
  function next(n: number) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  }
  for (let step = 0; step < 1000; step++) {
    const id = String(next(12));
    const op = next(10);
    if (op === 0) {
      const saved = sync.snapshot();
      r = renderer(next(2) === 0);
      sync = createSceneSync(r.target);
      sync.update(saved);
    } else if (op === 1) {
      sync.clear();
      expected.markers.clear();
      expected.seatOverlays.clear();
      expected.seatStates.clear();
    } else if (op === 2) {
      sync.update({
        markers: expected.markers,
        seatStates: expected.seatStates,
        seatOverlays: expected.seatOverlays,
      });
    } else {
      const value = step % 4;
      const remove = op === 3;
      const pin: VenueMarker = {
        id,
        label: String(value),
        anchor: { kind: "seat", id },
      };
      const delta: Required<SceneSyncPatch> = {
        seatStates: [
          [id, { flags: 99 }],
          [id, remove ? null : { flags: value }],
        ],
        markers: [[id, remove ? null : pin]],
        seatOverlays: [[id, remove ? null : { label: String(value) }]],
      };
      sync.patch(delta);
      apply(expected.seatStates, delta.seatStates);
      apply(expected.markers, delta.markers);
      apply(expected.seatOverlays, delta.seatOverlays);
    }
    expect(r.markers).toEqual(expected.markers);
    expect(r.seatStates).toEqual(expected.seatStates);
    if (r.target.patchSeatOverlays)
      expect(r.seatOverlays).toEqual(expected.seatOverlays);
    expect(sync.snapshot().seatOverlays).toEqual(expected.seatOverlays);
  }
});

it("isolates acknowledged markers and overlay offsets from the delivery target", () => {
  const r = renderer();
  const sync = createSceneSync(r.target);
  sync.update(sample(1));
  r.markers.get("p")!.offset!.x = 42;
  r.seatOverlays.get("s")!.icon!.offset!.x = 42;
  expect(sync.snapshot()).toEqual(sample(1));
  sync.patch(sample(2));
  r.markers.get("p")!.label = "mutated";
  expect(sync.snapshot()).toEqual(sample(2));
});

it("repairs a failed initial snapshot on a patch-only target without requiring replacement", () => {
  const target = new Map<string, SeatVisualState>();
  let fail = true;
  const sync = createSceneSync({
    patchMarkers() {},
    patchSeatStates(changes) {
      apply(target, changes);
      if (fail) throw Error("partial write");
    },
  });
  expect(() => sync.update({ seatStates: sample(1).seatStates })).toThrow(
    "partial write",
  );
  expect(sync.snapshot().seatStates.size).toBe(0);
  fail = false;
  expect(sync.patch({ seatStates: [["other", { flags: 2 }]] })).toBe(true);
  expect([...target]).toEqual([["other", { flags: 2 }]]);
});

it("isolates one-seat writes even when a target clears its batch before throwing", () => {
  let fail = false;
  const target = new Map<string, SeatVisualState>();
  const channel = createSeatStateSync({
    patchSeatStates(changes) {
      apply(target, changes);
      if (changes instanceof Map) changes.clear();
      if (fail) throw Error("after write");
    },
  });
  channel.patch([["s", { flags: 1 }]]);
  fail = true;
  expect(() => channel.patch([["s", null]])).toThrow("after write");
  expect(channel.snapshot().get("s")?.flags).toBe(1);
  fail = false;
  channel.patch([["other", { flags: 2 }]]);
  expect(target.get("s")?.flags).toBe(1);
  expect(target).toEqual(channel.snapshot());
});

it("does not consume a caller's singleton map during repair or ignore its iterator", () => {
  const { target, seatStates } = renderer();
  const sync = createSceneSync(target);
  const changes = new Map([["b", { colorKey: "green" }]]);
  const send = target.patchSeatStates;
  target.patchSeatStates = () => {
    throw Error("offline");
  };
  expect(() => sync.seatStates.patch(new Map([["a", { flags: 1 }]]))).toThrow(
    "offline",
  );
  target.patchSeatStates = send;
  sync.seatStates.patch(changes);
  expect([...changes.keys()]).toEqual(["b"]);
  changes.get("b")!.colorKey = "blue";
  expect(sync.snapshot().seatStates.get("b")?.colorKey).toBe("green");
  Object.defineProperty(changes, Symbol.iterator, {
    value: function* () {
      yield ["c", { flags: 2 }];
      yield ["c", { flags: 3 }];
    },
  });
  sync.seatStates.patch(changes);
  expect(seatStates.get("c")?.flags).toBe(3);
});
