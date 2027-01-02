import { describe, expect, it } from "vitest";
import {
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from "three";
import { createThreeVenue } from "../../packages/venue-three/src/index";
import type { VenueDocument } from "../../packages/venue-model/src";

function makeFeatureDoc(): VenueDocument {
  return {
    id: "three-features",
    name: "Feature Hall",
    schemaVersion: 2,
    coordinates: {
      unit: "m",
      plane: "XZ",
      up: "Y",
      rotation: "clockwise-degrees",
    },
    floors: [
      { id: "f1", name: "Floor 1", elevation: 0 },
      { id: "f2", name: "Floor 2", elevation: 5 },
    ],
    entities: [
      {
        id: "r1",
        floorId: "f1",
        kind: "rows",
        name: "Rows 1",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 4,
        depth: 2,
        height: 1,
      },
    ],
    seats: [
      {
        id: "s1",
        entityId: "r1",
        floorId: "f1",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        rowLabel: "A",
        seatLabel: "1",
        accessible: false,
        companion: false,
        aisleBefore: false,
      },
    ],
    features: [
      {
        id: "feat-dashed-transparent",
        floorId: "f1",
        role: "zone",
        name: "VIP Zone",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        width: 6,
        depth: 4,
        outline: [
          { x: -3, y: 0, z: -2 },
          { x: 3, y: 0, z: -2 },
          { x: 3, y: 0, z: 2 },
          { x: 0, y: 0, z: 1 },
          { x: -3, y: 0, z: 2 },
        ],
        style: {
          fillAlpha: 0,
          stroke: "#ff0000",
          strokeWidth: 2.5,
          dashed: true,
          dashPx: 8,
          gapPx: 4,
        },
        showLabel: true,
      },
      {
        id: "feat-solid-filled",
        floorId: "f2",
        role: "obstacle",
        name: "Hidden Label Area",
        position: { x: 4, y: 5, z: 0 },
        rotation: 0,
        width: 2,
        depth: 2,
        style: {
          fill: "#00ff00",
          fillAlpha: 0.35,
          stroke: "#00aa00",
          strokeWidth: 1.5,
          dashed: false,
        },
        showLabel: false,
      },
    ],
  };
}

describe("Three.js closed polygon reference areas (REQ-021)", () => {
  it("renders per-floor polygon outlines, transparent/filled styles, dashes, labels, and disposes cleanly", () => {
    const doc = makeFeatureDoc();
    const scene = createThreeVenue(doc, {
      lazyFloors: true,
      initialFloor: "f1",
    });

    const f1 = scene.group.getObjectByName("f1")!;
    const f2 = scene.group.getObjectByName("f2")!;

    // f1 is built lazily; f2 is not built yet.
    expect(
      f1.getObjectByName("venue-feature-fill:feat-dashed-transparent"),
    ).toBeUndefined();
    const stroke1 = f1.getObjectByName(
      "venue-feature-stroke:feat-dashed-transparent",
    ) as Line;
    expect(stroke1).toBeInstanceOf(Line);
    expect(stroke1.material).toBeInstanceOf(LineDashedMaterial);
    expect(stroke1.geometry.getAttribute("lineDistance")).toBeDefined();
    expect(stroke1.userData.strokeWidth).toBe(2.5);
    expect(f2.children).toHaveLength(0);

    // Reference area must not block raycasting to seats underneath.
    const ray = new Raycaster(new Vector3(0, 10, 0), new Vector3(0, -1, 0));
    expect(scene.pick(ray)?.seatId).toBe("s1");

    // showLabel: true projects label on visible floor f1.
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 15, 0.01);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const labelsF1 = scene.labels(camera, 800, 800, 50);
    expect(
      labelsF1.some(
        (l) => l.id === "feat-dashed-transparent" && l.text === "VIP Zone",
      ),
    ).toBe(true);

    // Switching to f2 builds f2's solid filled feature and hides f1's label.
    scene.switchFloor("f2");
    const fill2 = f2.getObjectByName(
      "venue-feature-fill:feat-solid-filled",
    ) as Mesh;
    const stroke2 = f2.getObjectByName(
      "venue-feature-stroke:feat-solid-filled",
    ) as Line;
    expect(fill2).toBeInstanceOf(Mesh);
    expect(fill2.material).toBeInstanceOf(MeshBasicMaterial);
    expect((fill2.material as MeshBasicMaterial).opacity).toBeCloseTo(0.35);
    expect((fill2.material as MeshBasicMaterial).transparent).toBe(true);
    expect(stroke2.material).toBeInstanceOf(LineBasicMaterial);

    // showLabel: false omits f2 feature label, and f1 label is hidden.
    camera.position.set(4, 20, 0.01);
    camera.lookAt(4, 5, 0);
    camera.updateMatrixWorld();
    const labelsF2 = scene.labels(camera, 800, 800, 50);
    expect(labelsF2.some((l) => l.id === "feat-solid-filled")).toBe(false);
    expect(labelsF2.some((l) => l.id === "feat-dashed-transparent")).toBe(
      false,
    );

    // Track disposal of all feature geometries and materials.
    let disposedCount = 0;
    for (const obj of [stroke1, fill2, stroke2]) {
      obj.geometry.addEventListener("dispose", () => disposedCount++);
      (
        obj.material as {
          addEventListener: (e: string, fn: () => void) => void;
        }
      ).addEventListener("dispose", () => disposedCount++);
    }
    scene.dispose();
    scene.dispose();
    expect(disposedCount).toBe(6);
  });
});

it("filters before the shared label limit and collision grid", () => {
  const v = createThreeVenue(makeFeatureDoc(), {
    lazyFloors: true,
    label: () => "A1",
  });
  const c = new PerspectiveCamera(50, 1, 0.1, 100);
  c.position.set(0, 15, 0.01);
  c.lookAt(0, 0, 0);
  try {
    expect(v.labels(c, 800, 800, 1)[0].id).toBe("s1");
    expect(v.labels(c, 800, 800, 1, "feature")[0].id).toBe(
      "feat-dashed-transparent",
    );
    expect(v.labels(c, 800, 800, 0, "feature")).toEqual([]);
    expect(v.labels(c, 800, 800, 10, "seat").map((l) => l.id)).toEqual(["s1"]);
    expect(() => v.switchFloor("bad")).toThrow();
    expect(v.labels(c, 800, 800, 1, "feature")).toHaveLength(1);
    v.switchFloor("f2");
    expect(v.labels(c, 800, 800, 10, "feature")).toEqual([]);
    v.switchFloor();
    expect(v.labels(c, 800, 800, 10, "feature")).toHaveLength(1);
  } finally {
    v.dispose();
  }
});
