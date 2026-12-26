import { describe, expect, it } from "vitest";
import { polygonDraft } from "../../packages/venue-engine/src/drawing";
import { createAssemblyIndex } from "../../packages/venue-engine/src/assembly";
import { toVenueDocument } from "../../packages/venue-model/src/document";
import { VenueError } from "../../packages/venue-geometry/src/errors";
import type { Plan, VenueDocument } from "../../packages/venue-model/src";

describe("Task 1.1 contract consistency", () => {
  it("polygonDraft defaults to object kind and supports custom x-* kinds", () => {
    const baseTool = {
      type: "booth",
      version: 1,
      describe: () => ({ color: "#08776d", height: 2.4, name: "展位" }),
    };

    const d1 = polygonDraft(baseTool, () => {});
    d1.add(0, 0);
    d1.add(4, 0);
    d1.add(4, 3);
    d1.add(0, 3);
    const e1 = d1.finish("b-1", "f-1", 0);
    expect(e1.kind).toBe("object");

    const d2 = polygonDraft({ ...baseTool, kind: "x-booth" }, () => {});
    d2.add(0, 0);
    d2.add(2, 0);
    d2.add(2, 2);
    const e2 = d2.finish("b-2", "f-1", 0);
    expect(e2.kind).toBe("x-booth");

    const bad = polygonDraft(
      {
        ...baseTool,
        kind: "rows" as "object",
      },
      () => {},
    );
    bad.add(0, 0);
    bad.add(2, 0);
    bad.add(2, 2);
    expect(() => bad.finish("b-3", "f-1", 0)).toThrow(VenueError);
  });

  it("toVenueDocument throws VenueError(INVALID_DOCUMENT) for invalid Plan structures", () => {
    expect(() =>
      toVenueDocument({ id: "", areas: [], bands: [] } as unknown as Plan),
    ).toThrow(VenueError);

    expect(() =>
      toVenueDocument({
        id: "p1",
        name: "Bad",
        bands: [{ id: "b1", name: "A", color: "#000000" }],
        areas: [{ id: "", name: "F1", elevation: 0, blocks: [] }],
      } as unknown as Plan),
    ).toThrow(VenueError);

    expect(() =>
      toVenueDocument({
        id: "p1",
        name: "Bad",
        bands: [{ id: "b1", name: "A", color: "#000000" }],
        areas: [
          {
            id: "a1",
            name: "F1",
            elevation: 0,
            blocks: [{ id: "x1", kind: "unknown" }],
          },
        ],
      } as unknown as Plan),
    ).toThrow(VenueError);
  });

  it("assembly detects collisions against wrapped obstacle features", () => {
    const doc: VenueDocument = {
      schemaVersion: 2,
      id: "asm-1",
      name: "Assembly",
      floors: [{ id: "f1", name: "F1", elevation: 0 }],
      coordinates: {
        unit: "m",
        up: "Y",
        plane: "XZ",
        rotation: "clockwise-degrees",
      },
      seats: [],
      entities: [
        {
          id: "e1",
          floorId: "f1",
          kind: "object",
          name: "Box",
          position: { x: 0, y: 0, z: 0 },
          rotation: 0,
          width: 2,
          depth: 2,
          height: 1,
        },
      ],
      features: [
        {
          id: "obs-1",
          floorId: "f1",
          role: "obstacle",
          name: "Pillar",
          position: { x: 3, y: 0, z: 0 },
          rotation: 0,
          width: 1,
          depth: 1,
        },
      ],
    };
    const index = createAssemblyIndex({
      document: doc,
      geometryRevision: 1,
    });
    const result = index.plan("e1", {
      translation: { x: 2.5, y: 0, z: 0 },
      rejectCollisions: false,
    });
    expect(result.collisions.some((c) => c.feature)).toBe(true);
  });
});
