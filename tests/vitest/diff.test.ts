import { describe, expect, it } from "vitest";
import { toVenueDocument } from "@itagan/venue-model";
import { block } from "@itagan/venue-placement";
import type { VenueDocument, VenueSeat } from "../../packages/venue-model/src";
import { diffVenueDocuments } from "../../packages/venue-model/src/diff";
import * as rootEngine from "../../packages/venue-engine/src/index";
import * as sceneEngine from "../../packages/venue-engine/src/scene";
import { isVenueError } from "@itagan/venue-geometry";

function makeBaseDoc(): VenueDocument {
  return toVenueDocument({
    id: "venue-diff-1",
    name: "Diff Hall",
    version: 1,
    metersPerUnit: 0.05,
    bands: [
      { id: "std", name: "Standard", color: "#3b82f6" },
      { id: "vip", name: "VIP", color: "#f59e0b" },
    ],
    areas: [
      {
        id: "f1",
        name: "Floor 1",
        elevation: 0,
        blocks: [
          block("rows", "Section A", 0, 0, "std", { rows: 2, cols: 2 }),
          block("rows", "Section B", 100, 0, "std", { rows: 1, cols: 2 }),
          block("standing", "Pit", 0, -100, "std", { capacity: 100 }),
        ],
      },
    ],
  });
}

