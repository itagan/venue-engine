import { describe, expect, it, vi } from "vitest";
import {
  createMarkerSync,
  type VenueMarker,
} from "../../packages/venue-engine/src/scene";
import { createSeatOverlaySync } from "../../packages/venue-renderer/src/viewer-events";
import { createSceneSync } from "../../packages/venue-renderer/src/profiles";
import type { SeatOverlay } from "../../packages/venue-renderer/src/viewer-types";

const marker = (id: string, label: string): VenueMarker => ({
  id,
  anchor: { kind: "seat", id },
  label,
});

describe("createMarkerSync", () => {
  it("patches only diffs, skips identical updates, and clears removals", () => {
    const patchMarkers = vi.fn();
    const sync = createMarkerSync({ patchMarkers });

    const first = new Map<string, VenueMarker>([
      ["s1", marker("s1", "1")],
      ["s2", marker("s2", "2")],
    ]);
    expect(sync.update(first)).toBe(true);
    expect(sync.size).toBe(2);
    expect(patchMarkers).toHaveBeenCalledTimes(1);

    // Identical content produces no patch call.
    expect(
      sync.update(
        new Map([
          ["s1", marker("s1", "1")],
          ["s2", marker("s2", "2")],
        ]),
      ),
    ).toBe(false);
    expect(patchMarkers).toHaveBeenCalledTimes(1);

    // Updating label on s2 and removing s1 emits minimal diff.
    const next = new Map<string, VenueMarker>([["s2", marker("s2", "9")]]);
    expect(sync.update(next)).toBe(true);
    expect(patchMarkers).toHaveBeenLastCalledWith([
      ["s2", marker("s2", "9")],
      ["s1", null],
    ]);

    sync.clear();
    expect(sync.size).toBe(0);
    expect(patchMarkers).toHaveBeenLastCalledWith([["s2", null]]);

    // Clearing when already empty is a no-op.
    sync.clear();
    expect(patchMarkers).toHaveBeenCalledTimes(3);

    // reset drops local snapshot without patching target.
    sync.update(new Map([["s3", marker("s3", "3")]]));
    sync.reset();
    expect(sync.size).toBe(0);
    expect(patchMarkers).toHaveBeenCalledTimes(4);
  });
});

describe("createSeatOverlaySync", () => {
  it("patches only changed seat overlays and clears removed entries", () => {
    const patchSeatOverlays = vi.fn();
    const sync = createSeatOverlaySync({ patchSeatOverlays });

    const initial = new Map<string, SeatOverlay>([
      ["a", { label: "VIP", ringColor: "#2563eb" }],
      ["b", { badgeColor: "#16a34a" }],
    ]);
    expect(sync.update(initial)).toBe(true);
    expect(sync.size).toBe(2);

    // Identical overlay fields produce no patch.
    expect(
      sync.update(
        new Map([
          ["a", { label: "VIP", ringColor: "#2563eb" }],
          ["b", { badgeColor: "#16a34a" }],
        ]),
      ),
    ).toBe(false);
    expect(patchSeatOverlays).toHaveBeenCalledTimes(1);

    // Modify a, remove b.
    expect(
      sync.update(new Map([["a", { label: "GUEST", ringColor: "#2563eb" }]])),
    ).toBe(true);
    const changes = patchSeatOverlays.mock.calls[1][0] as Map<
      string,
      SeatOverlay | null
    >;
    expect(changes.get("a")).toEqual({ label: "GUEST", ringColor: "#2563eb" });
    expect(changes.get("b")).toBeNull();

    sync.clear();
    expect(sync.size).toBe(0);
    sync.clear();
    expect(patchSeatOverlays).toHaveBeenCalledTimes(3);

    sync.update(new Map([["c", { label: "X" }]]));
    sync.reset();
    expect(sync.size).toBe(0);
    expect(patchSeatOverlays).toHaveBeenCalledTimes(4);
  });
});

