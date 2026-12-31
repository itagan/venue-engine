import { projectViewerRowRail } from "../../packages/venue-renderer/src/viewer-row-rail";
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
              rowLabel: "A",
              seatLabel: "1",
              accessible: false,
              companion: false,
              aisleBefore: false,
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
          role: "zone",
          rotation: 0,
          position: { x: 50, y: 0, z: 50 },
          width: 10,
          depth: 10,
          height: 2,
        },
        {
          id: "feat2",
          floorId: "f2",
          name: "Other Floor",
          role: "zone",
          rotation: 0,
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
      rowLabel: "A",
      seatLabel: "1",
      accessible: false,
      companion: false,
      aisleBefore: false,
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
          rotation: 0,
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

  it.each([1, 7, 120])(
    "matches stable full ranking across batches for limit %i",
    (limit) => {
      const ids = Array.from({ length: 2000 }, (_, i) => String(i));
      const pinned = ["134", "1500", "5"];
      let calls = 0;
      const labels = projectViewerLabels(
        makeBaseCtx({
          limit,
          kinds: ["seat"],
          priorityIds: pinned,
          priority: ({ id }: { id: string }) => {
            calls++;
            return Number(id) % 19 === 0 ? false : Number(id) % 13;
          },
          visibleSeatOverlays: ids.map((id) => [id, { label: id }]),
          getSeat: (id: string) => makeSeat(id, 50, 50),
          placeOwner: new Set(ids),
        }),
      );
      const score = (id: string) =>
        pinned.includes(id) ? Infinity : Number(id) % 13;
      expect(calls).toBe(ids.length);
      expect(labels.map((l) => l.id)).toEqual(
        ids
          .filter((id) => Number(id) % 19 !== 0)
          .sort((a, b) => score(b) - score(a))
          .slice(0, limit),
      );
    },
  );

  it("retains lower-ranked candidates after many collisions", () => {
    const ids = Array.from({ length: 40 }, (_, i) => String(i));
    const labels = projectViewerLabels(
      makeBaseCtx({
        limit: 2,
        kinds: ["seat"],
        priorityIds: ids,
        avoidOverlap: true,
        visibleSeatOverlays: ids.map((id) => [id, { label: id }]),
        getSeat: (id: string) => makeSeat(id, id === "39" ? 250 : 50, 50),
        placeOwner: new Set(ids),
      }),
    );
    expect(labels.map((l) => l.id)).toEqual(["0", "39"]);
  });

  it.each([
    [0, 0],
    [-3, 0],
    [0.99, 0],
    [1.5, 1],
    [2, 2],
  ])("normalizes limit %s to %s before measuring", (limit, expected) => {
    let calls = 0;
    const labels = projectViewerLabels(
      makeBaseCtx({
        limit,
        avoidOverlap: true,
        gap: 0,
        measure: () => {
          calls++;
          return { width: 1, height: 1 };
        },
      }),
    );
    expect(labels).toHaveLength(expected);
    expect(calls).toBe(expected);
  });
  it.each([undefined, NaN, Infinity, -Infinity])(
    "defaults limit %s to 120",
    (limit) => {
      const labels = projectViewerLabels(
        makeBaseCtx({
          limit,
          visibleSeatOverlays: Array.from({ length: 130 }, () => [
            "s1",
            { label: "A" },
          ]),
        }),
      );
      expect(labels).toHaveLength(120);
    },
  );
  it("bounds the band scan without losing collisions for very tall labels", () => {
    const labels = projectViewerLabels(
      makeBaseCtx({
        avoidOverlap: true,
        measure: () => ({ width: 60, height: Number.MAX_VALUE }),
      }),
    );
    expect(labels.map((l) => l.id)).toEqual(["s1", "s3"]);
  });

  it("keeps the last of 81 seats and the entrance before a cap of 80", () => {
    const seats = new Map(
      Array.from({ length: 81 }, (_, i) => {
        const id = "s" + (i + 1);
        return [
          id,
          makeSeat(id, 40 + (i % 10) * 80, 40 + Math.floor(i / 10) * 40),
        ] as const;
      }),
    );
    const base = makeBaseCtx({
      screenWidth: 900,
      screenHeight: 600,
      limit: 80,
      avoidOverlap: true,
      visibleSeatOverlays: [...seats.keys()].map((id) => [id, { label: id }]),
      getSeat: (id: string) => seats.get(id),
      placeOwner: new Set(seats.keys()),
      features: [
        {
          id: "gate",
          floorId: "f1",
          name: "入口",
          role: "entrance",
          position: { x: 500, y: 0, z: 550 },
        },
      ],
      entities: [],
    });
    const old = projectViewerLabels(base);
    expect(old.map((l) => l.id)).toEqual([...seats.keys()].slice(0, 80));
    const labels = projectViewerLabels({
      ...base,
      priorityIds: ["gate", "s81", "s81"],
      reservedAreas: [{ x: 40, y: 40, width: 30, height: 20 }],
    });
    expect(labels.map((l) => l.id)).toEqual([
      "s81",
      "gate",
      ...[...seats.keys()].slice(1, 79),
    ]);
    for (const [i, a] of labels.entries())
      for (const b of labels.slice(i + 1)) {
        expect(Math.abs(a.x - b.x) >= 44 || Math.abs(a.y - b.y) >= 26).toBe(
          true,
        );
      }
  });

  it("skips invalid screen points before callbacks and fills the available slots", () => {
    const seen: string[] = [];
    const base = {
      ...makeBaseCtx(),
      limit: 2,
      toGlobal: (p: { x: number; y: number }) =>
        p.x === 100 || p.y === 220 ? { x: NaN, y: p.y } : p,
    };
    const ids = ["s2", "s3"];
    expect(projectViewerLabels(base).map((l) => l.id)).toEqual(ids);
    const labels = projectViewerLabels({
      ...base,
      priorityIds: ["s1", "feat1", "e1"],
      priority: (l) => {
        seen.push(l.id);
        return 0;
      },
      avoidOverlap: true,
    });
    expect(seen).toEqual(ids);
    expect(labels.map((l) => l.id)).toEqual(ids);
  });

  it("filters before ranking, preserves equal scores and fills rejected slots", () => {
    const labels = projectViewerLabels({
      ...makeBaseCtx(),
      limit: 3,
      avoidOverlap: true,
      priorityIds: ["s1", "s2", "e1"],
      priority: (l) => (l.id === "e1" ? false : l.kind === "feature" ? 4 : NaN),
    });
    expect(labels.map((l) => l.id)).toEqual(["s1", "feat1", "s3"]);
  });

  it("keeps the first colliding priority and rejects off-floor, hidden and zoom-filtered IDs", () => {
    const ctx = {
      ...makeBaseCtx(),
      priorityIds: ["s2", "s1", "s3"],
      avoidOverlap: true,
    };
    expect(projectViewerLabels(ctx).map((l) => l.id)).toEqual([
      "s1",
      "s3",
      "feat1",
      "e1",
    ]);
    expect(projectViewerLabels({ ...ctx, floor: "f2" })).toEqual([]);
    expect(
      projectViewerLabels({ ...ctx, placeOwner: new Set(), kinds: ["seat"] }),
    ).toEqual([]);
    expect(
      projectViewerLabels({ ...ctx, minSeatLabelScale: 2, kinds: ["seat"] }),
    ).toEqual([]);
    expect(
      projectViewerLabels({ ...ctx, kinds: ["feature"] }).map((l) => l.id),
    ).toEqual(["feat1"]);
  });

  it("reserves marker boxes independently of label-to-label avoidance", () => {
    const area = Object.freeze({ x: 250, y: 100, width: 10, height: 10 });
    const ctx = {
      ...makeBaseCtx(),
      limit: 2,
      priorityIds: ["s3"],
      reservedAreas: [area],
    };
    expect(projectViewerLabels(ctx).map((l) => l.id)).toEqual(["s1", "s2"]);
    expect(
      projectViewerLabels({ ...ctx, avoidOverlap: true }).map((l) => l.id),
    ).toEqual(["s1", "feat1"]);
    expect(
      projectViewerLabels({
        ...ctx,
        reservedAreas: [
          { ...area, x: NaN },
          { ...area, height: 0 },
        ],
      }).map((l) => l.id),
    ).toEqual(["s3", "s1"]);
  });

  it("uses CSS center coordinates, custom dimensions and a single gap at touching edges", () => {
    const base = {
      ...makeBaseCtx(),
      limit: 1,
      measure: () => ({ width: 20, height: 20 }),
      gap: 4,
    };
    const area = { x: 76, y: 100, width: 20, height: 20 };
    expect(projectViewerLabels({ ...base, reservedAreas: [area] })[0].id).toBe(
      "s1",
    );
    expect(
      projectViewerLabels({ ...base, reservedAreas: [{ ...area, x: 77 }] })[0]
        .id,
    ).toBe("s2");
  });

  it("can hide a feature name without changing the feature", () => {
    const ctx = makeBaseCtx();
    const features = ctx.features.map((f) => ({ ...f, showLabel: false }));
    expect(
      projectViewerLabels({ ...ctx, features }).some(
        (l) => l.kind === "feature",
      ),
    ).toBe(false);
  });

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

  it("projects sorted sticky row rail items with custom formatter and filter", () => {
    const seats = [
      {
        id: "s1",
        floorId: "f1",
        entityId: "b1",
        rowLabel: "A",
        seatLabel: "1",
        rotation: 0,
        position: { x: 0, y: 0, z: 2 },
      },
      {
        id: "s2",
        floorId: "f1",
        entityId: "b1",
        rowLabel: "A",
        seatLabel: "2",
        position: { x: 1, y: 0, z: 2 },
      },
      {
        id: "s3",
        floorId: "f1",
        entityId: "b1",
        rowLabel: "B",
        seatLabel: "1",
        position: { x: 0, y: 0, z: 1 },
      },
      {
        id: "s4",
        floorId: "f1",
        entityId: "b1",
        rowLabel: "C",
        seatLabel: "1",
        position: { x: 0, y: 0, z: 500 },
      },
    ];
    const items = projectViewerRowRail({
      screenWidth: 400,
      floor: "f1",
      scale: 2,
      screenHeight: 400,
      metersPerUnit: 0.05,
      seats: seats as never,
      placeOwner: new Set(["s1", "s2", "s3", "s4"]),
      formatRowLabel: (s) => `${s.rowLabel}排`,
      filter: (s) => s.rowLabel !== "C",
      toGlobal: (p) => ({ x: p.x * 2, y: p.y * 2 }),
    });
    expect(items.map((i) => i.rowLabel)).toEqual(["B排", "A排"]);
    expect(items[0].screenY).toBeLessThan(items[1].screenY);
    expect(items[0].height).toBeCloseTo(22);
    expect(items[1].seatCount).toBe(2);
    expect(items[1].entityIds).toEqual(["b1"]);
    expect(items[1].worldCenter).toEqual({ x: 0.5, z: 2 });
    expect(items[1].minScreenX).toBeCloseTo(0);
    expect(items[1].maxScreenX).toBeCloseTo(40);
    expect(items[1].screenX).toBeCloseTo(20);
    expect(items[1].recommendedSide).toBe("left");
  });

  it("detects adjacent-entity horizontal clearance and recommends unobstructed side in projectViewerRowRail", () => {
    const seats = [
      {
        id: "l1",
        floorId: "f1",
        entityId: "left",
        rowLabel: "A",
        seatLabel: "1",
        rotation: 0,
        position: { x: 0, y: 0, z: 1 },
      },
      {
        id: "c1",
        floorId: "f1",
        entityId: "center",
        rowLabel: "A",
        seatLabel: "2",
        position: { x: 2, y: 0, z: 1 },
      },
    ];
    const centerItems = projectViewerRowRail({
      screenWidth: 400,
      floor: "f1",
      entityId: "center",
      scale: 1,
      screenHeight: 400,
      metersPerUnit: 0.05,
      seats: seats as never,
      placeOwner: new Set(["l1", "c1"]),
      toGlobal: (p) => ({ x: p.x, y: p.y }),
    });
    expect(centerItems).toHaveLength(1);
    expect(centerItems[0].clearLeftPx).toBeCloseTo(40);
    expect(centerItems[0].clearRightPx).toBeUndefined();
    expect(centerItems[0].recommendedSide).toBe("right");
  });

  it("orders overlapping labels by priorityOrder when avoidOverlap is enabled", () => {
    const labels = projectViewerLabels({
      floor: "f1",
      scale: 1,
      screenWidth: 400,
      screenHeight: 300,
      metersPerUnit: 0.1,
      avoidOverlap: true,
      priorityOrder: ["feature", "entity", "seat"],
      visibleSeatOverlays: [["s1", { label: "1A" }]],
      getSeat: () => ({
        id: "s1",
        floorId: "f1",
        entityId: "e1",
        rowLabel: "A",
        seatLabel: "1",
        rotation: 0,
        position: { x: 10, y: 0, z: 10 },
        accessible: false,
        companion: false,
        aisleBefore: false,
      }),
      placeOwner: new Set(["s1"]),
      features: [
        {
          id: "feat-1",
          floorId: "f1",
          role: "zone",
          name: "VIP区",
          position: { x: 10, y: 0, z: 10 },
          rotation: 0,
          width: 4,
          depth: 0,
        },
      ],
      entities: [],
      entityIndex: new Map(),
      toGlobal: (p) => ({ x: p.x, y: p.y }),
    });
    // Seat overlay and feature overlap near (100, 100); feature wins via priorityOrder
    expect(labels.map((l) => l.id)).toEqual(["feat-1"]);
  });
});

