import { describe, expect, it } from "vitest";
import {
  extractRoutingLayout,
  findRoute,
} from "../../packages/venue-engine/src/routing";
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

  it("prefers low-cost corridor with corridorWeight: 0.2", () => {
    const doc = makeDoc();
    doc.features = [
      {
        id: "corridor-north",
        floorId: "f1",
        role: "corridor",
        name: "North Corridor",
        position: { x: 5, y: 0, z: -2 },
        rotation: 0,
        width: 10,
        depth: 1.5,
      },
    ];
    const res = findRoute(
      doc,
      { floorId: "f1", x: 0, z: 0 },
      { floorId: "f1", x: 10, z: 0 },
      { cellSize: 0.5, agentRadius: 0.1, corridorWeight: 0.2 },
    );
    expect(res).toBeDefined();
    // Should bend north toward z = -2 to ride the cheap corridor
    expect(Math.min(...res!.segments[0].points.map((p) => p.z))).toBeLessThan(
      -1,
    );
  });

  it("avoids cutting diagonally through single-sided obstacle corners", () => {
    const doc = makeDoc();
    doc.features = [
      {
        id: "corner-block",
        floorId: "f1",
        role: "obstacle",
        name: "Block",
        position: { x: 1, y: 0, z: 0 },
        rotation: 0,
        width: 1,
        depth: 1,
      },
    ];
    const res = findRoute(
      doc,
      { floorId: "f1", x: 0, z: 0 },
      { floorId: "f1", x: 2, z: 1 },
      { cellSize: 0.5, agentRadius: 0 },
    );
    expect(res).toBeDefined();
    expect(res!.distance).toBeGreaterThan(Math.hypot(2, 1));
  });

  it("routes around circular round-table obstacles", () => {
    const doc = makeDoc();
    doc.features = [];
    doc.entities = [
      {
        id: "round-tbl",
        floorId: "f1",
        kind: "table",
        name: "Round Table",
        position: { x: 5, y: 0, z: 0 },
        rotation: 0,
        width: 3,
        depth: 3,
        height: 0.75,
        appearance: { tableShape: "circle" },
      },
    ];
    const res = findRoute(
      doc,
      { floorId: "f1", x: 0, z: 0 },
      { floorId: "f1", x: 10, z: 0 },
      { cellSize: 0.5, agentRadius: 0.2 },
    );
    expect(res).toBeDefined();
    expect(res!.distance).toBeGreaterThan(10.2);
  });

  it("extracts floor obstacles, corridors, and eligible connectors via extractRoutingLayout", () => {
    const doc = makeDoc();
    doc.floors.push({ id: "f2", name: "Floor 2", elevation: 4 });
    doc.entities.push({
      id: "ghost-prop",
      floorId: "f1",
      kind: "object",
      name: "Ghost",
      position: { x: 2, y: 0, z: 2 },
      rotation: 0,
      width: 2,
      depth: 2,
      height: 1,
      spatial: { pickable: false, occupiesSpace: true },
    });
    doc.features = [
      {
        id: "feat-obs",
        floorId: "f1",
        role: "obstacle",
        name: "Pillar",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 1,
        depth: 1,
      },
      {
        id: "feat-cor",
        floorId: "f1",
        role: "corridor",
        name: "Hallway",
        position: { x: 4, y: 0, z: 0 },
        rotation: 0,
        width: 6,
        depth: 2,
      },
    ];
    const layout = extractRoutingLayout(doc, "f1", {
      excludeNonPickable: true,
      accessibleOnly: true,
      connectors: [
        {
          id: "lift",
          fromFloorId: "f1",
          toFloorId: "f2",
          from: { x: 0, z: 0 },
          to: { x: 0, z: 0 },
          cost: 5,
          accessible: true,
        },
        {
          id: "stairs",
          fromFloorId: "f1",
          toFloorId: "f2",
          from: { x: 2, z: 0 },
          to: { x: 2, z: 0 },
          cost: 3,
          accessible: false,
        },
      ],
    });
    // ghost-prop excluded; feat-obs + initial doc obstacles included
    expect(layout.corridors).toHaveLength(1);
    expect(layout.obstacles.length).toBeGreaterThanOrEqual(1);
    expect(layout.connectors.map((c) => c.id)).toEqual(["lift"]);
    expect(() => extractRoutingLayout(doc, "missing")).toThrow(VenueError);
  });
});
