import { describe, expect, it } from "vitest";
import {
  calibrateUnderlayScale,
  insidePolygon,
  local,
  pointDistance,
  rulerTicks,
  polygonBounds,
  transform,
  world,
} from "@itagan/venue-geometry";

describe("venue-geometry primitives", () => {
  it("world and local are exact inverses under rotation", () => {
    const body = { x: 120, y: -45, rotation: 37 };
    const pt = { x: 18, y: -24 };
    const w = world(body, pt);
    const back = local(body, w);
    expect(back.x).toBeCloseTo(pt.x, 8);
    expect(back.y).toBeCloseTo(pt.y, 8);
  });

  it("transform rotates by 90 degrees clockwise", () => {
    const r = transform({ x: 10, y: 0 }, 90);
    expect(r.x).toBeCloseTo(0, 8);
    expect(r.y).toBeCloseTo(10, 8);
  });

  it("insidePolygon excludes points inside holes", () => {
    const outer = [
      { x: -100, y: -100 },
      { x: 100, y: -100 },
      { x: 100, y: 100 },
      { x: -100, y: 100 },
    ];
    const hole = [
      { x: -20, y: -20 },
      { x: 20, y: -20 },
      { x: 20, y: 20 },
      { x: -20, y: 20 },
    ];
    expect(insidePolygon(outer, { x: 60, y: 0 }, [hole])).toBe(true);
    expect(insidePolygon(outer, { x: 0, y: 0 }, [hole])).toBe(false);
    expect(insidePolygon(outer, { x: 150, y: 0 }, [hole])).toBe(false);
  });

  it("polygonBounds returns null for self-intersecting polygons", () => {
    const bowtie = [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
      { x: 0, y: 100 },
    ];
    expect(polygonBounds(bowtie)).toBeUndefined();
  });

  it("pointDistance computes Euclidean distance in XZ plane", () => {
    expect(pointDistance({ x: 0, z: 0 }, { x: 3, z: 4 })).toBeCloseTo(5, 8);
  });

  it("calibrateUnderlayScale derives metersPerUnit, dimensions, and angle from two points", () => {
    const res = calibrateUnderlayScale({ x: 0, y: 0 }, { x: 300, y: 400 }, 25, {
      width: 2000,
      height: 1000,
    });
    expect(res).toBeDefined();
    expect(res!.pixelDistance).toBeCloseTo(500);
    expect(res!.metersPerUnit).toBeCloseTo(0.05);
    expect(res!.widthMeters).toBeCloseTo(100);
    expect(res!.depthMeters).toBeCloseTo(50);
    expect(res!.angleDegrees).toBeCloseTo(
      (Math.atan2(400, 300) * 180) / Math.PI,
    );
    expect(
      calibrateUnderlayScale({ x: 0, y: 0 }, { x: 0, y: 0 }, 10),
    ).toBeUndefined();
    expect(
      calibrateUnderlayScale({ x: 0, y: 0 }, { x: 10, y: 0 }, -5),
    ).toBeUndefined();
  });
});

describe("screen ruler", () => {
  it("includes exact decimal endpoints and distinguishes minor ticks", () => {
    const ticks = rulerTicks(-0.1, 0.3, 500);
    expect(ticks).toHaveLength(21);
    expect(rulerTicks(-6, -6 + 6.1, 500).at(-1)?.value).toBe(0.1);
    expect(rulerTicks(-6, -4.4, 80).at(-1)?.value).toBe(-4.4);
    expect(ticks.filter((t) => t.major).map((t) => t.label)).toEqual([
      "-0.1",
      "0",
      "0.1",
      "0.2",
      "0.3",
    ]);
    expect(ticks[1]).toEqual({ value: -0.08, label: "", major: false });
    expect(rulerTicks(0, 0.3, 500, 48, 11).map((t) => t.value)).toEqual([
      0, 0.1, 0.2, 0.3,
    ]);
  });

  it("avoids unsafe increments and bounds work for oversized views", () => {
    expect(rulerTicks(1e20, 1e20 + 1e6, 100)).toEqual([]);
    expect(rulerTicks(-Number.MAX_VALUE, Number.MAX_VALUE, 1)).toEqual([]);
    expect(rulerTicks(0, 10, Number.MIN_VALUE)).toEqual([]);
    expect(rulerTicks(0, 10, 0)).toEqual([]);
    expect(rulerTicks(2, 1, 10)).toEqual([]);
    const ticks = rulerTicks(-1e9, 1e9, 500);
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.length).toBeLessThanOrEqual(50001);
    expect(
      ticks.every(
        (t, i) =>
          Number.isFinite(t.value) && (!i || ticks[i - 1].value < t.value),
      ),
    ).toBe(true);
  });
});
