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

describe("spatial index query equivalence", () => {
  it.each([0, 12, 32, 33, 500])(
    "matches a direct scan for %i entries across repeated queries",
    (count) => {
      const items = Array.from({ length: count }, (_, i) => {
        const x = ((i * 89) % 301) - 150,
          y = ((i * 47) % 257) - 128;
        const size = i % 19 === 0 ? 180 : 5;
        return {
          bounds: { minX: x, maxX: x + size, minY: y, maxY: y + size },
          value: i,
        };
      });
      const index = createSpatialIndex(items, 4);
      for (let i = 0; i < 100; i++) {
        const x = ((i * 73) % 400) - 200,
          y = ((i * 29) % 400) - 200;
        const expected = (size: number) =>
          items
            .filter(
              ({ bounds: b }) =>
                b.maxX >= x &&
                b.minX <= x + size &&
                b.maxY >= y &&
                b.minY <= y + size,
            )
            .map((item) => item.value);
        expect(index.queryPoint(x, y)).toEqual(expected(0));
        const size = i % 2 ? 24 : 400;
        expect(
          index.queryRect({ minX: x, maxX: x + size, minY: y, maxY: y + size }),
        ).toEqual(expected(size));
      }
    },
  );

  it.each([1e20, Number.MAX_VALUE])(
    "bounds cell traversal near %s",
    (extent) => {
      const index = createSpatialIndex(
        Array.from({ length: 40 }, (_, i) => {
          const x = i % 2 ? extent : -extent;
          return { bounds: { minX: x, maxX: x, minY: 0, maxY: 1 }, value: i };
        }),
        1,
      );
      expect(index.queryPoint(extent, 1)).toEqual(
        Array.from({ length: 20 }, (_, i) => 2 * i + 1),
      );
      expect(index.queryPoint(0, 1)).toEqual([]);
      expect(
        index.queryRect({ minX: -extent, maxX: extent, minY: 1, maxY: 1 }),
      ).toHaveLength(40);
      expect(() => index.queryPoint(NaN, 0)).toThrow(VenueError);
      expect(() =>
        index.queryRect({ minX: 1, maxX: 0, minY: 0, maxY: 1 }),
      ).toThrow(VenueError);
    },
  );

  it("preserves first-match and nearest-seat behavior outside the safe cell range", () => {
    const seats = {
      list: Array.from({ length: 500 }, (_, i) => ({ x: 1e20, y: i })),
    };
    const at = createSeatLookup();
    expect(at(seats, { x: 1e20, y: 2 })).toBe(seats.list[0]);
    expect(at(seats, { x: 1e20, y: 2 }, 9, false, true)).toBe(seats.list[2]);
  });
});

it("reindexes a replacement list and resolves cross-cell ties by input order", () => {
  const at = createSeatLookup();
  const seats = {
    list: Array.from({ length: 500 }, (_, i) => ({
      x: i === 0 ? 33 : i === 1 ? 31 : 200 + i,
      y: 0,
    })),
  };
  const q = { x: 32, y: 0 };
  expect(at(seats, q)).toBe(seats.list[0]);
  expect(at(seats, q, 9, true, true)).toBe(seats.list[0]);
  seats.list = seats.list.map(({ x, y }) => ({ x: x + 10000, y }));
  expect(at(seats, q)).toBeUndefined();
  expect(at(seats, { x: 10031, y: 0 }, 9, false, true)).toBe(seats.list[1]);
});

it("keeps the inclusive end bucket and clips unbounded grid walks", () => {
  const entries = Array.from({ length: 129 }, (_, i) => ({
    bounds: { minX: i, minY: i, maxX: i, maxY: i },
    value: i,
  }));
  const index = createSpatialIndex(entries, 1);
  expect(index.queryPoint(128, 128)).toEqual([128]);
  expect(
    index.queryRect({
      minX: 127,
      minY: 127,
      maxX: Number.MAX_VALUE,
      maxY: Number.MAX_VALUE,
    }),
  ).toEqual([127, 128]);
  expect(index.queryPoint(-Number.MAX_VALUE, 0)).toEqual([]);
  expect(index.queryPoint(0, Number.MAX_VALUE)).toEqual([]);
});
