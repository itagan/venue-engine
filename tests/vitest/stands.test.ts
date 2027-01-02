import { describe, expect, it } from "vitest";
import { fitFanArc } from "../../packages/venue-placement/src/stands";
import {
  block,
  geometry,
  reshapeFan,
  fanCenter,
  fanMetrics,
  seatId,
  seats,
  VenueError,
  type Plan,
} from "@itagan/venue-model";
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
    const shapes = [a, b].map((item) => geometry(item));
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
    const shapes = [geometry(a)];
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
      version: 1,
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

  it("preserves wide imported fan columns (>150), aisles, disabled slots, and seatIds across angle fit, preview, commit, and undo", () => {
    const fan = block("rows", "Wide Fan", 0, 0, "b1", {
      layout: "fan",
      rows: 2,
      cols: 180,
      gap: 20,
      step: 24,
      fanAngle: 90,
      aisles: "60,120,165",
      overrides: {
        "0-170": { disabled: true, tags: ["blocked"] },
      },
    });
    const doc: Plan = {
      id: "wide-fan-plan",
      version: 1,
      name: "Wide Fan",
      metersPerUnit: 0.05,
      bands: [{ id: "b1", name: "Standard", color: "#0f766e" }],
      areas: [{ id: "a1", name: "Main", elevation: 0, blocks: [fan] }],
    };
    const ed = createEditor(doc);
    const live = () => ed.plan.value.areas[0].blocks[0];
    const targetSeatId = seatId(live(), "0-170");

    // Drag the left angle grip by ~2 degrees outward (+2 deg widens fanAngle from 90 -> 92).
    const center = fanCenter(live());
    const radius = fanMetrics(live()).radius;
    const from = { x: center.x, y: center.y - radius };
    const rad = (2 * Math.PI) / 180;
    const to = {
      x: center.x + radius * Math.sin(rad),
      y: center.y - radius * Math.cos(rad),
    };

    const tx = ed.beginTransaction("fan-angle");
    tx.preview(() => {
      const next = reshapeFan(live(), "left", from, to, false);
      Object.assign(live(), next);
    });
    // Must not collapse 180 cols down to 150.
    expect(live().cols).toBeGreaterThan(170);
    expect(live().aisles).toBe("60,120,165");
    expect(live().overrides["0-170"]?.disabled).toBe(true);
    expect(seats(live()).some((s) => s.id === targetSeatId)).toBe(true);

    tx.commit();
    expect(ed.past.value.length).toBe(1);
    expect(live().fanAngle).toBeGreaterThan(90);

    ed.undo();
    expect(live().cols).toBe(180);
    expect(live().fanAngle).toBe(90);
    expect(live().overrides["0-170"]?.disabled).toBe(true);

    // 15,000-seat safety cap still rejects oversized wide fans on angle/row expansion.
    const huge = block("rows", "Huge Fan", 0, 0, "b1", {
      layout: "fan",
      rows: 85,
      cols: 176,
      gap: 20,
      step: 24,
      fanAngle: 90,
    });
    const outerFrom = { x: 0, y: 0 };
    const outerTo = { x: 0, y: 240 };
    expect(() => reshapeFan(huge, "outer", outerFrom, outerTo, false)).toThrow(
      /15,000/,
    );
  });
});

it("fits only the writable draft and leaves it intact on invalid spacing", () => {
  const base = Object.freeze(
    block("rows", "F", 0, 0, "b", {
      layout: "fan",
      rows: 1,
      cols: 10,
      gap: 20,
      fanAngle: 90,
      aisles: "",
    }),
  );
  const next = { ...base, fanAngle: 45 };
  expect(fitFanArc(base, next)).toBeUndefined();
  expect(next.cols).toBe(5);
  expect(next.gap).toBeCloseTo(20);
  expect(base.cols).toBe(10);
  for (const fanAngle of [1, NaN, Infinity]) {
    const draft = { ...base, fanAngle };
    const before = { ...draft };
    expect(() => fitFanArc(base, draft)).toThrow(VenueError);
    expect(draft).toEqual(before);
  }
});
