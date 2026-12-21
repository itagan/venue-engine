import { describe, expect, it } from "vitest";
import { createSeatStateStore } from "@itagan/venue-model/seat-state";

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
