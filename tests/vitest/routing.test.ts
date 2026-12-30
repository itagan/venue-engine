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
    entities: [],
    seats: [
      {
        id: "seat-f1",
        entityId: "stand-f1",
        floorId: "f1",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        accessible: false,
        companion: false,
        aisleBefore: false,
        rowLabel: "A",
        seatLabel: "1",
      },
      {
        id: "seat-f2",
        entityId: "stand-f2",
        floorId: "f2",
        position: { x: 10, y: 5, z: 0 },
        rotation: 0,
        accessible: false,
        companion: false,
        aisleBefore: false,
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
        appearance: { tableShape: "circle", color: "#008877" },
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

describe("findRoute layouts cache", () => {
  const connectors = [
    {
      id: "stairs",
      fromFloorId: "f1",
      toFloorId: "f2",
      from: { x: -8, z: 8 },
      to: { x: -8, z: 8 },
      cost: 2,
    },
  ];
  function cachedDoc(): VenueDocument {
    const doc = makeDoc();
    doc.entities.push(
      {
        id: "stand-f1",
        floorId: "f1",
        kind: "rows",
        name: "Stand",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 4,
        height: 1,
        spatial: { occupiesSpace: true },
      },
      {
        id: "stand-f2",
        floorId: "f2",
        kind: "rows",
        name: "Stand2",
        position: { x: 10, y: 5, z: 0 },
        rotation: 0,
        width: 4,
        depth: 4,
        height: 1,
        spatial: { occupiesSpace: true },
      },
    );
    return doc;
  }
  const all = (doc: VenueDocument) =>
    new Map(
      doc.floors.map((f) => [f.id, extractRoutingLayout(doc, f.id)] as const),
    );

  it("matches the uncached result for same-floor seat endpoints (Map and Record)", () => {
    const doc = cachedDoc();
    const from = { seatId: "seat-f1" };
    const to = { floorId: "f1", x: 12, z: 0 };
    const base = findRoute(doc, from, to);
    // The seat sits inside its own occupying entity, which must not lock it in.
    expect(base).toBeDefined();
    const layouts = all(doc);
    const obstacleCount = layouts.get("f1")!.obstacles.length;
    expect(findRoute(doc, from, to, { layouts })).toEqual(base);
    expect(
      findRoute(doc, from, to, { layouts: Object.fromEntries(layouts) }),
    ).toEqual(base);
    // The shared cache is never mutated by endpoint exclusion.
    expect(layouts.get("f1")!.obstacles).toHaveLength(obstacleCount);
    expect(findRoute(doc, from, to, { layouts })).toEqual(base);
  });

  it("excludes entity endpoints and both endpoint entities", () => {
    const doc = cachedDoc();
    const to = { floorId: "f1", x: 12, z: 0 };
    const layouts = all(doc);
    const byEntity = findRoute(doc, { entityId: "stand-f1" }, to);
    expect(byEntity).toBeDefined();
    expect(findRoute(doc, { entityId: "stand-f1" }, to, { layouts })).toEqual(
      byEntity,
    );
    // Without exclusion the start would be boxed in; prove the cache isn't simply ignoring it.
    const boxed = findRoute(doc, { floorId: "f1", x: 0, z: 0 }, to, {
      layouts,
    });
    expect(boxed).toBeUndefined();
  });

  it("works when the cache was extracted with the endpoint already excluded", () => {
    const doc = cachedDoc();
    const to = { floorId: "f1", x: 12, z: 0 };
    const layouts = new Map([
      [
        "f1",
        extractRoutingLayout(doc, "f1", {
          excludeEntityIds: new Set(["stand-f1"]),
        }),
      ],
    ]);
    expect(findRoute(doc, { seatId: "seat-f1" }, to, { layouts })).toEqual(
      findRoute(doc, { seatId: "seat-f1" }, to),
    );
  });

  it("supports cross-floor routes with partial and mixed caches", () => {
    const doc = cachedDoc();
    const args = [doc, { seatId: "seat-f1" }, { seatId: "seat-f2" }] as const;
    const base = findRoute(...args, { connectors });
    expect(base?.connectorsUsed).toEqual(["stairs"]);
    const layouts = all(doc);
    expect(findRoute(...args, { connectors, layouts })).toEqual(base);
    // Only f2 cached: f1 is extracted from the document.
    const partial = new Map([["f2", layouts.get("f2")!]]);
    expect(findRoute(...args, { connectors, layouts: partial })).toEqual(base);
    expect(
      findRoute(...args, { connectors, layouts: { f1: layouts.get("f1")! } }),
    ).toEqual(base);
  });

  it("ignores cached connectors and honors options.connectors", () => {
    const doc = cachedDoc();
    const layouts = new Map(
      doc.floors.map((f) => [
        f.id,
        extractRoutingLayout(doc, f.id, { connectors }),
      ]),
    );
    expect(
      findRoute(doc, { seatId: "seat-f1" }, { seatId: "seat-f2" }, { layouts }),
    ).toBeUndefined();
  });

  it("rejects malformed cache entries and falls back for missing floors", () => {
    const doc = cachedDoc();
    const to = { floorId: "f1", x: 12, z: 0 };
    expect(() =>
      findRoute(doc, { seatId: "seat-f1" }, to, {
        layouts: { f1: {} as never },
      }),
    ).toThrow(VenueError);
    expect(findRoute(doc, { seatId: "seat-f1" }, to, { layouts: {} })).toEqual(
      findRoute(doc, { seatId: "seat-f1" }, to),
    );
  });

  it("keeps routing on floors missing from doc.floors as an empty layout", () => {
    const doc = cachedDoc();
    doc.seats.push({ ...doc.seats[0], id: "ghost-a", floorId: "ghost" });
    doc.seats.push({ ...doc.seats[0], id: "ghost-b", floorId: "ghost" });
    expect(
      findRoute(doc, { seatId: "ghost-a" }, { seatId: "ghost-b" })?.distance,
    ).toBeCloseTo(0);
  });

  it("preserves feature obstacles matching an excluded entity footprint and supports hand-constructed layout fallback", () => {
    const doc = cachedDoc();
    // Place a feature obstacle with the exact same footprint as stand-f1.
    doc.features = [
      {
        id: "feature-over-stand",
        floorId: "f1",
        role: "obstacle",
        name: "Feature Wall",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 4,
      },
    ];
    const from = { seatId: "seat-f1" };
    const to = { floorId: "f1", x: 12, z: 0 };
    // Uncached and extractRoutingLayout-cached both exclude only stand-f1 (by ID),
    // keeping feature-over-stand intact so the seat stays enclosed.
    expect(findRoute(doc, from, to)).toBeUndefined();
    const extracted = extractRoutingLayout(doc, "f1");
    expect(
      findRoute(doc, from, to, { layouts: { f1: extracted } }),
    ).toBeUndefined();

    // Hand-constructed / cloned layouts without WeakMap provenance still exclude
    // endpoint entities via geometric fallback.
    const cleanDoc = cachedDoc();
    const cleanLayout = extractRoutingLayout(cleanDoc, "f1");
    const cloned = {
      obstacles: [...cleanLayout.obstacles],
      corridors: [...cleanLayout.corridors],
      connectors: [...cleanLayout.connectors],
    };
    expect(findRoute(cleanDoc, from, to, { layouts: { f1: cloned } })).toEqual(
      findRoute(cleanDoc, from, to),
    );
  });
});

it("ignores invalid connector coordinates and preserves tie order and segment direction", () => {
  const doc = makeDoc();
  doc.features = [];
  doc.entities = [];
  doc.seats = [];
  const a = { floorId: "f1", x: 0, z: 0 },
    b = { floorId: "f2", x: 10, z: 0 };
  const base = {
    id: "first",
    fromFloorId: "f1",
    toFloorId: "f2",
    from: { x: 3, z: 0 },
    to: { x: 6, z: 0 },
    cost: 2,
  };
  const connectors = [
    { ...base, id: "invalid", from: { x: NaN, z: 0 } },
    base,
    { ...base, id: "second" },
  ];
  const result = findRoute(doc, a, b, { connectors });
  expect(result?.connectorsUsed).toEqual(["first"]);
  expect(result?.distance).toBe(9);
  expect(result?.segments[1].points).toEqual([
    { x: 6, z: 0 },
    { x: 10, z: 0 },
  ]);
  const back = findRoute(doc, b, a, { connectors });
  expect(back?.distance).toBe(9);
  expect(back?.segments[1].points).toEqual([
    { x: 3, z: 0 },
    { x: 0, z: 0 },
  ]);
});
