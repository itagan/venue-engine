import { describe, expect, it } from "vitest";
import { block, geometry, VenueError } from "@itagan/venue-model";
import {
  computeAlignShifts,
  computeTierUpdates,
  validateFanSection,
} from "../../packages/venue-core/src/stands";

describe("validateFanSection", () => {
  it("applies default x/y coordinates for valid options", () => {
    expect(
      validateFanSection({ rows: 5, firstRowSeats: 10, angle: 90 }),
    ).toEqual({
      rows: 5,
      firstRowSeats: 10,
      angle: 90,
      x: 0,
      y: 0,
    });
  });

  it("rejects out-of-range rows, seats, angles, or non-finite coords", () => {
    expect(() =>
      validateFanSection({ rows: 0, firstRowSeats: 10, angle: 90 }),
    ).toThrow(VenueError);
    expect(() =>
      validateFanSection({ rows: 5, firstRowSeats: 151, angle: 90 }),
    ).toThrow(VenueError);
    expect(() =>
      validateFanSection({ rows: 5, firstRowSeats: 10, angle: 5 }),
    ).toThrow(VenueError);
    expect(() =>
      validateFanSection({
        rows: 5,
        firstRowSeats: 10,
        angle: 90,
        x: Number.NaN,
      }),
    ).toThrow(VenueError);
  });
});

describe("computeTierUpdates", () => {
  it("returns validation errors for invalid rows and rise values", () => {
    const b = block("rows", "R1", 0, 0, "band-1");
    expect(computeTierUpdates([b], "rows", 0).error).toBeTruthy();
    expect(computeTierUpdates([b], "rows", 1.5).error).toBeTruthy();
    expect(computeTierUpdates([b], "rise", -1).error).toBeTruthy();
    expect(computeTierUpdates([b], "rise", 11).error).toBeTruthy();
  });

  it("shifts linear block center along its forward axis when rows change", () => {
    const b = block("rows", "R1", 0, 0, "band-1", {
      rows: 4,
      cols: 6,
      step: 10,
    });
    const { updates, error } = computeTierUpdates([b], "rows", 6);
    expect(error).toBeUndefined();
    expect(updates).toHaveLength(1);
    expect(updates![0].rows).toBe(6);
    expect(updates![0].x).toBeCloseTo(0);
    expect(updates![0].y).toBeCloseTo(10);
  });
});

describe("computeAlignShifts", () => {
  it("aligns multiple selected blocks to their combined center", () => {
    const a = block("stage", "S1", 0, 0, "band-1", { w: 100, h: 40 });
    const b = block("stage", "S2", 200, 0, "band-1", { w: 100, h: 40 });
    const shapes = [a, b].map((item) => ({
      b: item,
      list: [],
      ...geometry(item),
    }));
    const shifts = computeAlignShifts(
      shapes,
      new Set([a.id, b.id]),
      "x",
      "center",
    );
    expect(shifts).toHaveLength(2);
    expect(shifts[0].shift).toBeCloseTo(100);
    expect(shifts[1].shift).toBeCloseTo(-100);
  });

  it("returns empty shifts when fewer than two units are selected", () => {
    const a = block("stage", "S1", 0, 0, "band-1");
    const shapes = [{ b: a, list: [], ...geometry(a) }];
    expect(computeAlignShifts(shapes, new Set([a.id]), "x", "center")).toEqual(
      [],
    );
  });
});
