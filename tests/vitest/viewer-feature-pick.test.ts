import { describe, expect, it } from "vitest";
import type {
  VenueDocument,
  VenueSpatialFeature,
} from "../../packages/venue-model/src";
import {
  createViewerSpace,
  hitSpatialFeature,
} from "../../packages/venue-renderer/src/viewer-space";
import { projectDocument } from "../../packages/venue-renderer/src/project";

function makeDoc(features: VenueSpatialFeature[]): VenueDocument {
  return {
    schemaVersion: 2,
    id: "pick-test",
    name: "Pick Test",
    coordinates: {
      unit: "m",
      up: "Y",
      plane: "XZ",
      rotation: "clockwise-degrees",
    },
    presentation: {
      metersPerUnit: 0.1,
      palette: [{ id: "std", color: "#2563eb" }],
    },
    floors: [
      { id: "f1", name: "F1", elevation: 0 },
      { id: "f2", name: "F2", elevation: 4 },
    ],
    entities: [
      {
        id: "stage-1",
        floorId: "f1",
        kind: "stage",
        name: "Stage",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 2,
        height: 1,
      },
      {
        id: "rows-1",
        floorId: "f1",
        kind: "rows",
        name: "Rows",
        position: { x: 0, y: 0, z: 6 },
        rotation: 0,
        width: 4,
        depth: 2,
        height: 1,
      },
    ],
    seats: [
      {
        id: "s1",
        floorId: "f1",
        entityId: "rows-1",
        position: { x: 0, y: 0, z: 6 },
        rotation: 0,
        rowLabel: "1",
        seatLabel: "1",
        styleId: "std",
        accessible: false,
        companion: false,
        aisleBefore: false,
      },
    ],
    features,
  };
}

