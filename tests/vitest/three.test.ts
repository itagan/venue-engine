import { describe, expect, it } from "vitest";
import {
  InstancedMesh,
  BoxGeometry,
  MeshBasicMaterial,
  CylinderGeometry,
  Raycaster,
  Vector3,
} from "three";
import {
  createThreeVenue,
  resolveEntityAssetKey,
  type ThreeAsset,
} from "../../packages/venue-three/src/index";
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

  it("matches x-* custom assets by priority: assetKey -> kind -> extension.type -> appearance.objectType", () => {
    const geomCustom = new CylinderGeometry(0.5, 0.5, 1, 8);
    const geomKind = new BoxGeometry(1, 1, 1);
    const geomExt = new BoxGeometry(1, 1, 1);
    const geomType = new BoxGeometry(1, 1, 1);

    const baseEntity = {
      id: "ent-x",
      floorId: "a",
      kind: "x-console" as const,
      name: "Console",
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      width: 2,
      depth: 2,
      height: 1.5,
      extension: { type: "console-ext", version: 1, fields: {} },
      appearance: { color: "#334155", objectType: "panel" },
    };

    const fullAssets = new Map([
      ["override", { geometry: geomCustom }],
      ["x-console", { geometry: geomKind }],
      ["console-ext", { geometry: geomExt }],
      ["panel", { geometry: geomType }],
    ]);

    expect(
      resolveEntityAssetKey(baseEntity, fullAssets, () => "override"),
    ).toBe("override");
    expect(resolveEntityAssetKey(baseEntity, fullAssets)).toBe("x-console");

    const noKind = new Map(fullAssets);
    noKind.delete("x-console");
    expect(resolveEntityAssetKey(baseEntity, noKind)).toBe("console-ext");

    const onlyType = new Map([["panel", { geometry: geomType }]]);
    expect(resolveEntityAssetKey(baseEntity, onlyType)).toBe("panel");
    expect(resolveEntityAssetKey(baseEntity, new Map())).toBeUndefined();

    const doc = makeBaseDoc();
    doc.entities = [baseEntity];
    doc.seats = [];
    const scene = createThreeVenue(doc, {
      assets: new Map([["x-console", { geometry: geomCustom }]]),
    });
    scene.switchFloor("a");

    const mesh = scene.group.children[0].children[0];
    if (!(mesh instanceof InstancedMesh))
      throw new Error("Expected an instanced asset");
    expect(mesh.geometry).toBe(geomCustom);
    expect(mesh.boundingBox?.isEmpty()).toBe(false);

    const ray = new Raycaster(new Vector3(0, 10, 0), new Vector3(0, -1, 0));
    expect(scene.pick(ray)?.entityId).toBe("ent-x");

    scene.patch([["ent-x", { color: "#00ff00" }]]);
    expect([...(mesh.instanceColor?.array ?? [])]).toEqual([0, 1, 0]);

    scene.dispose();
    geomCustom.dispose();
    geomKind.dispose();
    geomExt.dispose();
    geomType.dispose();
  });

  it("keeps borrowed facility assets stable on lazy floors and releases only owned resources", () => {
    const document = makeBaseDoc();
    const original = new BoxGeometry(1, 1, 1);
    const material = new MeshBasicMaterial();
    const replacement = new CylinderGeometry(0.5, 0.5, 1);
    let disposed = 0;
    original.addEventListener("dispose", () => disposed++);
    material.addEventListener("dispose", () => disposed++);

    document.seats = [];
    document.entities[1] = {
      ...document.entities[1],
      kind: "x-fixture",
      extension: { type: "fixture", version: 1, fields: {} },
      appearance: {
        color: "#335577",
        parts: [
          { x: -1, z: 0, width: 1, depth: 1 },
          { x: 1, z: 0, width: 1, depth: 1 },
        ],
      },
    };
    const descriptor: ThreeAsset = { geometry: original, material };
    const assets = new Map([["", descriptor]]);
    const viewer = createThreeVenue(document, {
      lazyFloors: true,
      initialFloor: "a",
      assets,
      assetKey: () => "",
    });
    try {
      expect(viewer.group.children[1].children).toHaveLength(0);
      descriptor.geometry = replacement;
      assets.clear();
      viewer.switchFloor("b");

      const [mesh] = viewer.group.children[1].children;
      if (!(mesh instanceof InstancedMesh))
        throw Error("Expected a borrowed asset");
      expect(mesh.geometry).toBe(original);
      expect(mesh.material).toBe(material);
      expect(mesh.count).toBe(1);
      viewer.dispose();
      expect(disposed).toBe(0);
    } finally {
      viewer.dispose();
      original.dispose();
      material.dispose();
      replacement.dispose();
    }
    expect(disposed).toBe(2);
  });

  it("handles large multi-floor lazyFloors venues with deferred cross-floor batch patching", () => {
    const floorIds = ["f1", "f2", "f3"];
    const seatsPerFloor = 2000;
    const doc: VenueDocument = {
      id: "d-lazy-scale",
      name: "Lazy Scale Venue",
      schemaVersion: 2,
      coordinates: {
        unit: "m",
        plane: "XZ",
        up: "Y",
        rotation: "clockwise-degrees",
      },
      floors: floorIds.map((id, i) => ({
        id,
        name: id.toUpperCase(),
        elevation: i * 5,
      })),
      entities: floorIds.map((id, i) => ({
        id: `row-${id}`,
        floorId: id,
        kind: "rows" as const,
        name: id,
        position: { x: 0, y: i * 5, z: 0 },
        rotation: 0,
        width: 100,
        height: 1,
        depth: 50,
      })),
      seats: floorIds.flatMap((id, fi) =>
        Array.from({ length: seatsPerFloor }, (_, i) => ({
          id: `${id}-s${i}`,
          entityId: `row-${id}`,
          floorId: id,
          position: { x: i % 50, y: fi * 5, z: Math.floor(i / 50) },
          rotation: 0,
          rowLabel: String(Math.floor(i / 50)),
          seatLabel: String(i % 50),
          accessible: false,
          companion: false,
          aisleBefore: false,
        })),
      ),
    };

    const scene = createThreeVenue(doc, {
      lazyFloors: true,
      initialFloor: "f1",
    });
    expect(scene.group.children[0].children.length).toBeGreaterThan(0);
    expect(scene.group.children[1].children.length).toBe(0);
    expect(scene.group.children[2].children.length).toBe(0);

    // Patch built and unbuilt floor seats in a single call.
    scene.patch([
      ["f1-s0", { color: "#ff0000" }],
      ["f1-s1", { color: "#0000ff" }],
      ["f2-s0", { color: "#00ff00" }],
    ]);
    expect(scene.group.children[1].children.length).toBe(0);

    scene.switchFloor("f2");
    expect(scene.group.children[1].children.length).toBeGreaterThan(0);
    const f2Mesh = scene.group.children[1].children[0] as {
      instanceColor?: { array: Float32Array };
    };
    expect([...(f2Mesh.instanceColor?.array.slice(0, 3) ?? [])]).toEqual([
      0, 1, 0,
    ]);

    scene.dispose();
  });
});