describe("createSceneSync", () => {
  it("coordinates markers, seatStates, and optional seatOverlays under one lifecycle", () => {
    const patchMarkers = vi.fn();
    const setSeatStates = vi.fn();
    const patchSeatStates = vi.fn();
    const patchSeatOverlays = vi.fn();

    const full = createSceneSync({
      patchMarkers,
      setSeatStates,
      patchSeatStates,
      patchSeatOverlays,
    });
    expect(full.seatOverlays).toBeDefined();

    expect(
      full.update({
        markers: new Map([["m1", marker("m1", "1")]]),
        seatStates: new Map([["s1", { colorKey: "free" }]]),
        seatOverlays: new Map([["s1", { ringColor: "#2563eb" }]]),
      }),
    ).toBe(true);
    expect(patchMarkers).toHaveBeenCalledTimes(1);
    expect(setSeatStates).toHaveBeenCalledTimes(1);
    expect(patchSeatOverlays).toHaveBeenCalledTimes(1);

    // Repeating identical snapshot is a complete no-op.
    expect(
      full.update({
        markers: new Map([["m1", marker("m1", "1")]]),
        seatStates: new Map([["s1", { colorKey: "free" }]]),
        seatOverlays: new Map([["s1", { ringColor: "#2563eb" }]]),
      }),
    ).toBe(false);

    full.clear();
    expect(full.markers.size).toBe(0);
    expect(full.seatStates.size).toBe(0);
    expect(full.seatOverlays?.size).toBe(0);

    full.reset();

    // 3D target without setSeatStates or patchSeatOverlays still works cleanly.
    const threePatchMarkers = vi.fn();
    const threePatchStates = vi.fn();
    const three = createSceneSync({
      patchMarkers: threePatchMarkers,
      patchSeatStates: threePatchStates,
    });
    expect(three.seatOverlays).toBeUndefined();
    expect(
      three.update({
        markers: new Map([["m1", marker("m1", "A")]]),
        seatStates: new Map([["s1", { colorKey: "vip" }]]),
      }),
    ).toBe(true);
    expect(threePatchMarkers).toHaveBeenCalledTimes(1);
    expect(threePatchStates).toHaveBeenCalledTimes(1);
  });
});

it("keeps independent nested snapshots after patches and full updates", () => {
  const sync = createSceneSync({
    patchMarkers: vi.fn(),
    patchSeatStates: vi.fn(),
    patchSeatOverlays: vi.fn(),
  });
  const state = { flags: 1 };
  const mark = {
    ...marker("s", "1"),
    anchor: { kind: "seat" as const, id: "s" },
    offset: { x: 0, y: 0 },
  };
  const overlay = { icon: { url: "avatar", offset: { x: 0, y: 0 } } };
  const states = new Map([["s", state]]);
  const marks = new Map([["s", mark]]);
  const overlays = new Map([["s", overlay]]);
  sync.update({ markers: marks, seatStates: states, seatOverlays: overlays });
  for (const value of [2, 3]) {
    state.flags = value;
    mark.anchor.id = String(value);
    overlay.icon.offset.x = value;
    expect(sync.seatStates.update(states)).toBe(true);
    expect(sync.markers.update(marks)).toBe(true);
    expect(sync.seatOverlays!.update(overlays)).toBe(true);
    expect(
      sync.update({
        markers: marks,
        seatStates: states,
        seatOverlays: overlays,
      }),
    ).toBe(false);
    sync.markers.patch(marks);
    sync.seatStates.patch(states);
    sync.seatOverlays!.patch(overlays);
  }
  mark.offset.y++;
  expect(sync.markers.update(marks)).toBe(true);
});

it("preserves class receivers and retries only unacknowledged channels", () => {
  class Target {
    deliveries = 0;
    patchMarkers = vi.fn();
    patchSeatStates = vi.fn();
    patchSeatOverlays() {
      if (++this.deliveries === 1) throw Error("offline");
    }
  }
  const target = new Target();
  const sync = createSceneSync(target);
  const input = {
    markers: new Map([["s", marker("s", "1")]]),
    seatOverlays: new Map([["s", { label: "2" }]]),
  };
  expect(() => sync.update(input)).toThrow("offline");
  expect(sync.update(input)).toBe(true);
  expect(target.deliveries).toBe(2);
  expect(target.patchMarkers).toHaveBeenCalledTimes(1);
});
