import { describe, expect, it, vi } from "vitest";
import {
  block,
  toVenueDocument,
  VenueError,
  type Plan,
} from "../../packages/venue-model/src/index";
import { createViewer } from "../../packages/venue-model/src/viewer";
import { createEditor } from "../../packages/venue-core/src/index";
import { createEditorProjection } from "../../packages/venue-engine/src/core";
import {
  createSceneSession,
  sceneSnapshot,
} from "../../packages/venue-engine/src/scene";
import { createEntityRegistry } from "../../packages/venue-renderer/src/entity-registry";
import {
  createThreeEditor,
  createThreeVenue,
} from "../../packages/venue-three/src/index";

function makePlan(id: string): Plan {
  return {
    version: 1,
    id,
    name: "Venue " + id,
    metersPerUnit: 0.05,
    bands: [{ id: "b1", name: "Standard", color: "#0f766e" }],
    areas: [
      {
        id: "f1",
        name: "Floor 1",
        elevation: 0,
        blocks: [
          {
            ...block("rows", "R1", 0, 0, "b1", { rows: 2, cols: 3 }),
            id: "r1",
          },
          {
            ...block("stage", "Stage", 0, -100, "b1", { w: 100, h: 40 }),
            id: "st1",
          },
        ],
      },
    ],
  };
}

describe("cross-entry lifecycle, parallel instances, and error resilience", () => {
  it("isolates parallel Plan Editor, Projection, and Viewer instances across independent destroy()", () => {
    const edA = createEditor(makePlan("A"));
    const edB = createEditor(makePlan("B"));
    const projA = createEditorProjection(edA);
    const projB = createEditorProjection(edB);
    const viewerA = createViewer(projA.view);
    const viewerB = createViewer(projB.view);

    edA.execute([{ op: "pose", blockId: "r1", value: { x: 42 } }]);
    expect(edA.plan.value.areas[0].blocks[0].x).toBe(42);
    expect(edB.plan.value.areas[0].blocks[0].x).toBe(0);
    expect(
      projA.view.entities.find((e) => e.id === "r1")?.position.x,
    ).toBeCloseTo(2.1);
    expect(projB.view.entities.find((e) => e.id === "r1")?.position.x).toBe(0);

    // Repeated destroy on A must be idempotent and must not affect B.
    projA.dispose();
    projA.dispose();
    viewerA.destroy();
    viewerA.destroy();
    edA.destroy();
    edA.destroy();

    edB.execute([{ op: "pose", blockId: "r1", value: { x: 10 } }]);
    expect(
      projB.view.entities.find((e) => e.id === "r1")?.position.x,
    ).toBeCloseTo(0.5);
    expect(viewerB.getSeat(projB.view.seats[0].id)?.floorId).toBe("f1");

    projB.dispose();
    viewerB.destroy();
    edB.destroy();
  });

  it("handles Three venue & editor parallel instances, init failures, and repeated dispose()", () => {
    const docA = toVenueDocument(makePlan("3A"));
    const docB = toVenueDocument(makePlan("3B"));

    // Init failure in validate callback throws VenueError without leaving dangling state.
    expect(() =>
      createThreeVenue(docA, {
        validate: () => ["policy fail"],
      }),
    ).toThrow(/policy fail/);

    // Parallel Three venues + Three editors operate independently.
    const vA = createThreeVenue(docA);
    const vB = createThreeVenue(docB);
    const eA = createThreeEditor(sceneSnapshot(docA, 0));
    const eB = createThreeEditor(sceneSnapshot(docB, 0));

    vA.dispose();
    vA.dispose();
    expect(() => vA.patch([["r1", { color: "#112233" }]])).toThrow(/已释放/);
    // vB remains fully functional after vA is disposed.
    expect(() => vB.switchFloor("f1")).not.toThrow();

    eA.dispose();
    eA.dispose();
    eB.commit({
      documentId: docB.id,
      baseRevision: 0,
      edits: [
        { entityId: "st1", position: { x: 2, y: 0, z: -5 }, rotation: 0 },
      ],
    });
    expect(eB.view.geometryRevision).toBe(1);

    vB.dispose();
    eB.dispose();
  });

  it("rolls back failed registry updates, blocks re-entrant mutations, and supports repeated unsubscribe", () => {
    const reg = createEntityRegistry();
    const seen: string[] = [];
    let shouldReject = false;
    let tryReenter = false;

    const noopDraw = () => {};
    const off = reg.subscribe(() => {
      seen.push(reg.list().join(","));
      if (tryReenter) {
        reg.register("x-nested", { draw2D: noopDraw });
      }
      if (shouldReject) {
        throw new Error("subscriber rejected");
      }
    });

    reg.register("x-booth", { draw2D: noopDraw });
    expect(reg.list()).toEqual(["x-booth"]);
    expect(seen).toEqual(["x-booth"]);

    // Subscriber rejection rolls back the failed registration.
    shouldReject = true;
    expect(() => reg.register("x-bad", { draw2D: noopDraw })).toThrow(
      "subscriber rejected",
    );
    expect(reg.list()).toEqual(["x-booth"]);

    // Re-entrant register inside subscriber throws CONFLICT and rolls back.
    shouldReject = false;
    tryReenter = true;
    expect(() => reg.register("x-trigger", { draw2D: noopDraw })).toThrow(
      VenueError,
    );
    expect(reg.list()).toEqual(["x-booth"]);

    // Repeated unsubscribe is idempotent and stops further callbacks.
    tryReenter = false;
    const countBefore = seen.length;
    off();
    off();
    reg.unregister("x-booth");
    expect(reg.list()).toEqual([]);
    expect(seen.length).toBe(countBefore);
  });

  it("rejects invalid session and editor initialization cleanly", () => {
    const badPlan = { ...makePlan("bad"), bands: [] } as unknown as Plan;
    expect(() => createEditor(badPlan)).toThrow(VenueError);

    const doc = toVenueDocument(makePlan("ok"));
    expect(() =>
      createSceneSession(sceneSnapshot(doc, 0), { historyLimit: -1 }),
    ).toThrow(VenueError);

    // onListenerError isolates throwing change subscribers without breaking other listeners.
    const errors: unknown[] = [];
    const second = vi.fn();
    const ed = createEditor(makePlan("err"), {
      onListenerError: (e) => errors.push(e),
    });
    ed.on("change", () => {
      throw new Error("listener crash");
    });
    ed.on("change", second);
    ed.execute([{ op: "pose", blockId: "r1", value: { x: 5 } }]);
    expect(errors).toHaveLength(1);
    expect(second).toHaveBeenCalledTimes(1);
    ed.destroy();
  });
});
