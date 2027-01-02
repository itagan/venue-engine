import { describe, expect, it } from "vitest";
import {
  isCustomParametricGenerator,
  isValidParametricSpec,
  parseVenueDocument,
  validateVenueDocument,
  createViewer,
} from "../../packages/venue-model/src/viewer";
import {
  MAX_PARAMETRIC_SEATS,
  rebuildEntityFromParametric,
} from "../../packages/venue-model/src/parametric";
import {
  syncVenueDocumentFromPlan,
  toVenueDocument,
} from "../../packages/venue-model/src/document";
import {
  block,
  seats as legacySeats,
  type Plan,
} from "../../packages/venue-model/src";
import type { VenueDocument } from "../../packages/venue-model/src";
import * as engine from "../../packages/venue-engine/src/scene";
import {
  isVenueError,
  VenueError,
} from "../../packages/venue-geometry/src/errors";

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
    expect(p.version).toBe(2);
    expect(p.sourceOnly).toBe(true);
    expect(p.params).toMatchObject({
      gap: 1,
      step: 1.5,
      curve: 0.2,
      rise: 2,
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

  it("isolates plugin draft positions, nested entity data and ID callbacks", () => {
    const entity = baseEntity("x-rows", { nested: { count: 2 } });
    const point = { x: 1, y: 0, z: 1 };
    const draft = {
      position: point,
      rotation: 0,
      rowLabel: "A",
      seatLabel: "1",
      accessible: false,
      companion: false,
      aisleBefore: false,
    };
    const result = rebuildEntityFromParametric(entity, [], {
      generators: {
        "x-rows": (input, spec) => {
          expect(Object.isFrozen(input.position)).toBe(true);
          expect(Object.isFrozen(spec.params.nested)).toBe(true);
          return [draft, draft];
        },
      },
      createSeatId: (_, d, i) => {
        expect(Object.isFrozen(d.position)).toBe(true);
        point.x = 20;
        return "seat-" + i;
      },
    });
    expect(Object.isFrozen(entity.position)).toBe(false);
    expect(result.seats[0].position.x).toBe(1);
    result.seats[0].position.x = 7;
    expect(result.seats[1].position.x).toBe(1);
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

  it("throws VenueError with context when custom x-* generator is not registered", () => {
    try {
      rebuildEntityFromParametric(baseEntity("x-missing", {}));
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("ent-1");
        expect(err.context?.generator).toBe("x-missing");
      }
    }
  });

  it("I1: two-phase anchorId matching prevents grid fallback from stealing anchored seat IDs", () => {
    const existing = [
      {
        id: "seat-S",
        entityId: "ent-1",
        floorId: "f1",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        rowIndex: 0,
        columnIndex: 0,
        anchorId: "keep",
        rowLabel: "VIP1",
        autoRow: "1",
        customRowLabel: true,
        seatLabel: "1",
        accessible: true,
        companion: false,
        aisleBefore: false,
        styleId: "vip",
        hasNote: true,
      },
    ];

    const result = rebuildEntityFromParametric(
      baseEntity("x-reorder", {}),
      existing,
      {
        generators: {
          "x-reorder": () => [
            // First draft occupies old (0,0) with a different anchorId
            {
              position: { x: 1, y: 0, z: 0 },
              rotation: 0,
              rowIndex: 0,
              columnIndex: 0,
              anchorId: "other",
              rowLabel: "1",
              seatLabel: "1",
              accessible: false,
              companion: false,
              aisleBefore: false,
              styleId: "std",
            },
            // Second draft has anchorId "keep" moved to (0,1)
            {
              position: { x: 2, y: 0, z: 0 },
              rotation: 0,
              rowIndex: 0,
              columnIndex: 1,
              anchorId: "keep",
              rowLabel: "1",
              seatLabel: "2",
              accessible: false,
              companion: false,
              aisleBefore: false,
              styleId: "std",
            },
          ],
        },
      },
    );

    const otherSeat = result.seats.find((s) => s.anchorId === "other")!;
    const keepSeat = result.seats.find((s) => s.anchorId === "keep")!;

    expect(keepSeat.id).toBe("seat-S");
    expect(keepSeat.accessible).toBe(true);
    expect(keepSeat.styleId).toBe("vip");
    expect(keepSeat.customRowLabel).toBe(true);
    expect(keepSeat.rowLabel).toBe("VIP1");
    expect(keepSeat.hasNote).toBe(true);

    expect(otherSeat.id).not.toBe("seat-S");
    expect(otherSeat.accessible).toBe(false);
    expect(otherSeat.styleId).toBe("std");
    expect(otherSeat.customRowLabel).toBeUndefined();
    expect(otherSeat.hasNote).toBeUndefined();

    expect(result.retained).toEqual(["seat-S"]);
    expect(result.added).toEqual([otherSeat.id]);
    expect(result.removed).toEqual([]);
  });

  it("I1: preserves anchorless legacy seats via grid fallback while retiring unmatched anchored seats", () => {
    const existing = [
      {
        id: "legacy-0-0",
        entityId: "ent-1",
        floorId: "f1",
        position: { x: 0, y: 0, z: 0 },
        rotation: 0,
        rowIndex: 0,
        columnIndex: 0,
        rowLabel: "1",
        seatLabel: "1",
        accessible: true,
        companion: false,
        aisleBefore: false,
        styleId: "vip",
      },
      {
        id: "anchored-old",
        entityId: "ent-1",
        floorId: "f1",
        position: { x: 1, y: 0, z: 0 },
        rotation: 0,
        rowIndex: 0,
        columnIndex: 1,
        anchorId: "gone-anchor",
        rowLabel: "1",
        seatLabel: "2",
        accessible: true,
        companion: false,
        aisleBefore: false,
        styleId: "vip",
      },
    ];

    const result = rebuildEntityFromParametric(
      baseEntity("rows", { rows: 1, cols: 2 }),
      existing,
    );

    expect(result.seats[0].id).toBe("legacy-0-0");
    expect(result.seats[0].accessible).toBe(true);
    expect(result.seats[1].id).not.toBe("anchored-old");
    expect(result.seats[1].accessible).toBe(false);
    expect(result.retained).toEqual(["legacy-0-0"]);
    expect(result.removed).toEqual(["anchored-old"]);
  });

  it("I1: prevents silent reuse of retired seat IDs in throw and reassign modes", () => {
    const retired = {
      id: "retired-S",
      entityId: "ent-1",
      floorId: "f1",
      position: { x: 0, y: 0, z: 0 },
      rotation: 0,
      rowIndex: 0,
      columnIndex: 0,
      anchorId: "old-anchor",
      rowLabel: "1",
      seatLabel: "1",
      accessible: false,
      companion: false,
      aisleBefore: false,
    };

    const customGen = {
      "x-single": () => [
        {
          position: { x: 1, y: 0, z: 0 },
          rotation: 0,
          rowIndex: 0,
          columnIndex: 0,
          anchorId: "new-anchor",
          rowLabel: "1",
          seatLabel: "1",
          accessible: false,
          companion: false,
          aisleBefore: false,
        },
      ],
    };

    // Default retiredIdPolicy: "throw"
    try {
      rebuildEntityFromParametric(baseEntity("x-single", {}), [retired], {
        generators: customGen,
        createSeatId: () => "retired-S",
      });
      expect.unreachable("should throw CONFLICT");
    } catch (err) {
      expect(isVenueError(err, "CONFLICT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("ent-1");
        expect(err.context?.seatId).toBe("retired-S");
      }
    }

    // retiredIdPolicy: "reassign"
    const reassigned = rebuildEntityFromParametric(
      baseEntity("x-single", {}),
      [retired],
      {
        generators: customGen,
        createSeatId: () => "retired-S",
        retiredIdPolicy: "reassign",
      },
    );
    expect(reassigned.added).toHaveLength(1);
    expect(reassigned.added[0]).not.toBe("retired-S");
    expect(reassigned.removed).toEqual(["retired-S"]);

    // draft.id directly colliding with a retired seat ID throws CONFLICT by default
    try {
      rebuildEntityFromParametric(baseEntity("x-draft-id", {}), [retired], {
        generators: {
          "x-draft-id": () => [
            {
              id: "retired-S",
              position: { x: 1, y: 0, z: 0 },
              rotation: 0,
              rowIndex: 0,
              columnIndex: 0,
              anchorId: "new-anchor",
              rowLabel: "1",
              seatLabel: "1",
              accessible: false,
              companion: false,
              aisleBefore: false,
            },
          ],
        },
      });
      expect.unreachable("should throw CONFLICT for colliding draft.id");
    } catch (err) {
      expect(isVenueError(err, "CONFLICT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.seatId).toBe("retired-S");
      }
    }

    // Default fallbackId colliding with a retired seat ID
    const retiredFallback = {
      ...retired,
      id: "ent-1:new-anchor",
    };
    const suffixed = rebuildEntityFromParametric(
      baseEntity("x-single", {}),
      [retiredFallback],
      { generators: customGen },
    );
    expect(suffixed.added).toEqual(["ent-1:new-anchor-1"]);
    expect(suffixed.removed).toEqual(["ent-1:new-anchor"]);
  });

  it("I2: enforces MAX_PARAMETRIC_SEATS (15,000) before allocation and validates params", () => {
    expect(MAX_PARAMETRIC_SEATS).toBe(15_000);
    expect(engine.MAX_PARAMETRIC_SEATS).toBe(15_000);

    try {
      rebuildEntityFromParametric(baseEntity("rows", { rows: 200, cols: 200 }));
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.entityId).toBe("ent-1");
        expect(err.context?.generator).toBe("rows");
        expect(err.context?.count).toBe(40_000);
        expect(err.context?.limit).toBe(15_000);
      }
    }

    // Overflow via extra
    expect(() =>
      rebuildEntityFromParametric(
        baseEntity("rows", { rows: 200, cols: 1, extra: 1 }),
      ),
    ).toThrow(VenueError);

    // Overflow via table / fan / ellipse
    expect(() =>
      rebuildEntityFromParametric(baseEntity("table", { cols: 15_001 })),
    ).toThrow(VenueError);
    expect(() =>
      rebuildEntityFromParametric(baseEntity("fan", { rows: 100, cols: 151 })),
    ).toThrow(VenueError);
    expect(() =>
      rebuildEntityFromParametric(
        baseEntity("ellipse", { rows: 100, cols: 151 }),
      ),
    ).toThrow(VenueError);

    // Overflow via custom x-* generator
    try {
      rebuildEntityFromParametric(baseEntity("x-huge", {}), [], {
        generators: {
          "x-huge": () =>
            Array.from({ length: MAX_PARAMETRIC_SEATS + 1 }, (_, i) => ({
              position: { x: i, y: 0, z: 0 },
              rotation: 0,
              rowLabel: "1",
              seatLabel: String(i + 1),
              accessible: false,
              companion: false,
              aisleBefore: false,
            })),
        },
      });
      expect.unreachable("should throw INVALID_ARGUMENT for x-* overflow");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.generator).toBe("x-huge");
        expect(err.context?.count).toBe(MAX_PARAMETRIC_SEATS + 1);
        expect(err.context?.limit).toBe(MAX_PARAMETRIC_SEATS);
      }
    }

    // Negative / non-integer params
    expect(() =>
      rebuildEntityFromParametric(baseEntity("rows", { rows: -1, cols: 2 })),
    ).toThrow(VenueError);
    expect(() =>
      rebuildEntityFromParametric(baseEntity("rows", { rows: 1.5, cols: 2 })),
    ).toThrow(VenueError);
    expect(() =>
      rebuildEntityFromParametric(
        baseEntity("rows", { rows: 2, cols: 2, gap: -0.5 }),
      ),
    ).toThrow(VenueError);
  });

  it("I2: aligns buildRows extra semantics with legacy rows (3x4 extra=1 -> 15 seats)", () => {
    const noExtra = rebuildEntityFromParametric(
      baseEntity("rows", { rows: 3, cols: 4 }),
    );
    expect(noExtra.seats).toHaveLength(12);

    const withExtra = rebuildEntityFromParametric(
      baseEntity("rows", {
        rows: 3,
        cols: 4,
        extra: 1,
        letters: true,
        start: 1,
        first: 1,
        reverse: true,
        mirrored: true,
        aisles: [2],
      }),
    );
    expect(withExtra.seats).toHaveLength(15);
    expect(withExtra.seats.map((s) => s.anchorId)).toEqual([
      "0-0",
      "0-1",
      "0-2",
      "0-3",
      "1-0",
      "1-1",
      "1-2",
      "1-3",
      "1-4",
      "2-0",
      "2-1",
      "2-2",
      "2-3",
      "2-4",
      "2-5",
    ]);

    // Compare against legacy rows (drawing units vs meters: seat count, labels, reverse, mirrored sign, aisles align)
    const legacy = legacySeats(
      block("rows", "Legacy", 0, 0, "b", {
        rows: 3,
        cols: 4,
        extra: 1,
        letters: true,
        start: 1,
        first: 1,
        reverse: true,
        mirrored: true,
        aisles: "2",
      }),
    );
    expect(legacy).toHaveLength(15);
    expect(withExtra.seats.map((s) => s.rowLabel)).toEqual(
      legacy.map((s) => s.row),
    );
    expect(withExtra.seats.map((s) => s.seatLabel)).toEqual(
      legacy.map((s) => String(s.num)),
    );
    expect(withExtra.seats.map((s) => s.aisleBefore)).toEqual(
      legacy.map((s) => s.aisleBefore),
    );
  });
});

