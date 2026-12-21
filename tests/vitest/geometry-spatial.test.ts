import { describe, expect, it } from "vitest";
import { createSpatialIndex } from "../../packages/venue-geometry/src/spatial-index";
import { createSeatLookup } from "../../packages/venue-geometry/src/hit";
import { VenueError } from "../../packages/venue-geometry/src/errors";

describe("createSpatialIndex", () => {
  it("handles negative, symmetric, and collision-prone cell coordinates without collision", () => {
    const entries = Array.from({ length: 40 }, (_, i) => {
      const cx = i === 0 ? 0 : i === 1 ? 1 : i * 2;
      const cy = i === 0 ? 0 : i === 1 ? -100003 : -i;
      const x = cx * 10;
      const y = cy * 10;
      return {
        bounds: { minX: x, minY: y, maxX: x + 2, maxY: y + 2 },
        value: `item-${i}`,
      };
    });
    const index = createSpatialIndex(entries, 10);
    expect(index.size).toBe(40);
    expect(index.queryPoint(1, 1)).toEqual(["item-0"]);
    expect(index.queryPoint(11, -1000029)).toEqual(["item-1"]);
    expect(
      index.queryRect({
        minX: -1,
        minY: -1,
        maxX: 3,
        maxY: 3,
      }),
    ).toEqual(["item-0"]);
    expect(
      index.queryRect({
        minX: 9,
        minY: -1000031,
        maxX: 13,
        maxY: -1000027,
      }),
    ).toEqual(["item-1"]);
  });

  it("handles degenerate giant items via global bucket and preserves insertion order", () => {
    const entries = Array.from({ length: 35 }, (_, i) => ({
      bounds:
        i === 0
          ? { minX: 0, minY: 0, maxX: 5000, maxY: 5000 }
          : {
              minX: i * 50,
              minY: i * 50,
              maxX: i * 50 + 10,
              maxY: i * 50 + 10,
            },
      value: i,
    }));
    const index = createSpatialIndex(entries, 20);
    expect(index.queryPoint(5, 5)).toEqual([0]);
    expect(index.queryPoint(55, 55)).toEqual([0, 1]);
  });

  it("throws VenueError(INVALID_ARGUMENT) for non-finite coordinates or inverted bounds", () => {
    expect(() =>
      createSpatialIndex([
        {
          bounds: { minX: 10, minY: 0, maxX: 5, maxY: 1 },
          value: "bad",
        },
      ]),
    ).toThrow(VenueError);
    expect(() =>
      createSpatialIndex([
        {
          bounds: { minX: Number.NaN, minY: 0, maxX: 1, maxY: 1 },
          value: "nan",
        },
      ]),
    ).toThrow(VenueError);
  });
});

describe("createSeatLookup", () => {
  it("supports circle, rotated box, invalid half, and indexed >= 500 lookup", () => {
    const seatAt = createSeatLookup();
    const small = {
      list: [
        { id: "a", x: 0, y: 0, angle: 0 },
        { id: "b", x: 40, y: 0, angle: 45 },
      ],
    };
    expect(seatAt(small, { x: 0, y: 0 }, 0)).toBeUndefined();
    expect(seatAt(small, { x: 2, y: 2 }, 9, true)?.id).toBe("a");
    expect(seatAt(small, { x: 42, y: 2 }, 9, false)?.id).toBe("b");
    expect(seatAt(small, { x: 200, y: 200 }, 9)).toBeUndefined();

    const large = {
      list: Array.from({ length: 600 }, (_, i) => ({
        id: `s-${i}`,
        x: (i % 30) * 24,
        y: Math.floor(i / 30) * 24,
        angle: 0,
      })),
    };
    expect(seatAt(large, { x: 48, y: 48 }, 9)?.id).toBe("s-62");
    expect(seatAt(large, { x: 9999, y: 9999 }, 9)).toBeUndefined();
  });
});
