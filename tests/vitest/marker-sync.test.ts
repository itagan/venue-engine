import { describe, expect, it, vi } from "vitest";
import {
  createMarkerSync,
  type VenueMarker,
} from "../../packages/venue-engine/src/scene";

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