describe("0.30 projection invariants", () => {
  it("round trips a mirrored, rotated odd-numbered Plan in world units", () => {
    const p = plan([
      block("rows", "R", 120, 45, "b", {
        rows: 2,
        cols: 4,
        rotation: 31,
        rise: 0.3,
        aisles: "2",
        mirrored: true,
        numbering: "odd",
        rowMode: "letter-no-io",
        start: 8,
        overrides: { "0-1": { accessible: true, note: "test" } },
      }),
    ]);
    const d = toVenueDocument(p);
    const result = rebuildEntityFromParametric(d.entities[0], d.seats);
    expect(result.retained).toEqual(d.seats.map((s) => s.id));
    for (const [i, s] of d.seats.entries()) {
      const next = result.seats[i];
      expect(next).toMatchObject({
        ...s,
        position: expect.any(Object),
        localX: expect.closeTo(s.localX!, 8),
      });
      for (const k of ["x", "y", "z"] as const)
        expect(next.position[k]).toBeCloseTo(s.position[k], 8);
    }
  });
  it("checks hidden slot styles and coordinates before projection", () => {
    const b = block("rows", "A", 0, 0, "b");
    const p = plan([b]);
    b.overrides["0-0"] = { removed: true, band: "unknown" };
    expect(() => toVenueDocument(p)).toThrow(VenueError);
    b.overrides["0-0"] = { removed: true, offset: { x: Infinity, y: 0 } };
    expect(() => toVenueDocument(p)).toThrow(VenueError);
  });
  it("rejects duplicate hidden slots even with an empty change hint", () => {
    const p = plan([
      block("rows", "A", 0, 0, "b"),
      block("rows", "B", 10, 10, "b"),
    ]);
    const d = toVenueDocument(p);
    const b = p.areas[0].blocks[1];
    b.overrides["0-0"] = { removed: true };
    b.seatIds = { "0-0": d.seats[0].id };
    for (const dirty of [
      [],
      [b.id],
      { documentId: p.id, baseRevision: 0, revision: 1, blockIds: [b.id] },
    ])
      expect(() => syncVenueDocumentFromPlan(d, p, dirty)).toThrow(VenueError);
    expect(() =>
      rebuildEntityFromParametric(toVenueDocument(plan([b])).entities[0]),
    ).toThrow(VenueError);
  });
  it("requires a consecutive revision from the same projection to reuse geometry", () => {
    const a = block("rows", "A", 0, 0, "b"),
      b = block("rows", "B", 10, 10, "b");
    const p = plan([a, b]),
      d = toVenueDocument(p);
    b.x++;
    const change = {
      documentId: p.id,
      baseRevision: 0,
      revision: 1,
      blockIds: [b.id],
    };
    const next = syncVenueDocumentFromPlan(d, p, change);
    expect(next).toEqual(toVenueDocument(p));
    expect(next.entities[0]).toBe(d.entities[0]);
    a.x++;
    for (const full of [
      syncVenueDocumentFromPlan(structuredClone(d), p, change),
      syncVenueDocumentFromPlan(d, p, { ...change, revision: 3 }),
      syncVenueDocumentFromPlan(next, p, change),
    ])
      expect(full).toEqual(toVenueDocument(p));
  });
  it("keeps unknown versions readable and rejects ambiguous rebuilds", () => {
    const d = toVenueDocument(plan([block("rows", "A", 0, 0, "b")]));
    const e = d.entities[0],
      s = d.seats[0];
    expect(() =>
      rebuildEntityFromParametric(e, [{ ...s, floorId: "other" }]),
    ).toThrow(VenueError);
    expect(() =>
      rebuildEntityFromParametric(e, [s, { ...s, id: "other" }]),
    ).toThrow(VenueError);
    e.parametric!.version = 99;
    expect(validateVenueDocument(d)).toBeUndefined();
    expect(() => rebuildEntityFromParametric(e, d.seats)).toThrow(VenueError);
  });
});

