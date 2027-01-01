import { describe, expect, it } from "vitest";
import { toVenueDocument } from "@itagan/venue-model";
import { block } from "@itagan/venue-placement";
import {
  createViewer,
  querySeatIds,
  querySeats,
} from "../../packages/venue-model/src/viewer";
import {
  resolveToolDescriptors,
  TOOL_DESCRIPTORS,
} from "../../packages/venue-core/src";
import * as rootEngine from "../../packages/venue-engine/src/index";
import * as sceneEngine from "../../packages/venue-engine/src/scene";
import * as coreEngine from "../../packages/venue-engine/src/core";
import * as editorEngine from "../../packages/venue-renderer/src/sdk";
import { isVenueError } from "@itagan/venue-geometry";

function makeLayeredDoc() {
  const doc = toVenueDocument({
    id: "query-doc",
    name: "Query Hall",
    version: 1,
    metersPerUnit: 0.05,
    bands: [
      { id: "std", name: "Standard", color: "#3b82f6" },
      { id: "vip", name: "VIP", color: "#f59e0b" },
    ],
    areas: [
      {
        id: "f1",
        name: "Floor 1",
        elevation: 0,
        blocks: [
          block("rows", "A", 0, 0, "std", { rows: 2, cols: 2, letters: true }),
          block("rows", "B", 100, 0, "vip", { rows: 1, cols: 2 }),
        ],
      },
      {
        id: "f2",
        name: "Floor 2",
        elevation: 4,
        blocks: [block("rows", "C", 0, 0, "std", { rows: 1, cols: 2 })],
      },
    ],
  });
  doc.layers = [
    { id: "layer-vis", name: "Visible", visible: true },
    { id: "layer-hid", name: "Hidden", visible: false },
  ];
  doc.entities[0].layerId = "layer-vis";
  doc.entities[1].layerId = "layer-hid";
  doc.seats[0].accessible = true;
  doc.seats[1].companion = true;
  return doc;
}

describe("querySeats & querySeatIds (E1)", () => {
  it("is exported from root and ./scene", () => {
    expect(rootEngine.querySeats).toBe(querySeats);
    expect(rootEngine.querySeatIds).toBe(querySeatIds);
    expect(sceneEngine.querySeats).toBe(querySeats);
    expect(sceneEngine.querySeatIds).toBe(querySeatIds);
  });

  it("supports combined filters and visibleOnly without mutating document", () => {
    const doc = makeLayeredDoc();
    const all = querySeats(doc);
    expect(all).toHaveLength(doc.seats.length);
    expect(all).not.toBe(doc.seats);

    // Filter by floorId
    expect(querySeatIds(doc, { floorId: "f2" })).toHaveLength(2);

    // Filter by entityId and entityIds
    const ent0 = doc.entities[0].id;
    const ent1 = doc.entities[1].id;
    expect(querySeats(doc, { entityId: ent0 })).toHaveLength(4);
    expect(querySeats(doc, { entityIds: [ent0, ent1] })).toHaveLength(6);

    // Filter by layerId
    expect(querySeats(doc, { layerId: "layer-hid" })).toHaveLength(2);

    // visibleOnly skips hidden layer entities
    const visible = querySeats(doc, { visibleOnly: true });
    expect(visible).toHaveLength(6); // 4 on layer-vis + 2 on f2 (no layerId)
    expect(visible.every((s) => s.entityId !== ent1)).toBe(true);

    // Filter by styleId, rowLabel, accessible, companion, predicate
    expect(querySeats(doc, { styleId: "vip" })).toHaveLength(2);
    expect(querySeats(doc, { floorId: "f1", rowLabel: "A" })).toHaveLength(2);
    expect(querySeatIds(doc, { accessible: true })).toEqual([doc.seats[0].id]);
    expect(querySeatIds(doc, { companion: true })).toEqual([doc.seats[1].id]);
    expect(
      querySeats(doc, {
        floorId: "f1",
        visibleOnly: true,
        predicate: (s) => s.seatLabel === "2",
      }),
    ).toHaveLength(2);
  });
});

