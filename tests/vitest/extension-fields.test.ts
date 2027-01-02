import { createExtensions } from "../../packages/venue-engine/src/scene";
import { describe, expect, it } from "vitest";
import {
  isValidExtensionFields,
  isValidExtensionValue,
  validateVenueDocument,
} from "../../packages/venue-model/src/viewer";
import { polygonDraft } from "../../packages/venue-engine/src/drawing";
import { VenueError } from "../../packages/venue-geometry/src/errors";
import type { VenueDocument } from "../../packages/venue-model/src";

describe("structured extension.fields validation", () => {
  it("accepts flat primitives and bounded nested objects/arrays", () => {
    expect(
      isValidExtensionFields({
        name: "Booth A",
        powerKw: 3.5,
        corner: true,
        utilities: ["water", "power", 220],
        i18n: { zh: "展位", en: "Booth" },
        meta: { load: { maxKg: 500 } },
      }),
    ).toBe(true);
  });

  it("rejects excessive nesting depth and oversized objects/arrays", () => {
    // depth 1 (a) -> 2 (b) -> 3 (c) -> 4 (d object allowed with primitive) -> 5 (e object rejected)
    expect(isValidExtensionFields({ a: { b: { c: { d: 1 } } } })).toBe(true);
    expect(isValidExtensionFields({ a: { b: { c: { d: { e: 1 } } } } })).toBe(
      false,
    );

    const tooManyKeys: Record<string, number> = {};
    for (let i = 0; i < 65; i++) tooManyKeys[`k${i}`] = i;
    expect(isValidExtensionFields(tooManyKeys)).toBe(false);

    const tooLongArr = Array.from({ length: 65 }, (_, i) => i);
    expect(isValidExtensionValue(tooLongArr)).toBe(false);
  });

  it("rejects prototype pollution keys, custom prototypes, NaN, Infinity, undefined and functions", () => {
    const withConstructor = { constructor: "bad" };
    const withPrototype = { prototype: "bad" };
    const withProto = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(isValidExtensionFields(withConstructor)).toBe(false);
    expect(isValidExtensionFields(withPrototype)).toBe(false);
    expect(isValidExtensionFields(withProto)).toBe(false);

    expect(isValidExtensionFields({ d: new Date() })).toBe(false);
    expect(isValidExtensionFields({ n: Number.NaN })).toBe(false);
    expect(isValidExtensionFields({ n: Number.POSITIVE_INFINITY })).toBe(false);
    expect(isValidExtensionFields({ u: undefined })).toBe(false);
    expect(isValidExtensionFields({ fn: () => {} })).toBe(false);
    expect(isValidExtensionFields(Object.create(null))).toBe(false);
    expect(isValidExtensionFields([])).toBe(false);
  });

  it("integrates with validateVenueDocument and polygonDraft", () => {
    const doc: VenueDocument = {
      schemaVersion: 2,
      coordinates: {
        unit: "m",
        plane: "XZ",
        up: "Y",
        rotation: "clockwise-degrees",
      },
      id: "ext-doc",
      name: "Expo",
      floors: [{ id: "f1", name: "Hall A", elevation: 0 }],
      seats: [],
      entities: [
        {
          id: "b1",
          floorId: "f1",
          kind: "x-booth",
          name: "A1",
          position: { x: 0, y: 0, z: 0 },
          rotation: 0,
          width: 3,
          depth: 3,
          height: 2.5,
          extension: {
            type: "booth",
            version: 1,
            fields: {
              tags: ["power", "water"],
              labels: { zh: "特装展位", en: "Custom Booth" },
            },
          },
        },
      ],
    };
    expect(validateVenueDocument(doc)).toBeUndefined();
    const fields = doc.entities[0].extension!.fields;
    let mode = "mutation";
    const extensions = createExtensions([
      {
        key: "expo",
        tools: [
          {
            type: "booth",
            version: 1,
            describe(data) {
              if (mode === "mutation") (data.tags as string[]).push("changed");
              return {
                height: mode === "invalid" ? -1 : 1,
                name: "B",
                color: "#123456",
              };
            },
          },
        ],
      },
    ]);
    expect(extensions.validate(doc)).toHaveLength(1);
    expect(fields.tags).toEqual(["power", "water"]);
    expect(Object.isFrozen(fields.tags)).toBe(false);
    mode = "invalid";
    expect(extensions.validate(doc)).toHaveLength(1);
    mode = "valid";
    expect(extensions.validate(doc)).toEqual([]);
    extensions.dispose();

    const draft = polygonDraft(
      {
        type: "booth",
        version: 1,
        kind: "x-booth",
        describe: () => ({ color: "#08776d", height: 2.5, name: "展位" }),
      },
      () => {},
    );
    draft.add(0, 0);
    draft.add(3, 0);
    draft.add(3, 3);
    const entity = draft.finish("e1", "f1", 0, {
      specs: { powerKw: 5, outlets: [220, 380] },
    });
    expect(entity.extension?.fields.specs).toEqual({
      powerKw: 5,
      outlets: [220, 380],
    });

    const bad = polygonDraft(
      {
        type: "booth",
        version: 1,
        kind: "x-booth",
        describe: () => ({ color: "#08776d", height: 2.5, name: "展位" }),
      },
      () => {},
    );
    bad.add(0, 0);
    bad.add(3, 0);
    bad.add(3, 3);
    expect(() =>
      bad.finish("e2", "f1", 0, {
        bad: Number.NaN,
      }),
    ).toThrow(VenueError);
  });

  it("deep-clones and deep-freezes nested extension.fields in polygonDraft", () => {
    const source = {
      nested: { count: 1 },
      tags: ["a", "b"],
    };
    const draft = polygonDraft(
      {
        type: "booth",
        version: 1,
        kind: "x-booth",
        describe: () => ({ color: "#08776d", height: 2.5, name: "展位" }),
      },
      () => {},
    );
    draft.add(0, 0);
    draft.add(3, 0);
    draft.add(3, 3);
    const entity = draft.finish("e-frozen", "f1", 0, source);

    // Mutating caller's input must not affect the generated entity
    source.nested.count = 999;
    source.tags.push("mutated");
    const fields = entity.extension!.fields as {
      nested: { count: number };
      tags: string[];
    };
    expect(fields.nested.count).toBe(1);
    expect(fields.tags).toEqual(["a", "b"]);
    expect(Object.isFrozen(fields.nested)).toBe(true);
    expect(Object.isFrozen(fields.tags)).toBe(true);
    expect(() => {
      fields.nested.count = 2;
    }).toThrow(TypeError);
  });
});

it("rejects reentrant draft writes and permits retry after a failed description", () => {
  let retry = false;
  const draft = polygonDraft(
    {
      type: "booth",
      version: 1,
      describe() {
        if (!retry) draft.undo();
        return { height: 1, color: "#123456", name: "B" };
      },
    },
    () => {},
  );
  draft.add(0, 0);
  draft.add(3, 0);
  draft.add(3, 3);
  expect(() => draft.finish("b", "f", 0)).toThrow(
    expect.objectContaining({ code: "CONFLICT" }),
  );
  retry = true;
  expect(draft.finish("b", "f", 0).outline).toHaveLength(3);
});
