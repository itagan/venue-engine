import { describe, expect, it } from "vitest";
import {
  isValidParametricSpec,
  parseVenueDocument,
  validateVenueDocument,
  createViewer,
} from "../../packages/venue-model/src/viewer";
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
