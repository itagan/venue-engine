import { it, expect } from "vitest";
import { worldLayerUnits } from "../../examples/docs/world-layer";
it("converts meters and CSS pixels before the camera and DPR transform", () => {
  for (const scale of [0.5, 1.65, 3]) {
    const units = worldLayerUnits(0.025, { scale });
    expect(units.point(3, -1)).toEqual({ x: 120, y: -40 });
    expect(units.stroke(2) * scale).toBeCloseTo(2);
  }
  expect(() => worldLayerUnits(0, { scale: 1 })).toThrow(RangeError);
});
