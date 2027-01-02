import { describe, expect, it } from "vitest";
import {
  checkEntitySightlines,
  createAssemblyIndex,
  entityPolicy,
  toSpatialVolumes,
} from "../../packages/venue-engine/src/assembly";
import { VenueError } from "../../packages/venue-geometry/src/errors";
import type { VenueDocument } from "../../packages/venue-model/src";

function makeDoc(): VenueDocument {
  return {
    schemaVersion: 2,
    coordinates: {
      unit: "m",
      plane: "XZ",
      up: "Y",
      rotation: "clockwise-degrees",
    },
    id: "asm-suite",
    name: "Assembly Test",
    floors: [{ id: "f1", name: "F1", elevation: 0 }],
    room: { width: 20, depth: 20, origin: "center" },
    seats: [
      {
        id: "s1",
        entityId: "tbl-a",
        floorId: "f1",
        position: { x: 0, y: 0, z: 0.9 },
        rotation: 0,
        accessible: false,
        companion: false,
        aisleBefore: false,
        rowLabel: "A",
        seatLabel: "1",
      },
      {
        id: "s2",
        entityId: "tbl-b",
        floorId: "f1",
        position: { x: 6, y: 0, z: 0.9 },
        rotation: 0,
        accessible: false,
        companion: false,
        aisleBefore: false,
        rowLabel: "B",
        seatLabel: "1",
      },
    ],
    entities: [
      {
        id: "tbl-a",
        floorId: "f1",
        kind: "object",
        name: "Table A",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 2,
        depth: 2,
        height: 1,
      },
      {
        id: "tbl-b",
        floorId: "f1",
        kind: "object",
        name: "Table B",
        position: { x: 6, y: 0, z: 0 },
        rotation: 0,
        width: 2,
        depth: 2,
        height: 1,
      },
      {
        id: "stage-p",
        floorId: "f1",
        kind: "stage",
        name: "Protected Stage",
        position: { x: 0, y: 0, z: -6 },
        rotation: 0,
        width: 6,
        depth: 2,
        height: 1.5,
        spatial: { protected: true, occupiesSpace: true },
      },
      {
        id: "pillar-1",
        floorId: "f1",
        kind: "object",
        name: "Pillar",
        position: { x: 3, y: 0, z: 4 },
        rotation: 0,
        width: 1,
        depth: 1,
        height: 4,
      },
    ],
  };
}

describe("createAssemblyIndex", () => {
  it("applies grid snap, rotation, members lookup and room clamping", () => {
    const doc = makeDoc();
    const index = createAssemblyIndex({
      document: doc,
      geometryRevision: 1,
    });
    expect(index.members("tbl-a").map((e) => e.id)).toEqual(["tbl-a"]);

    const snapped = index.plan("tbl-a", {
      translation: { x: 1.23, y: 0, z: 0.77 },
      rotation: 45,
      grid: 0.5,
      tolerance: 0.3,
    });
    expect(snapped.collisions).toEqual([]);
    expect(snapped.command.edits).toHaveLength(1);
    expect(snapped.command.baseRevision).toBe(1);

    // Room boundary enforcement rejects moving outside the 20x20 room
    expect(() =>
      index.plan("tbl-a", {
        translation: { x: 30, y: 0, z: 0 },
        enforceRoom: true,
        rejectCollisions: true,
      }),
    ).toThrow(VenueError);

    const roomHit = index.plan("tbl-a", {
      translation: { x: 30, y: 0, z: 0 },
      enforceRoom: true,
      roomMargin: 0.5,
    });
    expect(roomHit.collisions.some((c) => c.reason === "room")).toBe(true);
  });

  it("detects continuous swept collisions, protected footprints, and seat collisions", () => {
    const doc = makeDoc();
    const index = createAssemblyIndex({
      document: doc,
      geometryRevision: 1,
    });

    // Sweeping straight through tbl-b (at x=6) to x=12 must report collision
    const swept = index.plan("tbl-a", {
      translation: { x: 12, y: 0, z: 0 },
      continuous: true,
    });
    expect(swept.collisions.some((c) => c.otherId === "tbl-b" && c.swept)).toBe(
      true,
    );

    // Protected stage collision
    const prot = index.plan("tbl-a", {
      translation: { x: 0, y: 0, z: -6 },
    });
    expect(
      prot.collisions.some(
        (c) => c.otherId === "stage-p" && c.reason === "protected",
      ),
    ).toBe(true);

    // Seat collision detection
    const seatHit = index.plan("tbl-a", {
      translation: { x: 6, y: 0, z: 0 },
      seatRadius: 0.3,
      seatClearance: 0.2,
    });
    expect(seatHit.collisions.some((c) => c.otherId === "tbl-b")).toBe(true);
  });

  it("supports avoid() to resolve a collision-free pose and evaluates entity sightlines", () => {
    const doc = makeDoc();
    const index = createAssemblyIndex({
      document: doc,
      geometryRevision: 1,
    });
    const avoided = index.avoid(
      "tbl-a",
      {
        translation: { x: 6, y: 0, z: 0 },
        continuous: false,
      },
      1,
    );
    expect(avoided).toBeDefined();
    expect(avoided!.collisions).toEqual([]);

    expect(entityPolicy(doc.entities[2]).protected).toBe(true);
    const vols = toSpatialVolumes(doc.entities, { floorId: "f1" });
    expect(vols.length).toBeGreaterThanOrEqual(4);

    const occlusions = checkEntitySightlines(doc.entities, [
      {
        id: "sl-1",
        floorId: "f1",
        from: { x: 0, y: 1.5, z: 4 },
        to: { x: 6, y: 1.5, z: 4 },
      },
    ]);
    expect(occlusions).toHaveLength(1);
    expect(occlusions[0].blockerId).toBe("pillar-1");
  });
});

it("localizes volumes once per included entity and keeps footprint outputs independent", async () => {
  const { footprint } = await import("../../packages/venue-engine/src/space");
  const doc = makeDoc();
  const e = doc.entities[0];
  e.outline = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: 0 },
  ];
  const poly = footprint(e);
  poly[0].x = 8;
  expect(e.outline[0].x).toBe(1);
  let calls = 0;
  const volumes = toSpatialVolumes([e, { ...e, floorId: "f2" }], {
    floorId: "f1",
    label: (item) => {
      calls++;
      return "Label " + item.id;
    },
  });
  expect(calls).toBe(1);
  expect(volumes[0].label).toBe("Label " + e.id);
  expect(toSpatialVolumes([e], { label: () => "" })[0].label).toBe("");
});
