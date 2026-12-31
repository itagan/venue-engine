import { describe, expect, it } from "vitest";
import {
  createSeatStateStore,
  createSeatStateSync,
  diffSeatStates,
  type SeatOverlay,
  type SeatVisualState,
} from "@itagan/venue-model/seat-state";
import { createSceneSync } from "@itagan/venue-model/scene-sync";

describe("SeatStateStore", () => {
  it("tracks dirty IDs across set, patch, and clear without bumping on no-ops", () => {
    const store = createSeatStateStore();
    expect(store.version).toBe(0);

    const d1 = store.set({
      s1: { colorKey: "vip", alpha: 1 },
      s2: { color: "#ff0000" },
    });
    expect([...d1].sort()).toEqual(["s1", "s2"]);
    expect(store.version).toBe(1);

    // Repeating identical state should return empty dirty set and preserve version.
    const noop = store.patch([["s1", { colorKey: "vip", alpha: 1 }]]);
    expect(noop.size).toBe(0);
    expect(store.version).toBe(1);

    // Null removes an entry.
    const removed = store.patch([["s2", null]]);
    expect([...removed]).toEqual(["s2"]);
    expect(store.get("s2")).toBeUndefined();
    expect(store.version).toBe(2);

    const cleared = store.clear();
    expect([...cleared]).toEqual(["s1"]);
    expect(store.version).toBe(3);
  });
});

describe("diffSeatStates color-key snapshots", () => {
  it("only looks up changed IDs and preserves other visual fields", () => {
    const store = createSeatStateStore({
      update: { colorKey: "free", flags: 0, alpha: 0, color: "#fff" },
      remove: { colorKey: "held", flags: 3 },
      empty: { colorKey: "" },
      unchanged: { colorKey: "" },
    });
    const previous = new Map([
      ["update", "free"],
      ["remove", "held"],
      ["empty", ""],
      ["unchanged", ""],
    ]);
    const next = new Map([
      ["update", "sold"],
      ["add", ""],
      ["unchanged", ""],
    ]);
    const reads: string[] = [];
    const options = {
      getState(id: string) {
        reads.push(id);
        return store.get(id);
      },
    };
    expect(diffSeatStates(previous, previous, options)).toEqual([]);
    expect(diffSeatStates(previous, new Map(previous), options)).toEqual([]);
    const delta = diffSeatStates(previous, next, options);
    expect(reads).toEqual(["update", "add", "remove", "empty"]);
    expect(store.get("update")?.colorKey).toBe("free");
    expect([...store.patch(delta)]).toEqual(reads);
    expect(store.get("update")).toEqual({
      colorKey: "sold",
      flags: 0,
      alpha: 0,
      color: "#fff",
    });
    expect(store.get("remove")).toMatchObject({
      colorKey: undefined,
      flags: 3,
    });
    expect(store.get("empty")).toBeUndefined();
    expect(store.get("add")?.colorKey).toBe("");
    expect(diffSeatStates(previous, next, options)).toEqual([]);
  });
});

describe("createSeatStateSync", () => {
  it.each([true, false])(
    "retries an initial snapshot after target failure (setter %s)",
    (withSetter) => {
      let attempts = 0;
      function deliver() {
        if (++attempts === 1) throw new Error("not ready");
      }
      const sync = createSeatStateSync({
        setSeatStates: withSetter ? deliver : undefined,
        patchSeatStates: deliver,
      });
      const states = new Map([["a", { flags: 1 }]]);
      expect(() => sync.update(states)).toThrow("not ready");
      expect(sync.size).toBe(0);
      expect(sync.update(states)).toBe(true);
      expect(attempts).toBe(2);
    },
  );

  it("uses setSeatStates on first snapshot, diffs patches afterwards, and handles clear/reset", () => {
    const calls: string[] = [];
    const sync = createSeatStateSync({
      setSeatStates(states) {
        calls.push(`set:${states.size}`);
      },
      patchSeatStates(changes) {
        calls.push(`patch:${[...changes].length}`);
      },
    });

    const first = new Map<string, SeatVisualState>([
      ["s1", { colorKey: "free" }],
      ["s2", { colorKey: "vip" }],
    ]);
    expect(sync.update(first)).toBe(true);
    expect(sync.size).toBe(2);
    expect(sync.update(new Map(first))).toBe(false);

    const next = new Map<string, SeatVisualState>([
      ["s1", { colorKey: "sold" }],
      ["s3", { colorKey: "hold" }],
    ]);
    expect(sync.update(next)).toBe(true);
    sync.clear();
    expect(sync.size).toBe(0);
    sync.reset();
    expect(sync.update(first)).toBe(true);

    expect(calls).toEqual(["set:2", "patch:3", "patch:2", "set:2"]);
  });

  it("supports patch-only targets such as mountThreeVenue", () => {
    const patches: Array<Array<readonly [string, SeatVisualState | null]>> = [];
    const sync = createSeatStateSync({
      patchSeatStates(changes) {
        patches.push([...changes]);
      },
    });

    expect(sync.update(new Map([["s1", { colorKey: "a" }]]))).toBe(true);
    expect(sync.update(new Map([["s1", { colorKey: "a" }]]))).toBe(false);
    expect(sync.update(new Map([["s1", { colorKey: "b" }]]))).toBe(true);
    sync.clear();

    expect(patches).toEqual([
      [["s1", { colorKey: "a" }]],
      [["s1", { colorKey: "b" }]],
      [["s1", null]],
    ]);
  });

  it("syncs markers, seatStates, and seatOverlays together via createSceneSync", () => {
    const markerPatches: Array<[string, unknown]> = [];
    const statePatches: Array<[string, SeatVisualState | null]> = [];
    const overlayPatches: Array<[string, SeatOverlay | null]> = [];
    const sync = createSceneSync({
      patchMarkers(changes) {
        for (const entry of changes) markerPatches.push([entry[0], entry[1]]);
      },
      patchSeatStates(changes) {
        for (const entry of changes) statePatches.push([entry[0], entry[1]]);
      },
      patchSeatOverlays(changes) {
        for (const entry of changes) overlayPatches.push([entry[0], entry[1]]);
      },
    });
    expect(
      sync.update({
        seatStates: new Map([["s1", { colorKey: "sold" }]]),
        seatOverlays: new Map([["s1", { label: "VIP", ringColor: "#112233" }]]),
      }),
    ).toBe(true);
    expect(statePatches).toEqual([["s1", { colorKey: "sold" }]]);
    expect(overlayPatches).toEqual([
      ["s1", { label: "VIP", ringColor: "#112233" }],
    ]);
    expect(
      sync.update({
        seatStates: new Map([["s1", { colorKey: "sold" }]]),
        seatOverlays: new Map([["s1", { label: "VIP", ringColor: "#112233" }]]),
      }),
    ).toBe(false);
    expect(
      sync.update({
        seatStates: new Map([["s1", { colorKey: "sold" }]]),
        seatOverlays: new Map([
          [
            "s1",
            {
              label: "VIP",
              ringColor: "#112233",
              icon: {
                url: "https://example.com/actor.png",
                size: 14,
                shape: "circle",
              },
            },
          ],
        ]),
      }),
    ).toBe(true);
    expect(overlayPatches.at(-1)).toEqual([
      "s1",
      {
        label: "VIP",
        ringColor: "#112233",
        icon: {
          url: "https://example.com/actor.png",
          size: 14,
          shape: "circle",
        },
      },
    ]);
    sync.clear();
    expect(statePatches.at(-1)).toEqual(["s1", null]);
    expect(overlayPatches.at(-1)).toEqual(["s1", null]);
  });
});