describe("diffVenueDocuments (I3)", () => {
  it("is exported from both root and ./scene while legacy compareSeats is removed", () => {
    expect(rootEngine.diffVenueDocuments).toBe(diffVenueDocuments);
    expect(sceneEngine.diffVenueDocuments).toBe(diffVenueDocuments);
    expect("compareSeats" in sceneEngine).toBe(false);
  });

  it("returns hasChanges=false for identical documents and ignores epsilon jitter", () => {
    const before = makeBaseDoc();
    const after = structuredClone(before);
    // Micro float drift within default epsilons (1e-4 m, 1e-3 deg)
    after.seats[0].position.x += 5e-5;
    after.seats[0].rotation += 5e-4;
    after.entities[0].position.z -= 2e-5;

    const diff = diffVenueDocuments(before, after);
    expect(diff.hasChanges).toBe(false);
    expect(diff.seats).toEqual({
      added: [],
      removed: [],
      moved: [],
      relabelled: [],
      attributeChanged: [],
      retained: before.seats.length,
    });
    expect(diff.entities).toEqual({
      added: [],
      removed: [],
      updated: [],
      retained: before.entities.length,
    });
    expect(diff.conflicts).toEqual([]);
  });

  it("classifies seat add/remove/move/relabel/attribute changes and entity updates", () => {
    const before = makeBaseDoc();
    const after = structuredClone(before);
    const secA = after.entities[0];
    const secB = after.entities[1];
    const pit = after.entities[2];

    const s0 = after.seats[0]; // moved
    s0.position.x += 0.25;

    const s1 = after.seats[1]; // relabelled
    s1.rowLabel = "VIP-1";
    s1.seatLabel = "101";

    const s2 = after.seats[2]; // attribute changed + migrated to secB
    s2.accessible = true;
    s2.styleId = "vip";
    s2.entityId = secB.id;
    s2.hasNote = true;

    const removedSeat = after.seats.splice(3, 1)[0]; // removed

    const addedSeat: VenueSeat = {
      ...s0,
      id: "seat-new-1",
      position: { x: 5, y: 0, z: 5 },
      seatLabel: "99",
    };
    after.seats.push(addedSeat);

    // Standing capacity change
    pit.capacity = 150;

    // Add a new entity
    after.entities.push({
      id: "stage-new",
      floorId: "f1",
      kind: "stage",
      name: "New Stage",
      position: { x: 0, y: 0, z: -10 },
      rotation: 0,
      width: 10,
      depth: 4,
      height: 1,
    });

    const diff = diffVenueDocuments(before, after, {
      protectedSeatIds: [
        s0.id,
        s1.id,
        s2.id,
        removedSeat.id,
        "non-existent-seat",
      ],
      protectedEntityIds: [pit.id, secA.id, "non-existent-entity"],
    });

    expect(diff.hasChanges).toBe(true);
    expect(diff.seats.added).toEqual(["seat-new-1"]);
    expect(diff.seats.removed).toEqual([removedSeat.id]);
    expect(diff.seats.moved).toEqual([s0.id]);
    expect(diff.seats.relabelled).toEqual([s1.id]);
    expect(diff.seats.attributeChanged).toEqual([
      {
        seatId: s2.id,
        entityId: secB.id,
        floorId: "f1",
        fields: ["accessible", "styleId", "entityId", "hasNote"],
      },
    ]);
    expect(diff.seats.retained).toBe(before.seats.length - 1);

    expect(diff.entities.added).toEqual(["stage-new"]);
    expect(diff.entities.removed).toEqual([]);
    expect(diff.entities.updated).toEqual([
      {
        entityId: pit.id,
        floorId: "f1",
        fields: ["capacity"],
      },
    ]);
    expect(diff.entities.retained).toBe(before.entities.length);

    // Conflicts: protected non-existent IDs must not produce synthetic conflicts
    expect(diff.conflicts).toEqual([
      { target: "seat", id: removedSeat.id, kind: "removed" },
      { target: "seat", id: s0.id, kind: "moved", fields: ["position"] },
      {
        target: "seat",
        id: s1.id,
        kind: "relabelled",
        fields: ["rowLabel", "seatLabel"],
      },
      {
        target: "seat",
        id: s2.id,
        kind: "attributeChanged",
        fields: ["accessible", "styleId", "entityId", "hasNote"],
      },
      {
        target: "entity",
        id: pit.id,
        kind: "capacityChanged",
        fields: ["capacity"],
      },
    ]);
  });

  it("reports removed protected entities and rejects invalid documents", () => {
    const before = makeBaseDoc();
    const after = structuredClone(before);
    const pit = after.entities.pop()!;

    const diff = diffVenueDocuments(before, after, {
      protectedEntityIds: [pit.id],
    });
    expect(diff.entities.removed).toEqual([pit.id]);
    expect(diff.conflicts).toEqual([
      { target: "entity", id: pit.id, kind: "removed" },
    ]);

    try {
      diffVenueDocuments({} as VenueDocument, after);
      expect.unreachable("should throw INVALID_DOCUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_DOCUMENT")).toBe(true);
    }

    try {
      diffVenueDocuments(before, after, { positionEpsilon: -1 });
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
    }
  });

  it("supports ignoreMoved, conflictKinds allowlist, and minEntityCapacity constraints", () => {
    const before = makeBaseDoc();
    const after = structuredClone(before);
    const s0 = after.seats[0];
    const s1 = after.seats[1];
    const pit = after.entities[2]; // capacity 100

    s0.position.x += 0.5; // pure coordinate adjustment
    s1.seatLabel = "999"; // relabelled
    pit.capacity = 140; // standing zone expansion

    // ignoreMoved + minEntityCapacity (140 >= 60): allows pure move & expansion, keeps relabel conflict
    const expanded = diffVenueDocuments(before, after, {
      protectedSeatIds: [s0.id, s1.id],
      protectedEntityIds: [pit.id],
      ignoreMoved: true,
      minEntityCapacity: { [pit.id]: 60 },
    });
    expect(expanded.seats.moved).toEqual([s0.id]);
    expect(expanded.conflicts).toEqual([
      {
        target: "seat",
        id: s1.id,
        kind: "relabelled",
        fields: ["seatLabel"],
      },
    ]);

    // Shrinking below minEntityCapacity emits capacityChanged conflict (Map form supported)
    pit.capacity = 50;
    const shrunk = diffVenueDocuments(before, after, {
      protectedSeatIds: [s0.id, s1.id],
      protectedEntityIds: [pit.id],
      conflictKinds: ["removed", "relabelled", "capacityChanged"],
      minEntityCapacity: new Map([[pit.id, 60]]),
    });
    expect(shrunk.conflicts).toEqual([
      {
        target: "seat",
        id: s1.id,
        kind: "relabelled",
        fields: ["seatLabel"],
      },
      {
        target: "entity",
        id: pit.id,
        kind: "capacityChanged",
        fields: ["capacity"],
      },
    ]);

    // Validation rejects unknown conflict kind and negative minEntityCapacity
    expect(() =>
      diffVenueDocuments(before, after, {
        conflictKinds: ["unknown" as never],
      }),
    ).toThrow();
    expect(() =>
      diffVenueDocuments(before, after, {
        minEntityCapacity: { [pit.id]: -5 },
      }),
    ).toThrow();
  });

  it("tracks floor add/remove/update (name & elevation) and entity section changes", () => {
    const before = makeBaseDoc();
    const after = structuredClone(before);
    after.floors[0].name = "Main Hall";
    after.floors[0].elevation = 2.5;
    after.floors.push({ id: "f2", name: "Balcony", elevation: 6 });
    after.entities[0].section = "VIP East";

    const diff = diffVenueDocuments(before, after);
    expect(diff.hasChanges).toBe(true);
    expect(diff.floors).toEqual({
      added: ["f2"],
      removed: [],
      updated: [{ floorId: "f1", fields: ["name", "elevation"] }],
      retained: 1,
    });
    expect(diff.entities.updated).toEqual([
      {
        entityId: after.entities[0].id,
        floorId: "f1",
        fields: ["section"],
      },
    ]);

    // Floor-only name change sets hasChanges = true
    const floorOnly = structuredClone(before);
    floorOnly.floors[0].name = "Level 1";
    const floorDiff = diffVenueDocuments(before, floorOnly);
    expect(floorDiff.hasChanges).toBe(true);
    expect(floorDiff.floors.updated).toEqual([
      { floorId: "f1", fields: ["name"] },
    ]);
  });
});
