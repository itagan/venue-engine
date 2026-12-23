import { describe, expect, it } from "vitest";
import {
  computeFocusFrame,
  groupRoutesByFloor,
  projectViewerLabels,
  resolveFocusSeatFrame,
} from "../../packages/venue-renderer/src/viewer-labels";

describe("computeFocusFrame", () => {
  it("frames a world box inside available viewport with padding and bottom inset", () => {
    const frame = computeFocusFrame(
      { minX: 0, maxX: 200, minY: 0, maxY: 100 },
      800,
      600,
      { padding: 50, bottomInset: 100, maxZoom: 4 },
    );
    expect(frame.cx).toBeCloseTo(100);
    // availW = 700, availH = 400 -> scale = min(4, min(700/200, 400/100)) = 3.5
    expect(frame.scale).toBeCloseTo(3.5);
    expect(frame.cy).toBeCloseTo(50 + 50 / 3.5);
  });

  it("clamps available dimensions on tiny viewports to avoid negative scale", () => {
    const frame = computeFocusFrame(
      { minX: 0, maxX: 100, minY: 0, maxY: 100 },
      20,
      20,
      { padding: 48, bottomInset: 10, maxZoom: 2.8 },
    );
    expect(frame.scale).toBeGreaterThan(0);
    expect(Number.isFinite(frame.cx)).toBe(true);
    expect(Number.isFinite(frame.cy)).toBe(true);
  });
});

