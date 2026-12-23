import { describe, expect, it } from "vitest";
import {
  isCustomParametricGenerator,
  isValidParametricSpec,
  parseVenueDocument,
  validateVenueDocument,
  createViewer,
} from "../../packages/venue-model/src/viewer";
import { rebuildEntityFromParametric } from "../../packages/venue-model/src/parametric";
import { toVenueDocument } from "../../packages/venue-model/src/document";
import { block, type Plan } from "../../packages/venue-model/src";
import type { VenueDocument } from "../../packages/venue-model/src";
import * as engine from "../../packages/venue-engine/src/scene";
import { VenueError } from "../../packages/venue-geometry/src/errors";

function plan(blocks = [] as ReturnType<typeof block>[]): Plan {
  return {
    id: "p",
    name: "p",
    version: 1,
    metersPerUnit: 0.05,
    bands: [{ id: "b", name: "b", color: "#fff" }],
    areas: [{ id: "f", name: "F", elevation: 0, blocks }],
  };
}

describe("ParametricSpec validation", () => {
  const ok = { generator: "rows", version: 1, params: { gap: 0.9, n: [1] } };
  it("accepts valid specs", () => {
    expect(isValidParametricSpec(ok)).toBe(true);
    expect(engine.isValidParametricSpec).toBe(isValidParametricSpec);
  });
  it("rejects invalid generator/version/params", () => {
    for (const bad of [
      null,
      [],
      "x",
      { ...ok, generator: "triangle" },
      { ...ok, version: 0 },
      { ...ok, version: 1.5 },
      { ...ok, version: Number.MAX_SAFE_INTEGER + 2 },
      { ...ok, params: null },
      { ...ok, params: { a: NaN } },
      { ...ok, params: { a: { b: { c: { d: { e: 1 } } } } } },
      { ...ok, params: JSON.parse('{"__proto__":{"x":1}}') },
      { ...ok, params: { n: JSON.parse('{"constructor":1}') } },
    ])
      expect(isValidParametricSpec(bad)).toBe(false);
  });
});

describe("VenueEntity.parametric in documents", () => {
  const doc = (): VenueDocument =>
    toVenueDocument(
      plan([block("rows", "R", 0, 0, "b", { rows: 2, cols: 3 })]),
    );
  it("validates and parses documents with parametric", () => {
    const d = doc();
    expect(validateVenueDocument(d)).toBeUndefined();
    expect(parseVenueDocument(JSON.parse(JSON.stringify(d))).ok).toBe(true);
  });
  it("reports invalid parametric as an issue and createViewer throws", () => {
    const d = doc();
    (d.entities[0] as { parametric: unknown }).parametric = {
      generator: "nope",
      version: 1,
      params: {},
    };
    expect(parseVenueDocument(d).ok).toBe(false);
    expect(() => createViewer(d)).toThrow(VenueError);
  });
});

