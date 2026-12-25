import { describe, expect, it } from "vitest";
import {
  createCameraTweenRunner,
  easeOutCubic,
  interpolateCamera2D,
} from "../../packages/venue-renderer/src/camera-tween";
import { stepCameraTween3D } from "../../packages/venue-three/src/camera-tween";

describe("camera tween helpers", () => {
  it("eases monotonically from 0 to 1", () => {
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(2)).toBe(1);
  });

  it("interpolates 2D camera using log scale without drifting at endpoints", () => {
    const from = { x: 0, y: 0, scale: 1 };
    const to = { x: 50, y: 20, scale: 4 };
    expect(interpolateCamera2D(from, to, 0, 800, 600)).toEqual(from);
    expect(interpolateCamera2D(from, to, 1, 800, 600)).toEqual(to);
    const mid = interpolateCamera2D(from, to, 0.5, 800, 600);
    expect(mid.scale).toBeGreaterThan(1);
    expect(mid.scale).toBeLessThan(4);
  });

  it("damps 3D camera toward goal and snaps cleanly within epsilon", () => {
    const pos = { x: 0, y: 10, z: 20 };
    const target = { x: 0, y: 0, z: 0 };
    const goalPos = { x: 5, y: 8, z: 12 };
    const goalTarget = { x: 2, y: 0, z: 3 };
    const step = stepCameraTween3D(pos, target, goalPos, goalTarget, 0.016);
    expect(step.done).toBe(false);
    expect(step.pos.x).toBeGreaterThan(0);
    expect(step.pos.x).toBeLessThan(5);

    const close = stepCameraTween3D(
      { x: 5.005, y: 8, z: 12 },
      goalTarget,
      goalPos,
      goalTarget,
      0.016,
    );
    expect(close.done).toBe(true);
    expect(close.pos).toEqual(goalPos);
  });

  it("supports custom easing and onComplete/onCancel callbacks in createCameraTweenRunner", () => {
    const from = { x: 0, y: 0, scale: 1 };
    const to = { x: 100, y: 0, scale: 1 };
    const linear = interpolateCamera2D(from, to, 0.5, 800, 600, (t) => t);
    expect(linear.x).toBeCloseTo(50);

    let completed = 0;
    let zoomed = 0;
    let centered = { x: 0, y: 0 };
    const runner = createCameraTweenRunner(
      () => ({ width: 800, height: 600 }),
      () => {},
    );
    runner.apply(
      {
        scale: { x: 1 },
        center: { x: 400, y: 300 },
        setZoom(s) {
          zoomed = s;
        },
        moveCenter(x, y) {
          centered = { x, y };
        },
      },
      { scale: 2, cx: 100, cy: 200 },
      {
        durationMs: 0,
        onComplete: () => completed++,
      },
    );
    expect(zoomed).toBe(2);
    expect(centered).toEqual({ x: 100, y: 200 });
    expect(completed).toBe(1);
    runner.cancel();
  });
});