it("keeps sparse writes coherent with subsequent snapshots, even on delivery failure", () => {
  const target = createSeatStateStore();
  let fail = false;
  const sync = createSeatStateSync({
    patchSeatStates(changes) {
      if (fail) throw Error("offline");
      target.patch(changes);
    },
  });
  const full = new Map([
    ["a", { flags: 1 }],
    ["b", { flags: 2 }],
  ]);
  sync.update(full);
  sync.patch([["b", null]]);
  expect(sync.size).toBe(1);
  fail = true;
  expect(() => sync.patch([["a", null]])).toThrow();
  expect(sync.size).toBe(1);
  fail = false;
  expect(sync.update(full)).toBe(true);
  expect(target.get("b")?.flags).toBe(2);
});

it("isolates a native map patch from later writes and hostile delivery targets", () => {
  const original = { flags: 1 };
  const patch = new Map([["a", original]]);
  const store = createSeatStateStore();
  const sync = createSeatStateSync({
    patchSeatStates(changes) {
      store.patch(changes);
      if (changes instanceof Map) changes.clear();
    },
  });
  sync.patch(patch);
  original.flags = 7;
  patch.clear();
  expect(sync.snapshot().get("a")?.flags).toBe(1);
  expect(store.get("a")?.flags).toBe(1);
  const broken = new Map<string, SeatVisualState>();
  broken[Symbol.iterator] = function* (): Generator<
    [string, SeatVisualState],
    never
  > {
    yield ["a", { flags: 3 }];
    throw Error("broken");
  };
  expect(() => store.patch(broken)).toThrow("broken");
  expect(store.get("a")?.flags).toBe(1);
});

it("replaces large snapshots with equal counts, including prototype-like IDs", () => {
  const store = createSeatStateStore();
  const states = new Map(
    Array.from({ length: 50000 }, (_, i) => [String(i), { flags: i }] as const),
  );
  expect(store.set(states).size).toBe(50000);
  const first = store.get("0");
  expect(store.set(Object.fromEntries(states)).size).toBe(0);
  states.delete("1");
  states.set("__proto__", { flags: 1 });
  expect([...store.set(Object.fromEntries(states))]).toEqual([
    "__proto__",
    "1",
  ]);
  expect(store.get("0")).toBe(first);
  expect(store.get("__proto__")?.flags).toBe(1);
  states.delete("2");
  states.set("constructor", { flags: 2 });
  expect([...store.set(states)]).toEqual(["constructor", "2"]);
  expect(store.clear().size).toBe(50000);
  expect(store.clear().size).toBe(0);
  expect(store.version).toBe(4);
});

it("coalesces duplicate writes and respects custom iterators on single-item arrays", () => {
  const store = createSeatStateStore();
  const a = { flags: 1 };
  store.patch([["s", a]]);
  a.flags = 2;
  expect(store.get("s")?.flags).toBe(1);
  expect(
    store.patch([
      ["s", null],
      ["s", { flags: 1 }],
    ]).size,
  ).toBe(0);
  const broken: [string, SeatVisualState][] = [["s", a]];
  Object.defineProperty(broken, Symbol.iterator, {
    value: function* () {
      yield broken[0];
      throw Error("abort");
    },
  });
  expect(() => store.patch(broken)).toThrow("abort");
  expect(store.version).toBe(1);
  expect(store.patch([["s", null]]).has("s")).toBe(true);
  expect(store.get("s")).toBeUndefined();
});