describe("toVenueDocument parametric projection", () => {
  it("writes meter-based params without altering seats", () => {
    const b = block("rows", "R", 10, 20, "b", {
      rows: 3,
      cols: 4,
      gap: 20,
      step: 30,
      curve: 4,
      rise: 2,
      w: 100,
      h: 40,
      letters: true,
      start: 5,
    });
    const d = toVenueDocument(plan([b]));
    const p = d.entities[0].parametric!;
    expect(p.generator).toBe("rows");
    expect(p.version).toBe(1);
    expect(p.params).toMatchObject({
      gap: 1,
      step: 1.5,
      curve: 0.2,
      rise: 0.1,
      rows: 3,
      cols: 4,
      letters: true,
      start: 5,
    });
    expect(p.params.w).toBeCloseTo(5);
    expect(validateVenueDocument(d)).toBeUndefined();
    expect(d.seats).toHaveLength(12);
    expect(JSON.parse(JSON.stringify(d)).entities[0].parametric).toEqual(p);
  });
  it("maps generators and skips non-seat kinds", () => {
    const d = toVenueDocument(
      plan([
        block("table", "T", 0, 0, "b", { cols: 6, tableShape: "round" }),
        block("rows", "F", 0, 0, "b", { layout: "fan", fanAngle: 60 }),
        block("rows", "E", 0, 0, "b", {
          layout: "ellipse",
          ellipse: { a: 100, b: 60, start: 0, end: 3 },
        }),
        block("rows", "S", 0, 0, "b", { stadiumId: "st" }),
        block("stage", "St", 0, 0, "b"),
      ]),
    );
    expect(d.entities.map((e) => e.parametric?.generator)).toEqual([
      "table",
      "fan",
      "ellipse",
      "stadium",
      undefined,
    ]);
    expect(d.entities[1].parametric!.params.fanAngle).toBe(60);
    expect(d.entities[2].parametric!.params.ellipse).toEqual({
      a: 5,
      b: 3,
      start: 0,
      end: 3,
    });
    expect(d.entities[3].parametric!.params.stadiumId).toBe("st");
    expect(validateVenueDocument(d)).toBeUndefined();
  });
  it("adds only block-level bytes on large venues", () => {
    const d = toVenueDocument(
      plan([block("rows", "Big", 0, 0, "b", { rows: 100, cols: 100 })]),
    );
    expect(d.seats).toHaveLength(10000);
    const json = JSON.stringify(d);
    const extra = JSON.stringify(d.entities[0].parametric).length;
    expect(extra / json.length).toBeLessThan(0.001);
  });
});

describe("custom x-* parametric generators", () => {
  it("validates x-* generator naming symmetrically with EntityKind", () => {
    for (const ok of ["x-u", "x-u-shape", "x-vip-2", "x-0"]) {
      expect(isCustomParametricGenerator(ok)).toBe(true);
      expect(
        isValidParametricSpec({ generator: ok, version: 1, params: {} }),
      ).toBe(true);
    }
    for (const bad of [
      "x-",
      "x- ",
      "x-Upper",
      "x-a b",
      "x-_bad",
      "u-shape",
      "",
    ]) {
      expect(isCustomParametricGenerator(bad)).toBe(false);
      expect(
        isValidParametricSpec({ generator: bad, version: 1, params: {} }),
      ).toBe(false);
    }
    expect(engine.isCustomParametricGenerator).toBe(
      isCustomParametricGenerator,
    );
    expect(engine.rebuildEntityFromParametric).toBe(
      rebuildEntityFromParametric,
    );
  });

  it("still blocks prototype pollution on x-* params", () => {
    expect(
      isValidParametricSpec({
        generator: "x-custom",
        version: 1,
        params: JSON.parse('{"__proto__":{"polluted":true}}'),
      }),
    ).toBe(false);
  });
});