it("checks omitted inputs across branches, nested edits and stale hints", () => {
  const a = block("rows", "A", 10, 0, "b");
  const b = block("rows", "B", 20, 0, "b");
  const c = block("rows", "C", 30, 0, "b");
  const left = plan([a, b, c]);
  const right = structuredClone(left);
  const base = toVenueDocument(left, 1);
  const blocks = right.areas[0].blocks;
  blocks[0].x = 20;
  blocks[1].x = 350;
  const change = {
    documentId: left.id,
    baseRevision: 1,
    revision: 2,
    blockIds: [b.id],
  };
  const next = syncVenueDocumentFromPlan(base, right, change);
  expect(next).toEqual(toVenueDocument(right));
  expect(next.entities[0].position.x).toBe(1);
  expect(next.entities[2]).toBe(base.entities[2]);
  blocks[0].overrides["0-0"] = { accessible: true };
  const updated = syncVenueDocumentFromPlan(next, right, {
    ...change,
    baseRevision: 2,
    revision: 3,
  });
  expect(updated).toEqual(toVenueDocument(right));
  blocks[0].overrides["0-0"].accessible = false;
  expect(
    syncVenueDocumentFromPlan(updated, right, {
      ...change,
      baseRevision: 3,
      revision: 4,
    }),
  ).toEqual(toVenueDocument(right));
});
