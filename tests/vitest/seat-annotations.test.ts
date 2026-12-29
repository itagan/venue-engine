import { describe, expect, it } from "vitest";
import { createEditor } from "@itagan/venue-core";
import {
  block,
  diffVenueDocuments,
  readPlan,
  seats,
  splitGrid,
  mergeGrids,
  toVenueDocument,
  type Override,
  type Plan,
} from "@itagan/venue-model";
import {
  createViewer,
  validateVenueDocument,
} from "@itagan/venue-model/viewer";
import { rebuildEntityFromParametric } from "@itagan/venue-model/parametric";
import { createEditorProjection } from "../../packages/venue-engine/src/projection";
import {
  restoreScene,
  sceneSnapshot,
  serializeScene,
} from "../../packages/venue-engine/src/scene";
import { projectDocument } from "../../packages/venue-renderer/src/project";

const key = "0-2";
const id = "seat-2";
function fixture(): Plan {
  return {
    id: "p",
    name: "P",
    version: 1,
    metersPerUnit: 0.03,
    bands: [{ id: "a", name: "A", color: "#abc" }],
    areas: [
      {
        id: "f",
        name: "F",
        elevation: 1,
        blocks: [
          block("rows", "R", 10, 20, "a", {
            id: "r",
            seatNamespace: "row",
            rows: 2,
            cols: 4,
            rotation: 27,
            seatIds: { [key]: id },
          }),
        ],
      },
    ],
  };
}
function getSeat(doc: ReturnType<typeof toVenueDocument>) {
  return doc.seats.find((s) => s.id === id)!;
}
function coordinateKey(s: ReturnType<typeof getSeat>) {
  return [s.id, s.position, s.rotation, s.rowLabel, s.seatLabel];
}

describe("persistent seat annotations", () => {
  it("preserves geometry and numbering through incremental and full projection, save and history", () => {
    const editor = createEditor(fixture());
    const bridge = createEditorProjection(editor);
    try {
      const before = bridge.document;
      expect(getSeat(before)).not.toHaveProperty("disabled");
      expect(getSeat(before)).not.toHaveProperty("tags");
      const tags = ["production", "camera-left"];
      editor.execute([
        {
          op: "overrides",
          blockId: "r",
          changes: {
            [key]: { disabled: true, tags },
          },
        },
      ]);
      tags.push("external");
      const after = bridge.document;
      expect(after).toEqual(toVenueDocument(editor.exportPlan()));
      expect(after.seats.map(coordinateKey)).toEqual(
        before.seats.map(coordinateKey),
      );
      expect(after.entities).toEqual(before.entities);
      expect(getSeat(after)).toMatchObject({
        disabled: true,
        tags: ["production", "camera-left"],
      });
      const diff = diffVenueDocuments(before, after);
      expect(diff.seats.attributeChanged).toEqual([
        {
          seatId: id,
          entityId: "r",
          floorId: "f",
          fields: ["disabled", "tags"],
        },
      ]);

      const loaded = readPlan(JSON.stringify(editor.exportPlan()));
      expect(loaded.document).toEqual(after);
      expect(
        restoreScene(serializeScene(sceneSnapshot(loaded.document, 9)))
          .document,
      ).toEqual(after);
      editor.undo();
      expect(bridge.document).toEqual(before);
      editor.redo();
      expect(bridge.document).toEqual(after);
      editor.open(loaded.plan);
      expect(bridge.document).toEqual(after);
      editor.execute([
        {
          op: "overrides",
          blockId: "r",
          changes: { [key]: { disabled: false, tags: [] } },
        },
      ]);
      expect(getSeat(bridge.document)).toMatchObject({
        disabled: false,
        tags: [],
      });
      expect(coordinateKey(getSeat(bridge.document))).toEqual(
        coordinateKey(getSeat(before)),
      );
    } finally {
      bridge.dispose();
      editor.destroy();
    }
  });

  it("preserves annotations through split, merge, duplication and parametric rebuild", () => {
    const plan = fixture();
    const b = plan.areas[0].blocks[0];
    const tags = ["media"];
    b.overrides[key] = { disabled: true, tags };
    const [left, right] = splitGrid(b, 2);
    expect(seats(right).find((s) => s.id === id)).toMatchObject({
      disabled: true,
      tags: ["media"],
    });
    expect(right.overrides["0-0"].tags).not.toBe(tags);
    const merged = mergeGrids(left, right);
    expect(seats(merged).find((s) => s.id === id)).toMatchObject({
      disabled: true,
      tags: ["media"],
    });

    const before = toVenueDocument(plan);
    const rebuilt = rebuildEntityFromParametric(
      before.entities[0],
      before.seats,
    );
    const match = rebuilt.seats.find((s) => s.id === id)!;
    expect(match).toMatchObject({ disabled: true, tags: ["media"] });
    expect(match.tags).not.toBe(getSeat(before).tags);

    const editor = createEditor(plan);
    editor.select(["r"]);
    editor.duplicate(true);
    const after = toVenueDocument(editor.exportPlan());
    const copies = after.seats.filter((s) => s.disabled);
    expect(copies).toHaveLength(2);
    expect(copies.map((s) => s.tags)).toEqual([["media"], ["media"]]);
    expect(new Set(copies.map((s) => s.id)).size).toBe(2);
    expect(getSeat(after)).toEqual(getSeat(before));
    editor.destroy();
  });

  it("exposes detached annotations to rendering and keeps the physical seat inspectable", () => {
    const plan = fixture();
    const b = plan.areas[0].blocks[0];
    const tags = ["crew"];
    b.overrides[key] = { disabled: true, tags };
    const doc = toVenueDocument(plan);
    const viewer = createViewer(doc);
    const shape = projectDocument(doc).floors.get("f")![0];
    tags.push("plan");
    (getSeat(doc).tags as string[]).push("document");
    expect(viewer.getSeat(id)?.tags).toEqual(["crew"]);
    expect(shape.list.find((s) => s.id === id)).toMatchObject({
      disabled: true,
      tags: ["crew"],
    });
    viewer.select([id]);
    expect(viewer.selection).toEqual([id]);
    expect(viewer.focusSeat(id)).toEqual(getSeat(doc).position);
    viewer.destroy();
  });

  it.each([
    { disabled: "true" },
    { tags: null },
    { tags: [" "] },
    { tags: ["a", "a"] },
    { tags: ["a", 2] },
  ])(
    "rejects invalid annotations %j on import, command and expanded document",
    (bad) => {
      const fixturePlan = fixture();
      const b = fixturePlan.areas[0].blocks[0];
      const doc = toVenueDocument(fixturePlan);
      const editor = createEditor(fixturePlan);
      const invalid = bad as Override;
      b.overrides[key] = invalid;
      expect(() => readPlan(fixturePlan)).toThrow(
        expect.objectContaining({ code: "INVALID_ARGUMENT" }),
      );
      expect(() =>
        editor.execute([
          { op: "pose", blockId: b.id, value: { x: 80 } },
          { op: "overrides", blockId: b.id, changes: { [key]: invalid } },
        ]),
      ).toThrow(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
      expect(toVenueDocument(editor.exportPlan())).toEqual(doc);
      Object.assign(getSeat(doc), bad);
      expect(validateVenueDocument(doc)).toContain("标签");
      editor.destroy();
    },
  );
});