describe("rebuildEntityFromParametric (Phase B)", () => {
  const baseEntity = (
    generator: "rows" | "table" | "fan" | "ellipse" | "stadium" | `x-${string}`,
    params: Record<string, unknown>,
  ) => ({
    id: "ent-1",
    floorId: "f1",
    kind: "rows" as const,
    name: "Main",
    position: { x: 10, y: 0, z: 20 },
    rotation: 0,
    width: 4,
    depth: 3,
    height: 1,
    styleId: "std",
    parametric: {
      generator,
      version: 1,
      params: params as Record<string, never>,
    },
  });

  it("rebuilds all 5 built-in generators in world meters", () => {
    const rows = rebuildEntityFromParametric(
      baseEntity("rows", {
        rows: 2,
        cols: 3,
        gap: 0.8,
        step: 1.1,
        letters: true,
      }),
    );
    expect(rows.seats).toHaveLength(6);
    expect(rows.added).toHaveLength(6);
    expect(rows.retained).toHaveLength(0);
    expect(rows.removed).toHaveLength(0);
    expect(rows.seats[0].rowLabel).toBe("A");
    expect(rows.seats[3].position.z).toBeCloseTo(21.1, 5);

    const table = rebuildEntityFromParametric(
      baseEntity("table", { cols: 6, w: 1.8, h: 1.8 }),
    );
    expect(table.seats).toHaveLength(6);

    const fan = rebuildEntityFromParametric(
      baseEntity("fan", {
        rows: 2,
        cols: 4,
        gap: 0.7,
        step: 1.0,
        fanAngle: 60,
      }),
    );
    expect(fan.seats).toHaveLength(8);

    const ellipse = rebuildEntityFromParametric(
      baseEntity("ellipse", {
        rows: 2,
        cols: 5,
        step: 1.0,
        ellipse: { a: 4, b: 2.5, start: -1, end: 1 },
      }),
    );
    expect(ellipse.seats).toHaveLength(10);

    const stadium = rebuildEntityFromParametric(
      baseEntity("stadium", {
        rows: 2,
        cols: 4,
        gap: 0.8,
        step: 1.2,
        rise: 0.4,
        rowWidths: [3, 4],
      }),
    );
    expect(stadium.seats).toHaveLength(8);
    expect(stadium.seats[4].position.y).toBeCloseTo(0.4, 5);
  });

  it("preserves seat IDs and per-seat overrides across parametric changes", () => {
    const initial = rebuildEntityFromParametric(
      baseEntity("rows", { rows: 2, cols: 3, gap: 0.8, step: 1.0 }),
    );
    const customized = initial.seats.map((s) =>
      s.rowIndex === 0 && s.columnIndex === 1
        ? {
            ...s,
            id: "stable-vip-seat",
            styleId: "vip",
            accessible: true,
            companion: true,
            customRowLabel: true,
            rowLabel: "VIP-A",
            hasNote: true,
          }
        : s,
    );
    // Widen gap and drop 3rd column, add 3rd row.
    const next = rebuildEntityFromParametric(
      baseEntity("rows", { rows: 3, cols: 2, gap: 1.2, step: 1.5 }),
      customized,
    );
    const vip = next.seats.find((s) => s.id === "stable-vip-seat")!;
    expect(vip).toBeDefined();
    expect(vip.styleId).toBe("vip");
    expect(vip.accessible).toBe(true);
    expect(vip.companion).toBe(true);
    expect(vip.customRowLabel).toBe(true);
    expect(vip.rowLabel).toBe("VIP-A");
    expect(vip.hasNote).toBe(true);
    // Geometry updated to new gap (1.2 => half = 0.6)
    expect(vip.position.x).toBeCloseTo(10.6, 5);
    expect(next.retained).toHaveLength(4);
    expect(next.added).toHaveLength(2);
    expect(next.removed).toHaveLength(2);
  });

  it("matches by anchorId even when grid indices change", () => {
    const existing = [
      {
        id: "seat-alpha",
        entityId: "ent-1",
        floorId: "f1",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        rowLabel: "R1",
        seatLabel: "1",
        accessible: false,
        companion: false,
        aisleBefore: false,
        anchorId: "custom-anchor-1",
        styleId: "vip",
      },
    ];
    const result = rebuildEntityFromParametric(
      baseEntity("x-custom", { count: 2 }),
      existing,
      {
        generators: {
          "x-custom": () => [
            {
              position: { x: 1, y: 0, z: 2 },
              rotation: 45,
              rowLabel: "A",
              seatLabel: "1",
              accessible: false,
              companion: false,
              aisleBefore: false,
              anchorId: "custom-anchor-1",
            },
            {
              position: { x: 2, y: 0, z: 2 },
              rotation: 45,
              rowLabel: "A",
              seatLabel: "2",
              accessible: false,
              companion: false,
              aisleBefore: false,
              anchorId: "custom-anchor-2",
            },
          ],
        },
      },
    );
    expect(result.retained).toEqual(["seat-alpha"]);
    expect(result.added).toHaveLength(1);
    expect(result.removed).toEqual([]);
    expect(result.seats[0].id).toBe("seat-alpha");
    expect(result.seats[0].styleId).toBe("vip");
    expect(result.seats[0].position).toEqual({ x: 1, y: 0, z: 2 });
  });

  it("throws VenueError when custom x-* generator is not registered", () => {
    expect(() =>
      rebuildEntityFromParametric(baseEntity("x-missing", {})),
    ).toThrow(VenueError);
  });
});
