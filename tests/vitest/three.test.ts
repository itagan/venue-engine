import { describe, expect, it } from "vitest";
import { Raycaster, Vector3 } from "three";
import { createThreeVenue } from "../../packages/venue-three/src/index";
import { createViewer } from "../../packages/venue-model/src/viewer";
import type { VenueDocument } from "../../packages/venue-model/src";

function makeBaseDoc(): VenueDocument {
  const floors = ["a", "b"].map((id, i) => ({
    id,
    name: id.toUpperCase(),
    elevation: i * 4,
  }));
  const entities = floors.map(({ id, elevation }) => ({
    floorId: id,
    id: "row" + id,
    name: id,
    position: { x: 0, y: elevation, z: 0 },
    rotation: 90,
    kind: "rows" as const,
    width: 10,
    height: 1,
    depth: 2,
  }));
  const seats = entities.map((e) => ({
    id: "seat" + e.floorId,
    entityId: e.id,
    floorId: e.floorId,
    position: e.position,
    rotation: 90,
    rowLabel: "A",
    seatLabel: "1",
    accessible: false,
    companion: false,
    aisleBefore: false,
  }));
  return {
    id: "d-three",
    name: "Three Venue",
    schemaVersion: 2,
    coordinates: {
      unit: "m",
      plane: "XZ",
      up: "Y",
      rotation: "clockwise-degrees",
    },
    floors,
    bands: [],
    entities,
    seats,
  };
}

describe("createThreeVenue", () => {
  it("picks seats across floors, aligns focus with viewer, patches colors and disposes idempotently", () => {
    const doc = makeBaseDoc();
    const scene = createThreeVenue(doc);
    const viewer = createViewer(doc);
    const ray = new Raycaster(new Vector3(0, 10, 0), new Vector3(0, -1, 0));

    expect(scene.pick(ray)?.seatId).toBe("seatb");
    scene.switchFloor("a");
    expect(scene.pick(ray)?.seatId).toBe("seata");

    const focus = scene.focus("seata");
    expect(focus.toArray()).toEqual(Object.values(viewer.focusSeat("seata")));

    scene.patch([["seata", { color: "#ff0000" }]]);
    const instanced = scene.group.children[0].children[0] as {
      instanceColor?: { array: Float32Array };
    };
    expect([...(instanced.instanceColor?.array ?? [])]).toEqual([1, 0, 0]);

    scene.dispose();
    scene.dispose();
    viewer.destroy();
  });

  it("filters hidden layers and skips non-pickable entities", () => {
    const doc = makeBaseDoc();
    doc.layers = [{ id: "hidden-layer", name: "Hidden", visible: false }];
    doc.entities.push(
      {
        id: "hidden-box",
        floorId: "a",
        layerId: "hidden-layer",
        kind: "object",
        name: "Hidden",
        position: { x: 10, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 4,
        height: 2,
      },
      {
        id: "ghost-box",
        floorId: "a",
        kind: "object",
        name: "Ghost",
        position: { x: 20, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 4,
        height: 2,
        spatial: { pickable: false },
      },
    );
    const scene = createThreeVenue(doc);
    scene.switchFloor("a");

    const rayHidden = new Raycaster(
      new Vector3(10, 10, 0),
      new Vector3(0, -1, 0),
    );
    expect(scene.pick(rayHidden)).toBeUndefined();

    const rayGhost = new Raycaster(
      new Vector3(20, 10, 0),
      new Vector3(0, -1, 0),
    );
    expect(scene.pick(rayGhost)).toBeUndefined();

    scene.dispose();
  });

  it("extrudes x-* custom entities with outline and holes fallback", () => {
    const doc = makeBaseDoc();
    doc.entities = [
      {
        id: "booth-1",
        floorId: "a",
        kind: "x-booth",
        name: "Booth",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 6,
        depth: 6,
        height: 2,
        outline: [
          { x: -3, y: 0, z: -3 },
          { x: 3, y: 0, z: -3 },
          { x: 3, y: 0, z: 3 },
          { x: -3, y: 0, z: 3 },
        ],
        holes: [
          [
            { x: -1, y: 0, z: -1 },
            { x: 1, y: 0, z: -1 },
            { x: 1, y: 0, z: 1 },
            { x: -1, y: 0, z: 1 },
          ],
        ],
        extension: {
          type: "booth",
          version: 1,
          fields: { powerKw: 5 },
        },
      },
    ];
    doc.seats = [];
    const scene = createThreeVenue(doc);
    scene.switchFloor("a");

    // Picking solid edge hits booth-1; picking inside hole misses
    const hitEdge = new Raycaster(new Vector3(2, 10, 0), new Vector3(0, -1, 0));
    expect(scene.pick(hitEdge)?.entityId).toBe("booth-1");

    const hitHole = new Raycaster(new Vector3(0, 10, 0), new Vector3(0, -1, 0));
    expect(scene.pick(hitHole)).toBeUndefined();

    scene.dispose();
  });
});
