import { describe, expect, it } from "vitest";
import { evaluateBoxClearances } from "../../packages/venue-engine/src/space";

describe("evaluateBoxClearances", () => {
  const targets = [
    {
      id: "exit-1",
      box: { minX: 0, maxX: 2, minY: 0, maxY: 1 },
      threshold: 1.5,
    },
    {
      id: "channel-1",
      box: { minX: 10, maxX: 12, minY: 0, maxY: 10 },
      threshold: 0.6,
    },
  ];

  it("reports warnings with clamped halo and closest pair when below threshold", () => {
    const results = evaluateBoxClearances(
      [{ minX: 2.8, maxX: 4.8, minY: 0, maxY: 2 }],
      targets,
      { minX: 0, maxX: 20, minY: 0, maxY: 20 },
    );
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("exit-1");
    expect(results[0].distance).toBeCloseTo(0.8, 2);
    expect(results[0].overlapping).toBe(false);
    expect(results[0].halo).toEqual({ minX: 0, maxX: 3.5, minY: 0, maxY: 2.5 });
  });

  it("flags overlapping boxes when distance <= 0.01", () => {
    const results = evaluateBoxClearances(
      [{ minX: 1, maxX: 3, minY: 0.5, maxY: 2.5 }],
      targets,
    );
    expect(results[0].overlapping).toBe(true);
    expect(results[0].distance).toBe(0);
  });

  it("returns empty array when clear or inputs empty", () => {
    expect(evaluateBoxClearances([], targets)).toEqual([]);
    expect(
      evaluateBoxClearances([{ minX: 5, maxX: 7, minY: 5, maxY: 7 }], targets),
    ).toEqual([]);
  });
});
