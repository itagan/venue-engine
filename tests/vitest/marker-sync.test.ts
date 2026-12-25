import { describe, expect, it, vi } from "vitest";
import {
  createMarkerSync,
  type VenueMarker,
} from "../../packages/venue-engine/src/scene";
import { createSeatOverlaySync } from "../../packages/venue-renderer/src/viewer-events";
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
