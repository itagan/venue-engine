import { describe, expect, it } from "vitest";
import { findRoute } from "../../packages/venue-engine/src/routing";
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
    id: "route-doc",
    name: "Multi-floor Venue",
    floors: [
      { id: "f1", name: "F1", elevation: 0 },
      { id: "f2", name: "F2", elevation: 5 },
    ],
    bands: [],
    entities: [],
    seats: [
      {
        id: "seat-f1",
        entityId: "stand-f1",
        floorId: "f1",
        position: { x: 0, y: 0, z: 0 },
        angle: 0,
        rowLabel: "A",
        seatLabel: "1",
      },
      {
        id: "seat-f2",
        entityId: "stand-f2",
        floorId: "f2",
        position: { x: 10, y: 5, z: 0 },
        angle: 0,
        rowLabel: "B",
        seatLabel: "1",
      },
    ],
    features: [
      {
        id: "wall-1",
        floorId: "f1",
        role: "obstacle",
        name: "Wall",
        position: { x: 5, y: 0, z: 0 },
        rotation: 0,
        width: 1,
        depth: 6,
      },
    ],
  };
}

describe("findRoute", () => {
  it("routes around an obstacle on a single floor", () => {
    const doc = makeDoc();
    const res = findRoute(
      doc,
      { floorId: "f1", x: 0, z: 0 },
      { floorId: "f1", x: 10, z: 0 },
      { cellSize: 0.5, agentRadius: 0.25, color: "#1769ed" },
    );
    expect(res).toBeDefined();
    expect(res!.connectorsUsed).toEqual([]);
    expect(res!.segments).toHaveLength(1);
    expect(res!.segments[0].startMarker).toBe(true);
    expect(res!.segments[0].endMarker).toBe(true);
    expect(res!.segments[0].color).toBe("#1769ed");
    // Straight line is 10m; detouring around a 6m wall must exceed 10m
    expect(res!.distance).toBeGreaterThan(10.5);
  });

  it("returns undefined when target is completely enclosed by obstacles", () => {
    const doc = makeDoc();
    doc.features = [
      {
        id: "w-n",
        floorId: "f1",
        role: "obstacle",
        name: "N",
        position: { x: 10, y: 0, z: -2 },
        rotation: 0,
        width: 5,
        depth: 1,
      },
      {
        id: "w-s",
        floorId: "f1",
        role: "obstacle",
        name: "S",
        position: { x: 10, y: 0, z: 2 },
        rotation: 0,
        width: 5,
        depth: 1,
      },
      {
        id: "w-e",
        floorId: "f1",
        role: "obstacle",
        name: "E",
        position: { x: 12, y: 0, z: 0 },
        rotation: 0,
        width: 1,
        depth: 5,
      },
      {
        id: "w-w",
        floorId: "f1",
        role: "obstacle",
        name: "W",
        position: { x: 8, y: 0, z: 0 },
        rotation: 0,
        width: 1,
        depth: 5,
      },
    ];
    expect(
      findRoute(
        doc,
        { floorId: "f1", x: 0, z: 0 },
        { floorId: "f1", x: 10, z: 0 },
      ),
    ).toBeUndefined();
  });

  it("routes across floors and honors accessibleOnly connector filter", () => {
    const doc = makeDoc();
    doc.features = [];
    const connectors = [
      {
        id: "stairs-1",
        fromFloorId: "f1",
        toFloorId: "f2",
        from: { x: 2, z: 0 },
        to: { x: 2, z: 0 },
        cost: 2,
        accessible: false,
      },
      {
        id: "elevator-1",
        fromFloorId: "f1",
        toFloorId: "f2",
        from: { x: 0, z: 5 },
        to: { x: 0, z: 5 },
        cost: 4,
        accessible: true,
      },
    ];

    const normal = findRoute(
      doc,
      { seatId: "seat-f1" },
      { seatId: "seat-f2" },
      { connectors },
    );
    expect(normal?.connectorsUsed).toEqual(["stairs-1"]);
    expect(normal?.segments).toHaveLength(2);
    expect(normal?.segments[0].startMarker).toBe(true);
    expect(normal?.segments[1].endMarker).toBe(true);

    const accessible = findRoute(
      doc,
      { seatId: "seat-f1" },
      { seatId: "seat-f2" },
      { connectors, accessibleOnly: true },
    );
    expect(accessible?.connectorsUsed).toEqual(["elevator-1"]);
  });

  it("throws VenueError for unknown endpoints or invalid options", () => {
    const doc = makeDoc();
    expect(() =>
      findRoute(doc, { seatId: "missing" }, { floorId: "f1", x: 0, z: 0 }),
    ).toThrow(VenueError);
    expect(() =>
      findRoute(
        doc,
        { floorId: "no-floor", x: 0, z: 0 },
        { floorId: "f1", x: 0, z: 0 },
      ),
    ).toThrow(VenueError);
    expect(() =>
      findRoute(
        doc,
        { floorId: "f1", x: 0, z: 0 },
        { floorId: "f1", x: 1, z: 0 },
        { cellSize: 0 },
      ),
    ).toThrow(VenueError);
  });
});