describe("hitSpatialFeature & viewer-space feature picking", () => {
  const m = 0.1; // metersPerUnit => 1 meter = 10 world units
  const features: VenueSpatialFeature[] = [
    {
      id: "zone-base",
      floorId: "f1",
      role: "zone",
      name: "Base Zone",
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      width: 20,
      depth: 20,
    },
    {
      id: "rot-obstacle",
      floorId: "f1",
      role: "obstacle",
      name: "Rotated Pillar",
      position: { x: 10, y: 0, z: 0 },
      rotation: 45,
      width: 4,
      depth: 2,
    },
    {
      id: "upstairs-entry",
      floorId: "f2",
      role: "entrance",
      name: "F2 Entrance",
      position: { x: 10, y: 0, z: 0 },
      rotation: 0,
      width: 4,
      depth: 4,
    },
  ];

  it("matches rotated OBB corners accurately and respects floorId", () => {
    // Rotated 45° CW at (10, 0), width=4 (half=2), depth=2 (half=1)
    // Along local +X (2,0) in world is (10 + sqrt(2), sqrt(2))
    const hitInside = hitSpatialFeature(
      features,
      "f1",
      { x: (10 + 1.2) / m, y: 1.2 / m },
      m,
    );
    expect(hitInside).toEqual({
      featureId: "rot-obstacle",
      featureRole: "obstacle",
    });

    // At (10 + 1.2, -1.2), perpendicular to the rotated long axis (distance ~1.7 > depth/2=1)
    const hitOutside = hitSpatialFeature(
      features,
      "f1",
      { x: (10 + 1.2) / m, y: -1.2 / m },
      m,
    );
    expect(hitOutside).toBeUndefined();

    // Floor filtering: f2 returns upstairs-entry, not f1 obstacle
    const hitF2 = hitSpatialFeature(features, "f2", { x: 10 / m, y: 0 }, m);
    expect(hitF2).toEqual({
      featureId: "upstairs-entry",
      featureRole: "entrance",
    });
  });

  it("uses reverse draw order when features overlap", () => {
    const overlapping: VenueSpatialFeature[] = [
      {
        id: "bottom",
        floorId: "f1",
        role: "zone",
        name: "Bottom",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 10,
        depth: 10,
      },
      {
        id: "top",
        floorId: "f1",
        role: "corridor",
        name: "Top",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 4,
      },
    ];
    expect(hitSpatialFeature(overlapping, "f1", { x: 0, y: 0 }, m)).toEqual({
      featureId: "top",
      featureRole: "corridor",
    });
    expect(hitSpatialFeature(overlapping, "f1", { x: 4 / m, y: 0 }, m)).toEqual(
      {
        featureId: "bottom",
        featureRole: "zone",
      },
    );
  });

  it("defaults off and never preempts seats or entities in createViewerSpace.hit", () => {
    const doc = makeDoc(features);
    const { floors, scale } = projectDocument(doc);
    const seatMap = new Map(doc.seats.map((s) => [s.id, s]));
    const space = createViewerSpace(
      doc,
      floors,
      256,
      { getSeat: (id) => seatMap.get(id) },
      {},
      scale,
    );

    // Default (featuresEnabled omitted / false): empty spot inside zone-base returns {}
    expect(space.hit("f1", { x: -5 / scale, y: -5 / scale }, {})).toEqual({});

    // Enabled: empty spot inside zone-base returns feature hit
    expect(space.hit("f1", { x: -5 / scale, y: -5 / scale }, {}, true)).toEqual(
      {
        featureId: "zone-base",
        featureRole: "zone",
      },
    );

    // Enabled on entity (stage-1): entity wins over zone-base
    expect(space.hit("f1", { x: 0, y: 0 }, {}, true)).toEqual({
      entityId: "stage-1",
      kind: "stage",
    });

    // Enabled on seat (s1): seat wins over zone-base
    expect(space.hit("f1", { x: 0, y: 6 / scale }, {}, true)).toEqual({
      placeId: "s1",
      entityId: "rows-1",
      kind: "rows",
    });

    // Hidden features layer passes featuresEnabled = false
    expect(
      space.hit("f1", { x: -5 / scale, y: -5 / scale }, {}, false),
    ).toEqual({});
  });

  it("treats edgeOnly features as hollow borders so inner features remain pickable", () => {
    const layered: VenueSpatialFeature[] = [
      {
        id: "inner-zone",
        floorId: "f1",
        role: "zone",
        name: "Inner",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 8,
        depth: 8,
      },
      {
        id: "outer-border",
        floorId: "f1",
        role: "boundary",
        name: "Border",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 20,
        depth: 20,
        edgeOnly: true,
      },
    ];
    // Clicking inside the hollow border falls through to inner-zone
    expect(hitSpatialFeature(layered, "f1", { x: 0, y: 0 }, m)).toEqual({
      featureId: "inner-zone",
      featureRole: "zone",
    });
    // Clicking on the border edge hits outer-border
    expect(hitSpatialFeature(layered, "f1", { x: 9.8 / m, y: 0 }, m)).toEqual({
      featureId: "outer-border",
      featureRole: "boundary",
    });
  });

  it.each([
    [2, 16],
    [501, 1024],
    [70, 1],
  ])(
    "picks the closest seat in overlapping expanded targets (%i seats, chunk %i)",
    (count, size) => {
      const doc = makeDoc([]);
      doc.seats = Array.from({ length: count }, (_, i) => ({
        ...doc.seats[0],
        id: "s" + i,
        position: { x: i * 1.5, y: 0, z: 6 },
      }));
      const { floors, scale } = projectDocument(doc);
      const space = createViewerSpace(
        doc,
        floors,
        size,
        { getSeat: () => undefined },
        {},
        scale,
      );
      expect(space.hit("f1", { x: 15, y: 60 }, {}, false, 24).placeId).toBe(
        "s1",
      );
      expect(
        space.hit(
          "f1",
          { x: 12, y: 60 },
          { seat: { shape: "circle" } },
          false,
          24,
        ).placeId,
      ).toBe("s1");
      expect(space.hit("f1", { x: 7.5, y: 60 }, {}, false, 24).placeId).toBe(
        "s0",
      );
      expect(space.hit("f1", { x: 8, y: 60 }, {}).placeId).toBe("s0");
    },
  );

  it("prefers the closer seat across blocks when enlarged hit areas overlap", () => {
    const doc = makeDoc([]);
    doc.entities.push({ ...doc.entities[1], id: "other" });
    doc.seats.push({
      ...doc.seats[0],
      entityId: "other",
      id: "s2",
      position: { x: 1.5, y: 0, z: 6 },
    });
    const { floors, scale } = projectDocument(doc);
    const space = createViewerSpace(
      doc,
      floors,
      16,
      { getSeat: () => undefined },
      {},
      scale,
    );
    expect(space.hit("f1", { x: 0, y: 60 }, {}, false, 24).placeId).toBe("s1");
  });

  it("expands seat hit reach when minHitRadiusWorld exceeds default seat half-size", () => {
    const doc = makeDoc([]);
    doc.seats = [
      {
        id: "seat-1",
        rotation: 0,
        floorId: "f1",
        entityId: "rows-1",
        position: { x: 0, y: 0, z: 6 },
        rowLabel: "A",
        seatLabel: "1",
        accessible: false,
        companion: false,
        aisleBefore: false,
      },
    ];
    const { floors, scale } = projectDocument(doc);
    const space = createViewerSpace(
      doc,
      floors,
      16,
      { getSeat: (id) => doc.seats?.find((s) => s.id === id) },
      {},
      scale,
    );
    // Seat world position: x = 0, y = 6 / 0.1 = 60. Point 15 units away misses with default radius (9),
    // but hits when minHitRadiusWorld = 20.
    const pt = { x: 15, y: 60 };
    expect(space.hit("f1", pt, {}, false, 0).placeId).toBeUndefined();
    expect(space.hit("f1", pt, {}, false, 20).placeId).toBe("seat-1");
  });
});