describe("viewport row anchors", () => {
  const seats = [
    [-100, 300],
    [70, 19],
    [20, 33],
    [50, 25],
    [9, -1],
    [102, 10],
  ].map(([x, z], i) => ({
    id: String(i),
    floorId: "f",
    entityId: "b",
    rowLabel: "A",
    position: { x, z, y: 0 },
  }));
  const ctx = {
    floor: "f",
    screenWidth: 100,
    screenHeight: 50,
    scale: 1,
    metersPerUnit: 1,
    seats: seats as never,
    placeOwner: new Set(seats.map((s) => s.id)),
    toGlobal: (p: { x: number; y: number }) => p,
  };
  it("keeps the row center by default, even if the center is off screen", () => {
    expect(projectViewerRowRail(ctx)).toEqual(
      projectViewerRowRail({ ...ctx, anchor: "row-center" }),
    );
    const left = projectViewerRowRail({ ...ctx, anchor: "viewport-left" })[0];
    expect(left).toMatchObject({ screenX: 20, screenY: 33, seatCount: 6 });
    expect(left.worldCenter.z).toBeGreaterThan(50);
    expect(
      projectViewerRowRail({ ...ctx, anchor: "viewport-right" })[0],
    ).toMatchObject({ screenX: 70, screenY: 19 });
    expect(
      projectViewerRowRail({ ...ctx, anchor: { screenX: 45 } })[0],
    ).toMatchObject({ screenX: 50, screenY: 25 });
  });
  it("optionally keeps anchored row capsules separated in CSS pixels", () => {
    const rows = [-10, 1, 1, 8, 11, 24, 55].map((z, i) => ({
      ...seats[0],
      id: String(i),
      rowLabel: String(i),
      position: { x: 20, z, y: 0 },
    }));
    const input = {
      ...ctx,
      seats: rows as never,
      placeOwner: new Set(rows.map(({ id }) => id)),
      minHeight: 8,
    };
    const all = projectViewerRowRail(input);
    expect(all.map(({ rowLabel }) => rowLabel)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
    ]);
    expect(projectViewerRowRail({ ...input, minGapPx: 0 })).toEqual([
      all[0],
      all[3],
      all[4],
    ]);
    expect(projectViewerRowRail({ ...input, minGapPx: 3 })).toEqual([
      all[0],
      all[4],
    ]);
    expect(
      projectViewerRowRail({ ...input, anchor: "viewport-left", minGapPx: 0 }),
    ).toEqual([all[0], all[3], all[4]]);
    for (const minGapPx of [-1, NaN, Infinity]) {
      expect(() => projectViewerRowRail({ ...input, minGapPx })).toThrow(
        expect.objectContaining({ code: "INVALID_ARGUMENT" }),
      );
    }
  });
  it("tracks pan, excludes filtered and offscreen seats, and rejects invalid CSS coordinates", () => {
    const anchor = "viewport-left" as const;
    const pan = (dx: number) =>
      projectViewerRowRail({
        ...ctx,
        anchor,
        toGlobal: ({ x, y }) => ({ x: x + dx, y }),
      });
    expect(pan(-21)[0]).toMatchObject({ screenX: 29, screenY: 25 });
    expect(pan(-200)).toEqual([]);
    expect(
      projectViewerRowRail({ ...ctx, anchor, filter: (s) => s.id !== "2" })[0]
        .screenX,
    ).toBe(50);
    expect(() =>
      projectViewerRowRail({ ...ctx, anchor: { screenX: NaN } }),
    ).toThrow(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
  });
});

it("projects a custom rail with a bounded number of camera transforms", () => {
  const seats = Array.from({ length: 10000 }, (_, i) => ({
    id: String(i),
    floorId: "f",
    entityId: i < 5000 ? "a" : "b",
    rowLabel: "A",
    position: { x: i, z: (i % 2) + 2 },
  }));
  let calls = 0;
  const [item] = projectViewerRowRail({
    anchor: { screenX: 72 },
    scale: 2,
    metersPerUnit: 0.5,
    floor: "f",
    screenWidth: 120,
    screenHeight: 80,
    seats: seats as never,
    placeOwner: new Set(seats.map((s) => s.id)),
    toGlobal: ({ x, y }) => {
      calls++;
      return { x: x * 2 - 4, y: y * 2 + 12 };
    },
  });
  expect(item).toMatchObject({ screenX: 72, screenY: 24 });
  expect(calls).toBe(1);
});