describe("TOOL_DESCRIPTORS & resolveToolDescriptors (E1)", () => {
  it("exposes all 11 built-in tools and removes legacy tools/names exports", () => {
    expect(coreEngine.TOOL_DESCRIPTORS).toBe(TOOL_DESCRIPTORS);
    expect(coreEngine.resolveToolDescriptors).toBe(resolveToolDescriptors);
    expect(editorEngine.TOOL_DESCRIPTORS).toBe(TOOL_DESCRIPTORS);
    expect(editorEngine.resolveToolDescriptors).toBe(resolveToolDescriptors);
    expect("tools" in coreEngine).toBe(false);
    expect("names" in coreEngine).toBe(false);
    expect("tools" in editorEngine).toBe(false);
    expect("names" in editorEngine).toBe(false);

    expect(TOOL_DESCRIPTORS).toHaveLength(11);
    expect(TOOL_DESCRIPTORS.map((d) => d.id)).toEqual([
      "select",
      "seat",
      "brush",
      "pan",
      "rows",
      "table",
      "standing",
      "stage",
      "text",
      "measure",
      "boundary",
    ]);
    expect(Object.isFrozen(TOOL_DESCRIPTORS)).toBe(true);
  });

  it("supports include, exclude, order, overrides, and custom descriptors", () => {
    const resolved = resolveToolDescriptors({
      include: ["select", "measure", "boundary", "x-camera"],
      exclude: ["boundary"],
      order: ["x-camera", "measure"],
      overrides: {
        measure: { defaultLabel: "Ruler", shortcut: "Shift+M" },
      },
      custom: [
        {
          id: "x-camera",
          group: "utility",
          labelKey: "tool.camera",
          defaultLabel: "Camera",
          iconKey: "camera",
        },
      ],
    });

    expect(resolved.map((d) => d.id)).toEqual([
      "x-camera",
      "measure",
      "select",
    ]);
    expect(resolved[1].defaultLabel).toBe("Ruler");
    expect(resolved[1].shortcut).toBe("Shift+M");
    expect(resolved[1].iconKey).toBe("measure-ruler");
    // Original descriptor remains untouched
    expect(TOOL_DESCRIPTORS.find((d) => d.id === "measure")?.defaultLabel).toBe(
      "Measure",
    );
  });

  it("supports filtering by groups and combining with custom/exclude", () => {
    const drawOnly = resolveToolDescriptors({ groups: ["draw"] });
    expect(drawOnly.map((d) => d.id)).toEqual([
      "rows",
      "table",
      "standing",
      "stage",
      "text",
      "boundary",
    ]);

    const filtered = resolveToolDescriptors({
      groups: ["draw", "navigation"],
      exclude: ["boundary"],
      custom: [
        {
          id: "x-booth",
          group: "draw",
          labelKey: "tool.booth",
          defaultLabel: "Booth",
          iconKey: "booth",
        },
        {
          id: "x-ruler",
          group: "utility",
          labelKey: "tool.ruler",
          defaultLabel: "Ruler",
          iconKey: "ruler",
        },
      ],
    });
    expect(filtered.map((d) => d.id)).toEqual([
      "pan",
      "rows",
      "table",
      "standing",
      "stage",
      "text",
      "x-booth",
    ]);
  });

  it("checks shortcut conflicts after overrides and exclusions", () => {
    const overrides = {
      select: { shortcut: "Ctrl+Shift+V" },
      measure: { shortcut: "shift + ctrl + v" },
    };
    expect(() => resolveToolDescriptors({ overrides })).toThrow(/快捷键重复/);
    expect(() =>
      resolveToolDescriptors({ overrides, exclude: ["select"] }),
    ).not.toThrow();
    expect(() =>
      resolveToolDescriptors({ overrides: { select: { shortcut: "Ctrl+" } } }),
    ).toThrow(/快捷键无效/);
  });
  it("rejects duplicate or empty custom tool IDs with VenueError", () => {
    try {
      resolveToolDescriptors({
        custom: [
          {
            id: "select",
            group: "selection",
            labelKey: "k",
            defaultLabel: "Dup",
            iconKey: "i",
          },
        ],
      });
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.toolId).toBe("select");
      }
    }

    try {
      resolveToolDescriptors({
        custom: [
          {
            id: "  ",
            group: "utility",
            labelKey: "k",
            defaultLabel: "Blank",
            iconKey: "i",
          },
        ],
      });
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
    }
  });
});

describe("createViewer structured error context (E2)", () => {
  it("attaches seatId / floorId context on select, focusSeat, and switchFloor", () => {
    const doc = makeLayeredDoc();
    const viewer = createViewer(doc);

    try {
      viewer.select([doc.seats[0].id, "missing-seat-42"]);
      expect.unreachable("should throw UNKNOWN_SEAT");
    } catch (err) {
      expect(isVenueError(err, "UNKNOWN_SEAT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.seatId).toBe("missing-seat-42");
      }
    }

    try {
      viewer.focusSeat("ghost-seat");
      expect.unreachable("should throw UNKNOWN_SEAT");
    } catch (err) {
      expect(isVenueError(err, "UNKNOWN_SEAT")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.seatId).toBe("ghost-seat");
      }
    }

    try {
      viewer.switchFloor("missing-floor");
      expect.unreachable("should throw UNKNOWN_FLOOR");
    } catch (err) {
      expect(isVenueError(err, "UNKNOWN_FLOOR")).toBe(true);
      if (isVenueError(err)) {
        expect(err.context?.floorId).toBe("missing-floor");
      }
    }

    viewer.destroy();
  });
});

it("bounds viewer event delivery when callbacks move to the end of the set", () => {
  const viewer = createViewer(makeLayeredDoc());
  let calls = 0;
  function move() {
    off();
    cancel();
    if (++calls < 3) off = viewer.onChange(move);
  }
  let off = viewer.onChange(move);
  const cancel = viewer.onChange(() => {
    throw Error("removed");
  });
  viewer.select([]);
  expect(calls).toBe(1);
  viewer.select([]);
  expect(calls).toBe(2);
  viewer.destroy();
});

it("rejects duplicate seats during index construction and preserves query isolation", () => {
  const doc = makeLayeredDoc();
  const first = doc.seats[0];
  expect(() =>
    createViewer({ ...doc, seats: [...doc.seats, { ...first }] }),
  ).toThrowError(expect.objectContaining({ code: "INVALID_DOCUMENT" }));
  const input = { ...first, position: { ...first.position }, tags: ["one"] };
  const viewer = createViewer({
    ...doc,
    seats: [input, ...doc.seats.slice(1)],
  });
  input.position.x++;
  input.tags.push("two");
  expect(viewer.getSeat(first.id)).toMatchObject({
    position: first.position,
    tags: ["one"],
  });
  viewer.destroy();
  expect(viewer.getSeat(first.id)).toBeUndefined();
});
