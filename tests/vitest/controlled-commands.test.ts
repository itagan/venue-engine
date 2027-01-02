import { describe, expect, it } from "vitest";
import {
  block,
  findStandingOverlaps,
  summarizeVenueEntities,
  type Plan,
} from "@itagan/venue-model";
import { createViewer } from "@itagan/venue-model/viewer";
import {
  createEditor,
  createEditorProjection,
  createPlanProjection,
} from "../../packages/venue-engine/src/core";
import {
  extractRoutingLayout,
  findRoute,
} from "../../packages/venue-engine/src/routing";
import { createSceneViewer } from "../../packages/venue-renderer/src/profiles";

function makePlan(): Plan {
  return {
    version: 1,
    id: "cmd-plan",
    name: "Hall",
    metersPerUnit: 0.05,
    bands: [
      { id: "b1", name: "VIP", color: "#117766" },
      { id: "b2", name: "STD", color: "#3366cc" },
    ],
    areas: [
      {
        id: "f1",
        name: "Floor 1",
        elevation: 0,
        blocks: [
          {
            ...block("rows", "R1", 0, 0, "b1", { rows: 2, cols: 4 }),
            id: "r1",
          },
          {
            ...block("stage", "S1", 0, -120, "b1", { w: 120, h: 40 }),
            id: "s1",
          },
          {
            ...block("standing", "GA", 200, 0, "b2", {
              w: 80,
              h: 80,
              capacity: 50,
            }),
            id: "ga",
          },
        ],
      },
    ],
  };
}

describe("controlled block/rows commands, getBlock snapshots, and VenueDocumentView APIs", () => {
  it("applies validated op:block and expanded op:rows with reference isolation and rollback", () => {
    const ed = createEditor(makePlan());
    const polygon = [
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: 0.5 },
    ];
    const rowBands: Record<string, string> = { "0": "b2" };
    ed.execute(
      [
        {
          op: "block",
          blockId: "s1",
          value: { name: "Main Stage", w: 160, h: 50, polygon, section: "A" },
        },
        {
          op: "block",
          blockId: "r1",
          value: { rowBands },
        },
        {
          op: "rows",
          blockId: "r1",
          value: {
            curve: 12,
            layout: "arc",
            letters: true,
            rowMode: "letter-no-io",
            numbering: "odd",
          },
        },
      ],
      ed.editBase,
    );
    // Mutating caller objects must not leak into editor state.
    polygon[0].x = 999;
    rowBands["0"] = "b1";
    const s1 = ed.getBlock("s1")!;
    const r1 = ed.getBlock("r1")!;
    expect(s1.name).toBe("Main Stage");
    expect(s1.w).toBe(160);
    expect(s1.polygon![0].x).toBe(-0.5);
    expect(r1.rowBands).toEqual({ "0": "b2" });
    expect(r1.curve).toBe(12);
    expect(r1.numbering).toBe("odd");
    expect(r1.rowMode).toBe("letter-no-io");

    // Null removes optional fields cleanly.
    ed.execute(
      [{ op: "block", blockId: "s1", value: { section: null, polygon: null } }],
      ed.editBase,
    );
    expect(ed.getBlock("s1")!.section).toBeUndefined();
    expect(ed.getBlock("s1")!.polygon).toBeUndefined();

    // Invalid numbering/rowMode/band/dimensions roll back atomically.
    const before = ed.exportPlan();
    const rev = ed.geometryRevision;
    for (const bad of [
      { op: "rows" as const, blockId: "r1", value: { numbering: "bogus" } },
      { op: "rows" as const, blockId: "r1", value: { rowMode: "bogus" } },
      { op: "rows" as const, blockId: "r1", value: { fanAngle: 0 } },
      { op: "block" as const, blockId: "s1", value: { band: "missing" } },
      { op: "block" as const, blockId: "s1", value: { w: -10 } },
      {
        op: "block" as const,
        blockId: "s1",
        value: { unknown: 1 } as unknown as { name: string },
      },
    ]) {
      expect(() => ed.execute([bad])).toThrow(
        expect.objectContaining({ code: "INVALID_ARGUMENT" }),
      );
      expect(ed.exportPlan()).toEqual(before);
      expect(ed.geometryRevision).toBe(rev);
    }
  });

  it("enforces locks on op:block and returns deeply frozen detached snapshots from getBlock()", () => {
    const ed = createEditor(makePlan());
    const snap = ed.getBlock("s1")!;
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap.overrides)).toBe(true);
    expect(() => {
      (snap as unknown as { w: number }).w = 999;
    }).toThrow();
    expect(ed.getBlock("missing")).toBeUndefined();

    ed.execute([{ op: "lock", blockId: "s1", value: true }]);
    expect(() =>
      ed.execute([{ op: "block", blockId: "s1", value: { w: 200 } }]),
    ).toThrow(expect.objectContaining({ code: "ENTITY_LOCKED" }));
    // Style metadata remains editable on locked blocks.
    ed.execute([
      { op: "block", blockId: "s1", value: { name: "Renamed", color: "#222" } },
    ]);
    expect(ed.getBlock("s1")).toMatchObject({ name: "Renamed", color: "#222" });
  });

  it("accepts VenueDocumentView directly across model, routing, and viewer factories", () => {
    const ed = createEditor(makePlan());
    const proj = createEditorProjection(ed);
    const planProj = createPlanProjection(makePlan());
    expect(findStandingOverlaps(proj.view)).toEqual([]);
    expect(summarizeVenueEntities(proj.view).length).toBeGreaterThan(0);
    const layout = extractRoutingLayout(planProj.view, "f1");
    expect(layout.obstacles.length).toBeGreaterThan(0);
    const route = findRoute(
      planProj.view,
      { floorId: "f1", x: -5, z: 5 },
      { floorId: "f1", x: 5, z: 5 },
    );
    expect(route).toBeDefined();
    const viewer = createViewer(proj.view);
    viewer.destroy();
    const checkSceneViewerType: (
      doc: typeof proj.view,
    ) => ReturnType<typeof createSceneViewer> = createSceneViewer;
    void checkSceneViewerType;
    proj.dispose();
  });

  it("works with a reactive StateFactory for getBlock() and op:block", () => {
    const reactiveState = {
      ref<T>(v: T) {
        return { value: v };
      },
      computed<T>(fn: () => T) {
        return {
          get value() {
            return fn();
          },
        };
      },
    };
    const ed = createEditor(makePlan(), { state: reactiveState });
    const snap = ed.getBlock("r1")!;
    expect(Object.isFrozen(snap)).toBe(true);
    ed.execute([
      { op: "block", blockId: "r1", value: { name: "Reactive Row" } },
    ]);
    expect(ed.getBlock("r1")!.name).toBe("Reactive Row");
    expect(snap.name).toBe("R1");
  });
});
