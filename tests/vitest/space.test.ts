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
  separation,
} from "../../packages/venue-engine/src/space";

const makeBox = (id: string, x: number, z: number, size = 2, topY = 4) => ({
  id,
  floorId: "f1",
  baseY: 0,
  topY,
  shape: {
    center: { x, z },
    height: topY,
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

  it("matches naive O(N^2) output exactly on 240 multi-floor volumes", () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const vols = Array.from({ length: 240 }, (_, i) => {
      const floorId = i % 3 === 0 ? "f1" : i % 3 === 1 ? "f2" : "f3";
      const x = rand() * 30;
      const z = rand() * 30;
      const size = 1 + rand() * 2;
      return { ...makeBox(`v-${i}`, x, z, size, 2), floorId };
    });
    const minGap = 0.8;
    const actual = checkClearance(vols, minGap);
    const expected: Array<{ aId: string; bId: string; floorId: string }> = [];
    for (let i = 0; i < vols.length; i++) {
      for (let j = i + 1; j < vols.length; j++) {
        const a = vols[i];
        const b = vols[j];
        if (a.floorId !== b.floorId) continue;
        if (separation(a.shape, b.shape) + 1e-6 < minGap) {
          expected.push({ aId: a.id, bId: b.id, floorId: a.floorId });
        }
      }
    }
    expect(
      actual.map((x) => ({ aId: x.aId, bId: x.bId, floorId: x.floorId })),
    ).toEqual(expected);
  });

  it("checks 2,000 volumes quickly using spatial indexing", () => {
    const vols = Array.from({ length: 2000 }, (_, i) => {
      const row = Math.floor(i / 50);
      const col = i % 50;
      return makeBox(`g-${i}`, col * 3, row * 3, 1.5, 2);
    });
    const start = performance.now();
    const issues = checkClearance(vols, 0.8);
    const elapsed = performance.now() - start;
    expect(issues).toEqual([]);
    expect(elapsed).toBeLessThan(1000);
  });

  it("handles > 40 circular volumes with empty polygon[] identically to naive loop", () => {
    const circles = Array.from({ length: 48 }, (_, i) => ({
      id: `c-${i}`,
      floorId: "f1",
      baseY: 0,
      topY: 1,
      shape: {
        polygon: [],
        center: { x: (i % 8) * 1.4, z: Math.floor(i / 8) * 1.4 },
        radius: 0.4,
        height: 1,
      },
    }));
    const minGap = 0.8;
    const actual = checkClearance(circles, minGap);
    const expected: Array<{ aId: string; bId: string }> = [];
    for (let i = 0; i < circles.length; i++) {
      for (let j = i + 1; j < circles.length; j++) {
        if (separation(circles[i].shape, circles[j].shape) + 1e-6 < minGap) {
          expected.push({ aId: circles[i].id, bId: circles[j].id });
        }
      }
    }
    expect(actual.length).toBeGreaterThan(0);
    expect(actual.map((x) => ({ aId: x.aId, bId: x.bId }))).toEqual(expected);
  });

  it("checks horizontal clearance for coplanar 2D zero-height volumes", () => {
    const a = { ...makeBox("p-a", 0, 0, 2, 0), baseY: 0, topY: 0 };
    const b = { ...makeBox("p-b", 1, 0, 2, 0), baseY: 0, topY: 0 };
    const upper = { ...makeBox("p-c", 1, 0, 2, 0), baseY: 4, topY: 4 };
    const issues = checkClearance([a, b, upper], 0.6);
    expect(issues).toHaveLength(1);
    expect(issues[0].aId).toBe("p-a");
    expect(issues[0].bId).toBe("p-b");
    expect(issues[0].gap).toBe(0);
  });

  it("detects clearance between a zero-height planar volume and a same-layer 3D volume", () => {
    const planar = { ...makeBox("planar", 0, 0, 2, 0), baseY: 0, topY: 0 };
    const box = { ...makeBox("box", 2.4, 0, 2, 1.2), baseY: 0, topY: 1.2 };

    const issuesAB = checkClearance([planar, box], 0.8);
    expect(issuesAB).toHaveLength(1);
    expect(issuesAB[0].aId).toBe("planar");
    expect(issuesAB[0].bId).toBe("box");
    expect(issuesAB[0].gap).toBeCloseTo(0.4, 6);

    const issuesBA = checkClearance([box, planar], 0.8);
    expect(issuesBA).toHaveLength(1);
    expect(issuesBA[0].aId).toBe("box");
    expect(issuesBA[0].bId).toBe("planar");
    expect(issuesBA[0].gap).toBeCloseTo(0.4, 6);
  });

  it("skips collision when a zero-height planar volume sits on top of a 3D volume", () => {
    const upperPlanar = {
      ...makeBox("upper-planar", 0, 0, 2, 0),
      baseY: 1.2,
      topY: 1.2,
    };
    const box = { ...makeBox("box", 1, 0, 2, 1.2), baseY: 0, topY: 1.2 };

    expect(checkClearance([upperPlanar, box], 0.8)).toEqual([]);
    expect(checkClearance([box, upperPlanar], 0.8)).toEqual([]);
  });

  it("propagates SpatialVolume labels to ClearanceIssue and falls back to entity kind labels", async () => {
    const { toSpatialVolumes } = await import("@itagan/venue-engine/scene");
    const vols = toSpatialVolumes([
      {
        id: "uuid-unnamed-stage",
        kind: "stage",
        name: "",
        floorId: "f1",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 1,
        height: 1,
        depth: 1,
      },
      {
        id: "uuid-standing-1",
        kind: "standing",
        name: "站立区 1",
        floorId: "f1",
        position: { x: 0.8, y: 0, z: 0 },
        rotation: 0,
        width: 2,
        height: 0,
        depth: 2,
      },
    ]);
    const issues = checkClearance(vols, 0.6);
    expect(issues).toHaveLength(1);
    expect(issues[0].aLabel).toBe("舞台");
    expect(issues[0].bLabel).toBe("站立区 1");
  });
});
