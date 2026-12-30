import { expect, it, vi } from "vitest";
import { buildFloorGrid } from "../../packages/venue-engine/src/routing-grid";
import { obstacles } from "../../packages/venue-placement/src/placement";
import { drawViewerGrid } from "../../packages/venue-renderer/src/viewer-overlays";

it.each([
  [1000, 1, 16],
  [1, 1000000, 40000],
  [100, 100, 1000],
  [5, 17, 100],
])("bounds rounded routing grids for a %s by %s floor", (x, z, cap) => {
  const grid = buildFloorGrid(
    [],
    [],
    [
      { x: 0, z: 0 },
      { x, z },
    ],
    0.5,
    0,
    1,
    cap,
  );
  expect(grid.cols * grid.rows).toBeLessThanOrEqual(cap);
  expect(grid.blocked.length).toBe(grid.cols * grid.rows);
  expect(grid.weight.length).toBe(grid.blocked.length);
  expect(grid.cols * grid.step + grid.minX).toBeGreaterThanOrEqual(x);
  expect(grid.rows * grid.step + grid.minZ).toBeGreaterThanOrEqual(z);
});
it("rejects overflowing routing ranges before allocation", () => {
  const x = Number.MAX_VALUE;
  expect(() =>
    buildFloorGrid(
      [],
      [],
      [
        { x, z: 0 },
        { x: -x, z: 0 },
      ],
      1,
      0,
      1,
      16,
    ),
  ).toThrow(/网格范围/);
});
it("probes only nine neighboring placement cells even at huge coordinates", () => {
  const blocked = obstacles([]);
  expect(blocked({ x: 1e30, y: -1e30 })).toBe(false);
});
it("refreshes grid stroke on zoom and hides unrepresentable grids", () => {
  const layer = {
    visible: false,
    clear: vi.fn(),
    moveTo: vi.fn().mockReturnThis(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  };
  const draw = (x: number, scale: number, key = "") =>
    drawViewerGrid(
      layer as never,
      { x, y: 0, scale: { x: scale } } as never,
      true,
      80,
      80,
      1,
      "#fff",
      key,
    );
  const key = draw(0, 1);
  expect(draw(0, 1, key)).toBe(key);
  expect(layer.clear).toHaveBeenCalledOnce();
  expect(draw(0, 1.1, key)).not.toBe(key);
  expect(layer.stroke).toHaveBeenCalledTimes(2);
  expect(draw(1e30, 1, key)).toBe("");
  expect(layer.visible).toBe(false);
});
