import { describe, expect, it } from "vitest";
import { isVenueError } from "@itagan/venue-geometry";
import {
  blocksSight,
  canStackOn,
  checkClearance,
  checkSightlines,
  contactMode,
  isPickable,
  isProtected,
} from "../../packages/venue-engine/src/space";

const makeBox = (id: string, x: number, z: number, size = 2, topY = 4) => ({
  id,
  floorId: "f1",
  baseY: 0,
  topY,
  shape: {
    polygon: [
      { x: x - size / 2, z: z - size / 2 },
      { x: x + size / 2, z: z - size / 2 },
      { x: x + size / 2, z: z + size / 2 },
      { x: x - size / 2, z: z + size / 2 },
    ],
  },
});

describe("space policy helpers", () => {
  it("evaluates boolean spatial policy flags with documented defaults", () => {
    expect(isProtected({})).toBe(false);
    expect(isProtected({ protected: true })).toBe(true);
    expect(isPickable({})).toBe(true);
    expect(isPickable({ pickable: false })).toBe(false);
    expect(blocksSight({})).toBe(true);
    expect(blocksSight({ occupiesSpace: false })).toBe(false);
    expect(blocksSight({ blocksSight: false })).toBe(false);
    expect(blocksSight({ occupiesSpace: false, blocksSight: true })).toBe(true);
  });

  it("checks stacking rules between base and top policies", () => {
    expect(canStackOn({ stackable: true }, {})).toBe(true);
    expect(canStackOn({ stackable: false }, {})).toBe(false);
    expect(canStackOn({ stackable: true, protected: true }, {})).toBe(false);
    expect(canStackOn({ stackable: true }, { protected: true })).toBe(false);
  });

  it("resolves contact mode from occupancy, reserveFootprint and protected", () => {
    expect(contactMode({}, {})).toBe("volume");
    expect(contactMode({ occupiesSpace: false }, {})).toBeUndefined();
    expect(contactMode({ reserveFootprint: true }, {})).toBe("footprint");
    expect(contactMode({ protected: true }, {})).toBe("footprint");
    expect(
      contactMode({ protected: true }, { occupiesSpace: false }),
    ).toBeUndefined();
  });
});

describe("checkSightlines", () => {
  const pillar = makeBox("pillar-1", 5, 0, 2, 4);

  it("detects occlusion when a blocking volume intersects a sightline", () => {
    const issues = checkSightlines(
      [pillar],
      [
        {
          id: "l1",
          floorId: "f1",
          from: { x: 0, y: 1.5, z: 0 },
          to: { x: 10, y: 1.5, z: 0 },
        },
      ],
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].blockerId).toBe("pillar-1");
    expect(issues[0].sightlineId).toBe("l1");
  });

  it("ignores non-blocking volumes, other floors, and rays passing above topY", () => {
    const nonBlocking = { ...pillar, id: "nb", policy: { blocksSight: false } };
    expect(
      checkSightlines(
        [nonBlocking],
        [
          {
            floorId: "f1",
            from: { x: 0, y: 1.5, z: 0 },
            to: { x: 10, y: 1.5, z: 0 },
          },
        ],
      ),
    ).toEqual([]);
    expect(
      checkSightlines(
        [pillar],
        [
          {
            floorId: "f2",
            from: { x: 0, y: 1.5, z: 0 },
            to: { x: 10, y: 1.5, z: 0 },
          },
        ],
      ),
    ).toEqual([]);
    expect(
      checkSightlines(
        [pillar],
        [
          {
            floorId: "f1",
            from: { x: 0, y: 5, z: 0 },
            to: { x: 10, y: 5, z: 0 },
          },
        ],
      ),
    ).toEqual([]);
  });
});

describe("checkClearance", () => {
  it("reports pairs closer than minGap and rejects invalid minGap with VenueError", () => {
    const a = makeBox("a", 0, 0, 2, 1);
    const b = makeBox("b", 2.5, 0, 2, 1);
    const issues = checkClearance([a, b], 1);
    expect(issues).toHaveLength(1);
    expect(issues[0].aId).toBe("a");
    expect(issues[0].bId).toBe("b");
    expect(issues[0].gap).toBeCloseTo(0.5, 6);
    expect(checkClearance([a, b], 0.2)).toEqual([]);

    try {
      checkClearance([a, b], -1);
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
    }
  });
});