describe("projectViewerLabels", () => {
  it("projects visible seat, feature, and entity labels respecting floor and limit", () => {
    const labels = projectViewerLabels({
      floor: "f1",
      limit: 2,
      screenWidth: 400,
      screenHeight: 300,
      metersPerUnit: 1,
      visibleSeatOverlays: [["s1", { label: "A1" }]],
      getSeat: (id) =>
        id === "s1"
          ? {
              id: "s1",
              entityId: "e1",
              floorId: "f1",
              position: { x: 10, y: 0, z: 20 },
              rotation: 0,
            }
          : undefined,
      placeOwner: new Set(["s1"]),
      features: [
        {
          id: "feat1",
          floorId: "f1",
          name: "Stage",
          role: "landmark",
          position: { x: 50, y: 0, z: 50 },
          width: 10,
          depth: 10,
          height: 2,
        },
        {
          id: "feat2",
          floorId: "f2",
          name: "Other Floor",
          role: "landmark",
          position: { x: 50, y: 0, z: 50 },
          width: 10,
          depth: 10,
          height: 2,
        },
      ],
      entities: [
        {
          id: "e1",
          floorId: "f1",
          name: "Main",
          kind: "stage",
          position: { x: 100, y: 0, z: 100 },
          rotation: 0,
          width: 10,
          depth: 5,
          height: 1,
        },
      ],
      entityIndex: new Map([["e1", true]]),
      toGlobal: (p) => p,
    });

    expect(labels).toHaveLength(2);
    expect(labels[0]).toMatchObject({ id: "s1", text: "A1", kind: "seat" });
    expect(labels[1]).toMatchObject({
      id: "feat1",
      text: "Stage",
      kind: "feature",
    });
  });

  function makeSeat(id: string, x: number, z: number) {
    return {
      id,
      entityId: "e1",
      floorId: "f1",
      position: { x, y: 0, z },
      rotation: 0,
    };
  }

  function makeBaseCtx(overrides: Record<string, unknown> = {}) {
    const seats = new Map([
      ["s1", makeSeat("s1", 100, 100)],
      ["s2", makeSeat("s2", 110, 100)], // overlaps s1
      ["s3", makeSeat("s3", 250, 100)], // does not overlap s1
    ]);
    return {
      floor: "f1",
      limit: 10,
      scale: 1,
      screenWidth: 400,
      screenHeight: 300,
      metersPerUnit: 1,
      visibleSeatOverlays: [
        ["s1", { label: "Alice" }],
        ["s2", { label: "Bob" }],
        ["s3", { label: "Carol" }],
      ] as [string, { label: string }][],
      getSeat: (id: string) => seats.get(id),
      placeOwner: new Set(seats.keys()),
      features: [
        {
          id: "feat1",
          floorId: "f1",
          name: "Gate A",
          role: "entrance" as const,
          position: { x: 50, y: 0, z: 220 },
          width: 4,
          depth: 2,
          height: 2,
        },
      ],
      entities: [
        {
          id: "e1",
          floorId: "f1",
          name: "Stage",
          kind: "stage" as const,
          position: { x: 300, y: 0, z: 220 },
          rotation: 0,
          width: 10,
          depth: 5,
          height: 1,
        },
      ],
      entityIndex: new Map([["e1", true]]),
      toGlobal: (p: { x: number; y: number }) => p,
      ...overrides,
    };
  }

  it("keeps overlapping labels by default for 0.15 backward compatibility", () => {
    const labels = projectViewerLabels(makeBaseCtx());
    expect(labels.map((l) => l.id)).toEqual(["s1", "s2", "s3", "feat1", "e1"]);
  });

  it("avoids overlapping labels and still fills limit with non-overlapping items", () => {
    const labels = projectViewerLabels(
      makeBaseCtx({ avoidOverlap: true, limit: 2 }),
    );
    expect(labels.map((l) => l.id)).toEqual(["s1", "s3"]);
  });

  it("honors gap and custom measure callback during overlap avoidance", () => {
    const seats = new Map([
      ["s1", makeSeat("s1", 100, 100)],
      ["s2", makeSeat("s2", 150, 100)], // distance = 50px
    ]);
    const base = makeBaseCtx({
      visibleSeatOverlays: [
        ["s1", { label: "A" }],
        ["s2", { label: "B" }],
      ],
      getSeat: (id: string) => seats.get(id),
      placeOwner: new Set(["s1", "s2"]),
      features: [],
      entities: [],
      avoidOverlap: true,
      measure: () => ({ width: 40, height: 20 }),
    });
    // width=40 -> half+half=40; gap=4 => 50 >= 44 (both kept)
    expect(projectViewerLabels({ ...base, gap: 4 }).map((l) => l.id)).toEqual([
      "s1",
      "s2",
    ]);
    // gap=12 => 50 < 52 (s2 filtered out)
    expect(projectViewerLabels({ ...base, gap: 12 }).map((l) => l.id)).toEqual([
      "s1",
    ]);
    // negative gap is clamped to 0
    expect(projectViewerLabels({ ...base, gap: -10 }).map((l) => l.id)).toEqual(
      ["s1", "s2"],
    );
  });

  it("skips seat labels below minSeatLabelScale while preserving feature and entity labels", () => {
    const lowZoom = projectViewerLabels(
      makeBaseCtx({ scale: 0.5, minSeatLabelScale: 0.85, limit: 2 }),
    );
    expect(lowZoom.map((l) => l.id)).toEqual(["feat1", "e1"]);

    const atThreshold = projectViewerLabels(
      makeBaseCtx({ scale: 0.85, minSeatLabelScale: 0.85, limit: 2 }),
    );
    expect(atThreshold.map((l) => l.id)).toEqual(["s1", "s2"]);

    // non-finite minSeatLabelScale is safely ignored
    const badThreshold = projectViewerLabels(
      makeBaseCtx({ scale: 0.1, minSeatLabelScale: Number.NaN, limit: 2 }),
    );
    expect(badThreshold.map((l) => l.id)).toEqual(["s1", "s2"]);
  });

  it("filters output categories when kinds is specified", () => {
    const onlyFeatures = projectViewerLabels(
      makeBaseCtx({ kinds: ["feature"] }),
    );
    expect(onlyFeatures.map((l) => l.id)).toEqual(["feat1"]);

    const featureAndEntity = projectViewerLabels(
      makeBaseCtx({ kinds: ["feature", "entity"] }),
    );
    expect(featureAndEntity.map((l) => l.id)).toEqual(["feat1", "e1"]);
  });

  it("estimates CJK labels wider than ASCII labels when measure is omitted", () => {
    const seats = new Map([
      ["s1", makeSeat("s1", 100, 100)],
      ["s2", makeSeat("s2", 150, 100)], // distance = 50px
    ]);
    // ASCII "AA" width = 14 + 16 = 30; 30 + gap(4) = 34 <= 50 -> both fit
    const ascii = projectViewerLabels(
      makeBaseCtx({
        visibleSeatOverlays: [
          ["s1", { label: "AA" }],
          ["s2", { label: "BB" }],
        ],
        getSeat: (id: string) => seats.get(id),
        placeOwner: new Set(["s1", "s2"]),
        features: [],
        entities: [],
        avoidOverlap: true,
        gap: 4,
      }),
    );
    expect(ascii.map((l) => l.id)).toEqual(["s1", "s2"]);

    // CJK "张三李四" width = 48 + 16 = 64; 64 + gap(4) = 68 > 50 -> s2 dropped
    const cjk = projectViewerLabels(
      makeBaseCtx({
        visibleSeatOverlays: [
          ["s1", { label: "张三李四" }],
          ["s2", { label: "王五赵六" }],
        ],
        getSeat: (id: string) => seats.get(id),
        placeOwner: new Set(["s1", "s2"]),
        features: [],
        entities: [],
        avoidOverlap: true,
        gap: 4,
      }),
    );
    expect(cjk.map((l) => l.id)).toEqual(["s1"]);
  });
});

describe("resolveFocusSeatFrame & groupRoutesByFloor", () => {
  it("computes seat focus frame respecting minScale and bottomInset", () => {
    const frame = resolveFocusSeatFrame({ x: 10, z: 20 }, 1, 500, 0.5, {
      minScale: 2,
      bottomInset: 100,
    });
    expect(frame.scale).toBe(2);
    expect(frame.cx).toBeCloseTo(20);
    expect(frame.cy).toBeCloseTo(40 + 25);
  });

  it("groups valid routes by floor and clones point arrays", () => {
    const p1 = { x: 0, z: 0 };
    const grouped = groupRoutesByFloor(
      [
        { id: "skip", points: [p1] },
        { id: "r1", points: [p1, { x: 10, z: 0 }] },
        { id: "r2", floorId: "f2", points: [p1, { x: 0, z: 10 }] },
      ],
      "f1",
    );
    p1.x = 999;
    expect(grouped.size).toBe(2);
    expect(grouped.get("f1")![0].id).toBe("r1");
    expect(grouped.get("f1")![0].points[0].x).toBe(0);
    expect(grouped.get("f2")![0].id).toBe("r2");
  });
});
