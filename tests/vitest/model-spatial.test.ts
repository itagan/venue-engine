import { describe, expect, it } from "vitest";
import {
  findStandingOverlaps,
  summarizeVenueEntities,
} from "../../packages/venue-model/src/spatial";
import { VenueError } from "../../packages/venue-geometry/src/errors";
import type { VenueDocument } from "../../packages/venue-model/src";

const baseDoc = (): VenueDocument => ({
  schemaVersion: 2,
  id: "doc-1",
  name: "Venue",
  floors: [{ id: "f1", name: "正厅", elevation: 0 }],
  coordinates: {
    unit: "m",
    up: "Y",
    plane: "XZ",
    rotation: "clockwise-degrees",
  },
  presentation: { metersPerUnit: 1, palette: [{ id: "b1", color: "#008877" }] },
  entities: [
    {
      id: "stand-1",
      floorId: "f1",
      kind: "rows",
      name: "A区",
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      width: 4,
      depth: 2,
      height: 1,
      styleId: "b1",
    },
    {
      id: "pit-1",
      floorId: "f1",
      kind: "standing",
      name: "站立区",
      position: { x: 5, y: 0, z: 0 },
      rotation: 0,
      width: 4,
      depth: 4,
      height: 0.1,
      capacity: 100,
      styleId: "b1",
    },
  ],
  seats: [
    {
      id: "s1",
      entityId: "stand-1",
      floorId: "f1",
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      accessible: false,
      companion: false,
      aisleBefore: false,
      rowLabel: "1排",
      seatLabel: "1座",
      styleId: "b1",
    },
    {
      id: "s2",
      entityId: "stand-1",
      floorId: "f1",
      position: { x: 5.2, y: 0, z: 0 },
      rotation: 0,
      accessible: false,
      companion: false,
      aisleBefore: false,
      rowLabel: "1排",
      seatLabel: "2座",
      styleId: "b1",
    },
  ],
});

describe("venue-model spatial helpers", () => {
  it("ignores seats wholly inside a hole but counts contact with its rim", () => {
    const doc = baseDoc();
    const ring = (r: number) =>
      [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r],
      ].map(([x, z]) => ({ x: x + 5, y: 0, z }));
    doc.entities[1].outline = ring(2);
    doc.entities[1].holes = [ring(0.5)];
    expect(findStandingOverlaps(doc, 0.29)).toEqual([]);
    expect(findStandingOverlaps(doc, 0.3)[0].seatIds).toEqual(["s2"]);
  });
  it("detects seats overlapping standing zones including edge-touching seats", () => {
    const doc = baseDoc();
    const issues = findStandingOverlaps(doc, 0.25);
    expect(issues).toHaveLength(1);
    expect(issues[0].standingEntityId).toBe("pit-1");
    expect(issues[0].seatIds).toEqual(["s2"]);

    // Negative seat radius throws VenueError
    expect(() => findStandingOverlaps(doc, -0.1)).toThrow(VenueError);

    // Document with no standing zones returns empty
    doc.entities = doc.entities.filter((e) => e.kind !== "standing");
    expect(findStandingOverlaps(doc)).toEqual([]);
  });

  it("summarizes stands and standing zones and validates standing capacity", () => {
    const doc = baseDoc();
    const summary = summarizeVenueEntities(doc);
    expect(summary).toHaveLength(2);
    expect(summary[0]).toMatchObject({
      entityId: "stand-1",
      kind: "stand",
      totalCount: 2,
      floorName: "正厅",
    });
    expect(summary[1]).toMatchObject({
      entityId: "pit-1",
      kind: "standing",
      totalCount: 100,
    });

    // Invalid standing capacity throws VenueError
    doc.entities[1].capacity = 0;
    expect(() => summarizeVenueEntities(doc)).toThrow(VenueError);
  });
});