it("isolates two hosts using the same device kind and borrowed resources", async () => {
  const { createEntityRegistry } =
    await import("../../packages/venue-renderer/src/entity-registry");
  const doc = makeBaseDoc();
  doc.seats = [];
  doc.entities = [
    {
      ...doc.entities[0],
      kind: "x-console",
      extension: { type: "console", version: 1, fields: {} },
    },
  ];
  const makeHost = (name: string) => {
    const registry = createEntityRegistry({
      "x-console": { metadata: { name } },
    });
    const geometry = new BoxGeometry();
    let disposed = 0;
    geometry.addEventListener("dispose", () => disposed++);
    const scene = createThreeVenue(doc, {
      assets: new Map([["x-console", { geometry }]]),
    });
    return { registry, scene, geometry, disposals: () => disposed };
  };
  const a = makeHost("ticketing"),
    b = makeHost("conference");
  a.registry.unregister("x-console");
  a.scene.dispose();
  a.scene.dispose();
  expect(a.disposals()).toBe(0);
  expect(b.registry.get("x-console")?.metadata?.name).toBe("conference");
  expect(b.scene.focus(doc.entities[0].id)).toBeDefined();
  b.scene.dispose();
  for (const host of [a, b]) {
    host.geometry.dispose();
    expect(host.disposals()).toBe(1);
  }
});

it("resolves lazy floor colors once and rolls back a throwing style batch", () => {
  const doc = makeBaseDoc();
  let calls = 0;
  const scene = createThreeVenue(doc, {
    lazyFloors: true,
    style: (id, state) => {
      calls++;
      if (state.flags === 7) throw Error("invalid style");
      return state;
    },
  });
  const mesh = scene.group.children[0].children[0] as InstancedMesh;
  const before = mesh.instanceColor!.array.slice();
  expect(() =>
    scene.patch([
      ["seata", { color: "#ff0000" }],
      ["seatb", { flags: 7 }],
    ]),
  ).toThrow("invalid style");
  expect(mesh.instanceColor!.array).toEqual(before);
  const color = { color: "#ff0000" };
  scene.patch([["seatb", color]]);
  color.color = "#00ff00";
  scene.switchFloor("b");
  const lazy = scene.group.children[1].children[0] as InstancedMesh;
  expect(Array.from(lazy.instanceColor!.array).slice(0, 3)).toEqual([1, 0, 0]);
  expect(calls).toBe(3);
  scene.dispose();
});

it("coalesces duplicate IDs and skips redundant color buffer uploads after styling", () => {
  const scene = createThreeVenue(makeBaseDoc(), {
    style: (_, s) => (s.flags === 3 ? { color: "#00ff00" } : s),
  });
  const mesh = scene.group.children[0].children[0] as InstancedMesh;
  const colors = mesh.instanceColor!;
  const before = colors.version;
  scene.patch([
    ["seata", { color: "#0000ff" }],
    ["seata", { color: "#ff0000" }],
  ]);
  expect(colors.version).toBe(before + 1);
  expect(Array.from(colors.array).slice(0, 3)).toEqual([1, 0, 0]);
  scene.patch([["seata", { color: "#ff0000", flags: 1 }]]);
  expect(colors.version).toBe(before + 1);
  scene.patch([["seata", { color: "#ff0000", flags: 3 }]]);
  expect(colors.version).toBe(before + 2);
  expect(Array.from(colors.array).slice(0, 3)).toEqual([0, 1, 0]);
  scene.patch([["seata", null]]);
  scene.patch([["seata", null]]);
  expect(colors.version).toBe(before + 3);
  scene.dispose();
});
