import { describe, expect, it } from "vitest";
import {
  mountThreeVenue,
  mountThreeVenueWith,
  stepCameraTween3D,
} from "@itagan/venue-three";

describe("@itagan/venue-three turnkey mount exports", () => {
  it("exports mountThreeVenue, mountThreeVenueWith, and stepCameraTween3D", () => {
    expect(typeof mountThreeVenue).toBe("function");
    expect(typeof mountThreeVenueWith).toBe("function");
    expect(typeof stepCameraTween3D).toBe("function");
  });

  it("interpolates and snaps 3D camera tween to target when close", () => {
    const startPos = { x: 0, y: 10, z: 20 };
    const startTarget = { x: 0, y: 0, z: 0 };
    const goalPos = { x: 10, y: 10, z: 20 };
    const goalTarget = { x: 5, y: 0, z: 0 };

    const mid = stepCameraTween3D(
      startPos,
      startTarget,
      goalPos,
      goalTarget,
      1 / 60,
    );
    expect(mid.done).toBe(false);
    expect(mid.pos.x).toBeGreaterThan(0);
    expect(mid.pos.x).toBeLessThan(10);
    expect(mid.target.x).toBeGreaterThan(0);

    const end = stepCameraTween3D(
      { x: 9.999, y: 10, z: 20 },
      { x: 4.999, y: 0, z: 0 },
      goalPos,
      goalTarget,
      1 / 60,
    );
    expect(end.done).toBe(true);
    expect(end.pos).toEqual(goalPos);
    expect(end.target).toEqual(goalTarget);
  });
});
