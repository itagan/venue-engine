import { describe, expect, it } from "vitest";
import { block, geometry, VenueError, type Plan } from "@itagan/venue-model";
import { createEditor } from "../../packages/venue-core/src/editor";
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

describe("createStandActions via createEditor", () => {
  it("creates fan sections, rings, stadiums, tier updates, and adjacent fans", () => {
    const messages: string[] = [];
    const doc: Plan = {
      id: "stand-demo",
      name: "Stand Demo",
      metersPerUnit: 0.025,
      bands: [{ id: "b1", name: "Standard", color: "#0f766e" }],
      areas: [{ id: "a1", name: "Main", elevation: 0, blocks: [] }],
    };
    const ed = createEditor(doc, {
      notify: (m) => messages.push(m),
    });

    const fanId = ed.createFanSection({
      rows: 4,
      firstRowSeats: 6,
      angle: 60,
      x: 100,
      y: 200,
    });
    expect(ed.area.value.blocks.some((b) => b.id === fanId)).toBe(true);

    ed.select([fanId]);
    ed.appendFan(1, 5);
    expect(ed.area.value.blocks.length).toBeGreaterThan(1);

    // Invalid appendFan on non-fan or out-of-range spacing throws.
    expect(() => ed.appendFan(1, 200)).toThrow(VenueError);

    const ringOpts = {
      count: 4,
      sweep: 180,
      spacing: 5,
      rotation: 0,
      rows: 2,
      cols: 4,
    };
    ed.createRing(ringOpts, { x: 0, y: 0 });
    expect(() => ed.createRing(ringOpts, { x: Number.NaN, y: 0 })).toThrow(
      VenueError,
    );

    // Create 2-layer stadium and exercise changeTier validation + success.
    const stadiumOpts = {
      ...ringOpts,
      shape: "circle" as const,
      length: 40,
      width: 30,
      aisle: 2,
      straight: 0,
      tiers: 2,
      height: 4,
      setback: 2,
      rise: 0.3,
    };
    ed.createStadium(stadiumOpts, { x: 1000, y: 1000 });
    expect(ed.plan.value.areas.length).toBe(2);

    const stadiumBlocks = ed.area.value.blocks.filter((b) => !!b.stadiumId);
    expect(stadiumBlocks.length).toBeGreaterThan(0);
    ed.select(stadiumBlocks.map((b) => b.id));
    ed.changeTier("rows", 0);
    expect(messages.length).toBeGreaterThan(0);
    ed.changeTier("rows", 3);
    expect(
      ed.area.value.blocks.find((b) => b.id === stadiumBlocks[0].id)?.rows,
    ).toBe(3);

    // Duplicate upper area name triggers unique() suffixing.
    ed.createStadium(stadiumOpts, { x: -1000, y: -1000 });
    expect(ed.plan.value.areas.some((a) => /2 层楼座 1/.test(a.name))).toBe(
      true,
    );
  });
});
