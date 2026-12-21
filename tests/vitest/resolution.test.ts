import { describe, expect, it } from "vitest";
import { resolveRenderResolution } from "../../packages/venue-renderer/src/cache-budget";
import { VenueError } from "../../packages/venue-geometry/src/errors";

describe("resolveRenderResolution", () => {
  it("keeps compact default capped at 1 and quality default capped at 2", () => {
    expect(resolveRenderResolution(undefined, true, 3)).toBe(1);
    expect(resolveRenderResolution(undefined, false, 3)).toBe(2);
    expect(resolveRenderResolution(undefined, false, 1.5)).toBe(1.5);
  });

  it("allows explicit maxResolution up to 4 including 3x HiDPI screens", () => {
    expect(resolveRenderResolution(3, false, 3)).toBe(3);
    expect(resolveRenderResolution(3, true, 3)).toBe(3);
    expect(resolveRenderResolution(4, false, 3.5)).toBe(3.5);
    expect(resolveRenderResolution(3, false, 2)).toBe(2);
  });

  it("clamps invalid or sub-1 devicePixelRatio safely to 1", () => {
    expect(resolveRenderResolution(undefined, false, 0.5)).toBe(1);
    expect(resolveRenderResolution(3, false, Number.NaN)).toBe(1);
  });

  it("throws VenueError(INVALID_ARGUMENT) for out-of-range maxResolution", () => {
    for (const bad of [0, 0.9, 4.1, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => resolveRenderResolution(bad, false, 2)).toThrow(VenueError);
    }
  });
});
