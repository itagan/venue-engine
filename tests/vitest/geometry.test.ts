import { describe, expect, it } from "vitest";
import {
  calibrateUnderlayScale,
  insidePolygon,
  local,
  pointDistance,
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
