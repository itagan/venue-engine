import { describe, expect, it } from "vitest";
import { BoxGeometry, InstancedMesh, MeshBasicMaterial } from "three";
import {
  block,
  syncVenueDocumentFromPlan,
  toVenueDocument,
  type Plan,
} from "@itagan/venue-model";
import { createEditor } from "../../packages/venue-core/src/editor";
import { createInteraction } from "../../packages/venue-interaction/src/editor";
import { createEntityRegistry } from "../../packages/venue-renderer/src/entity-registry";
import { computeOverviewSize } from "../../packages/venue-renderer/src/overview";
import { projectDocument } from "../../packages/venue-renderer/src/project";
import { createLocalVenueAliases } from "../../scripts/local-aliases.mjs";
import {
  createThreeEditor,
  createThreeVenue,
} from "../../packages/venue-three/src/index";

function makeMultiFloorPlan(): Plan {
  return {
    id: "v020-plan",
    name: "Multi Floor Arena",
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
          block("rows", "A", 0, 0, "std", { rows: 2, cols: 3 }),
          block("rows", "B", 200, 0, "vip", { rows: 2, cols: 2 }),
        ],
      },
      {
        id: "f2",
        name: "Floor 2",
        elevation: 5,
        blocks: [
          block("rows", "C", 0, 0, "std", { rows: 1, cols: 2 }),
          block("stage", "StageF2", 100, 0, "std", { w: 120, h: 60 }),
        ],
      },
    ],
  };
}

describe("0.20 incremental document sync, entity registry, lazy 3D floors, and transactional interaction", () => {
  it("syncVenueDocumentFromPlan reuses unchanged entity/seat references and updates dirty blocks", () => {
    const plan = makeMultiFloorPlan();
    const doc1 = toVenueDocument(plan);
    const blockA = plan.areas[0].blocks[0];
    const blockB = plan.areas[0].blocks[1];
    const origEntityB = doc1.entities.find((e) => e.id === blockB.id)!;
    const origSeatsB = doc1.seats.filter((s) => s.entityId === blockB.id);

    blockA.x += 40;
    const doc2 = syncVenueDocumentFromPlan(doc1, plan, {
      documentId: plan.id,
      baseRevision: 0,
      revision: 1,
      blockIds: [blockA.id],
    });

    expect(
      doc2.entities.find((e) => e.id === blockA.id)!.position.x,
    ).toBeCloseTo(blockA.x * plan.metersPerUnit);
    expect(doc2.entities.find((e) => e.id === blockB.id)).toBe(origEntityB);
    expect(doc2.seats.filter((s) => s.entityId === blockB.id)).toEqual(
      origSeatsB,
    );
    expect(doc2.seats.filter((s) => s.entityId === blockB.id)[0]).toBe(
      origSeatsB[0],
    );
  });

  it("syncVenueDocumentFromPlan recomputes sibling fan appearance.joined when an adjacent fan changes", () => {
    const ed = createEditor({
      id: "fan-plan",
      name: "Fan Arena",
      version: 1,
      metersPerUnit: 0.05,
      bands: [{ id: "std", name: "Standard", color: "#3b82f6" }],
      areas: [{ id: "f1", name: "Floor 1", elevation: 0, blocks: [] }],
    });
    const fan1Id = ed.createFanSection({
      rows: 2,
      firstRowSeats: 4,
      angle: 60,
      x: 0,
      y: 0,
    });
    ed.appendFan(1, 0);
    const plan = ed.exportPlan();
    const doc1 = toVenueDocument(plan);
    expect(doc1.entities.find((e) => e.id === fan1Id)?.appearance?.joined).toBe(
      true,
    );

    // Remove the second fan block while only reporting the removed block ID as changed.
    const removedId = plan.areas[0].blocks[1].id;
    plan.areas[0].blocks.splice(1, 1);
    const doc2 = syncVenueDocumentFromPlan(doc1, plan, [removedId]);
    expect(doc2.entities.find((e) => e.id === fan1Id)?.appearance?.joined).toBe(
      false,
    );
  });

  it("createEntityRegistry registers, lists, unregisters, validates, and wires defaultPickable into projectDocument", () => {
    const reg = createEntityRegistry();
    reg.register("stage", { defaultPickable: false });
    reg.register("x-kiosk", {
      defaultPickable: true,
      metadata: { category: "service" },
    });
    expect(reg.has("x-kiosk")).toBe(true);
    expect(reg.list()).toEqual(["stage", "x-kiosk"]);
    expect(reg.get("x-kiosk")?.defaultPickable).toBe(true);

    const doc = toVenueDocument(makeMultiFloorPlan());
    const projected = projectDocument(doc, reg);
    const f2Shapes = projected.floors.get("f2")!;
    const stageShape = f2Shapes.find((s) => s.b.kind === "stage")!;
    expect(stageShape.b.pickable).toBe(false);

    // Explicit entity.spatial.pickable overrides registry defaultPickable.
    const stageEntity = doc.entities.find((e) => e.kind === "stage")!;
    stageEntity.spatial = { pickable: true };
    const projectedOverride = projectDocument(doc, reg);
    const stageOverride = projectedOverride.floors
      .get("f2")!
      .find((s) => s.b.kind === "stage")!;
    expect(stageOverride.b.pickable).toBe(true);

    expect(reg.unregister("x-kiosk")).toBe(true);
    expect(reg.has("x-kiosk")).toBe(false);
    expect(() => reg.register("  ", {})).toThrow();
  });

  it("validates entity capabilities before publication and rolls back a rejected update", () => {
    const kind = "x-fixture";
    const registry = createEntityRegistry({ [kind]: { version: 1 } });
    const seen: number[] = [];
    registry.subscribe(() => seen.push(registry.get(kind)!.version!));
    for (const invalid of [
      { validate: false },
      { draw2D: "drawing" },
      { defaultPickable: 1 },
    ]) {
      expect(() => registry.register(kind, invalid as never)).toThrow(
        expect.objectContaining({ code: "INVALID_ARGUMENT" }),
      );
    }
    expect(seen).toEqual([]);
    const stop = registry.subscribe(() => {
      if (registry.get(kind)?.version === 2)
        throw Error("incompatible fixture");
    });
    expect(() => registry.register(kind, { version: 2 })).toThrow(
      "incompatible fixture",
    );
    expect(seen).toEqual([2, 1]);
    expect(registry.get(kind)?.version).toBe(1);
    stop();
    registry.register(kind, { version: 2 });
    expect(seen).toEqual([2, 1, 2]);
  });

  it("createThreeVenue supports lazyFloors, deferred patch colors, and entityGeometry/entityMaterial hooks", () => {
    const doc = toVenueDocument(makeMultiFloorPlan());
    const f2Seat = doc.seats.find((s) => s.floorId === "f2")!;
    const customGeo = new BoxGeometry(2, 2, 2);
    const customMat = new MeshBasicMaterial({ color: "#123456" });
    const scene = createThreeVenue(doc, {
      lazyFloors: true,
      initialFloor: "f1",
      entityGeometry: (e) => (e.kind === "stage" ? customGeo : undefined),
      entityMaterial: (e) => (e.kind === "stage" ? customMat : undefined),
    });

    const f1Group = scene.group.children.find((c) => c.name === "f1")!;
    const f2Group = scene.group.children.find((c) => c.name === "f2")!;
    expect(f1Group.children.length).toBeGreaterThan(0);
    expect(f2Group.children.length).toBe(0);

    // Patching a seat on an unbuilt floor buffers the color until switchFloor builds it.
    scene.patch([[f2Seat.id, { color: "#ff0000" }]]);
    scene.switchFloor("f2");
    expect(f2Group.children.length).toBeGreaterThan(0);
    expect(f2Group.visible).toBe(true);
    expect(f1Group.visible).toBe(false);

    const stageMesh = f2Group.children.find(
      (child) =>
        child instanceof InstancedMesh &&
        child.geometry === customGeo &&
        child.material === customMat,
    );
    expect(stageMesh).toBeDefined();

    scene.dispose();
    customGeo.dispose();
    customMat.dispose();
  });

  it("createThreeEditor with lazyFloors syncs unbuilt floor poses before switchFloor", () => {
    const doc = toVenueDocument(makeMultiFloorPlan());
    const stageF2 = doc.entities.find(
      (e) => e.floorId === "f2" && e.kind === "stage",
    )!;
    const origX = stageF2.position.x;
    const editor = createThreeEditor(
      { document: doc, geometryRevision: 1 },
      { lazyFloors: true, initialFloor: "f1" },
    );
    // Move stage on unbuilt floor f2 while still viewing f1.
    editor.commit({
      documentId: doc.id,
      baseRevision: 1,
      edits: [
        {
          entityId: stageF2.id,
          rotation: stageF2.rotation,
          position: { ...stageF2.position, x: origX + 12 },
        },
      ],
    });
    editor.switchFloor("f2");
    const f2Group = editor.group.getObjectByName("f2")!;
    const stageMesh = f2Group.children.find(
      (child) => child instanceof InstancedMesh && child.count === 1,
    ) as InstancedMesh | undefined;
    expect(stageMesh).toBeDefined();
    const pos = editor.focus(stageF2.id);
    expect(pos?.x).toBeCloseTo(origX + 12);
    // Verify the built InstancedMesh matrix also received the synced position.
    const mat = stageMesh!.instanceMatrix.array;
    expect(mat[12]).toBeCloseTo(origX + 12);
    editor.dispose();
  });

  it("createInteraction drives edits through beginTransaction and rolls back cleanly on cancel", () => {
    const ed = createEditor(makeMultiFloorPlan());
    const b0 = ed.area.value.blocks[0];
    const startX = b0.x;
    const interaction = createInteraction(ed, {
      worldAt: (e) => ({ x: e.clientX, y: e.clientY }),
      screenAt: (x, y) => ({ x, y }),
      scale: () => 1,
      origin: () => ({ x: 0, y: 0 }),
      pan: () => {},
      capture: () => {},
      release: () => {},
      hint: () => {},
      redraw: () => {},
    });

    // Click & drag first block then cancel -> transaction rolls back cleanly.
    interaction.down({
      clientX: b0.x,
      clientY: b0.y,
      button: 0,
      pointerId: 1,
      shiftKey: false,
      altKey: false,
    });
    interaction.move({
      clientX: b0.x + 50,
      clientY: b0.y,
      button: 0,
      pointerId: 1,
      shiftKey: false,
      altKey: false,
    });
    interaction.cancel();
    expect(ed.area.value.blocks[0].x).toBe(startX);
    expect(b0.x).toBe(startX);
    expect(ed.past.value.length).toBe(0);
  });

  it("createInteraction seatMove cancel restores both area.value.blocks and original block reference overrides", () => {
    const plan: Plan = {
      id: "seat-move-plan",
      name: "Seat Move",
      version: 1,
      metersPerUnit: 0.05,
      bands: [{ id: "0", name: "Default", color: "#3b82f6" }],
      areas: [{ id: "f1", name: "Floor 1", elevation: 0, blocks: [] }],
    };
    const ed = createEditor(plan);
    const input = block("rows", "A", 0, 0, "0", {
      cols: 3,
      rotation: 90,
      mirrored: true,
    });
    ed.add(input);
    const a = ed.area.value.blocks[0];
    ed.choose("seat");
    ed.seatMove.value = true;
    const seat = ed.shapes.value[0].list[1];
    ed.select([seat.id]);
    const origin = { x: seat.y, y: seat.x };
    const interaction = createInteraction(ed, {
      worldAt: (e) => ({ x: e.clientX, y: e.clientY }),
      screenAt: (x, y) => ({ x, y }),
      scale: () => 1,
      origin: () => ({ x: 0, y: 0 }),
      pan: () => {},
      capture: () => {},
      release: () => {},
      hint: () => {},
      redraw: () => {},
    });
    // Use actual world coordinate of the seat to guarantee hit-test hits the seat.
    const seatWorld = {
      x: a.x - seat.y,
      y: a.y + seat.x,
    };
    void origin;
    interaction.down({
      clientX: seatWorld.x,
      clientY: seatWorld.y,
      button: 0,
      pointerId: 1,
      shiftKey: false,
      altKey: false,
    });
    expect(interaction.drag?.mode).toBe("seatMove");
    interaction.move({
      clientX: seatWorld.x + 36,
      clientY: seatWorld.y + 34,
      button: 0,
      pointerId: 1,
      shiftKey: false,
      altKey: false,
    });
    expect(Object.keys(a.overrides).length).toBeGreaterThan(0);
    expect(input.overrides).toEqual({});
    interaction.cancel();
    expect(ed.area.value.blocks[0].overrides).toEqual({});
    expect(a.overrides).toEqual({});
  });

  it("createEditor supports localized defaultBlockNames with neutral English fallback", () => {
    const ed = createEditor(makeMultiFloorPlan(), {
      defaultBlockNames: { rows: "座位排", standing: "站区", text: "   " },
    });
    const r1 = ed.make("rows", { x: 0, y: 0 });
    ed.add(r1);
    const r2 = ed.make("rows", { x: 10, y: 0 });
    const st = ed.make("standing", { x: 20, y: 0 });
    const tb = ed.make("table", { x: 30, y: 0 });
    const tx = ed.make("text", { x: 40, y: 0 });

    expect(r1.name).toBe("座位排 1");
    expect(r2.name).toBe("座位排 2");
    expect(st.name).toBe("站区 1");
    expect(tb.name).toBe("Table 1");
    expect(tx.name).toBe("Text 1");
  });

  it("computeOverviewSize caps compact overview pixel area for near-square venues while preserving wide venues", () => {
    const maxSide = 1024; // 4 MiB RGBA8 budget
    const nearSquare10k = computeOverviewSize(1600, 1230, maxSide, true);
    const nearSquareBytes = nearSquare10k.width * nearSquare10k.height * 4;
    expect(nearSquareBytes).toBeLessThanOrEqual(2.3 * 1024 * 1024);

    // Wide 60k venue already below compact pixel cap keeps full maxSide width
    const wide60k = computeOverviewSize(8000, 1850, maxSide, true);
    expect(wide60k.width).toBe(1024);
    expect(wide60k.width * wide60k.height * 4).toBeLessThan(1.1 * 1024 * 1024);

    // Non-compact mode uses full maxSide without the 55% compact area cap
    const quality = computeOverviewSize(1600, 1230, maxSide, false);
    expect(quality.width).toBe(1024);
    expect(quality.width * quality.height * 4).toBeGreaterThan(
      2.9 * 1024 * 1024,
    );
  });

  it("createLocalVenueAliases dynamically maps all public exports with subpaths before root", () => {
    const aliases = createLocalVenueAliases(".");
    const finds = aliases.map((a) => a.find);
    expect(finds).toContain("@itagan/venue-engine");
    expect(finds).toContain("@itagan/venue-engine/core");
    expect(finds).toContain("@itagan/venue-engine/profiles");
    expect(finds).toContain("@itagan/venue-seating");
    expect(finds).toContain("@itagan/venue-three");
    expect(finds.indexOf("@itagan/venue-engine/core")).toBeLessThan(
      finds.indexOf("@itagan/venue-engine"),
    );
  });
});

it("separates alignment, row join radius, start distance and drawing-unit cap", () => {
  function drag(
    snapping: Parameters<typeof createInteraction>[1]["snapping"],
    altKey = false,
    shiftKey = false,
    scale = 1,
  ) {
    const plan = makeMultiFloorPlan();
    const row = (x: number) =>
      block("rows", "A", x, 0, "0", {
        rows: 1,
        cols: 5,
        gap: 20,
        curve: 0,
        aisles: "",
      });
    plan.areas[0].blocks = [row(0), row(200)];
    for (const b of plan.areas[0].blocks) b.band = plan.bands[0].id;
    const ed = createEditor(plan);
    const input = createInteraction(ed, {
      snapping,
      worldAt: (e) => ({ x: e.clientX, y: e.clientY }),
      screenAt: (x, y) => ({ x, y }),
      scale: () => scale,
      origin: () => ({ x: 0, y: 0 }),
      pan() {},
      capture() {},
      release() {},
      hint() {},
      redraw() {},
    });
    const event = {
      clientX: 0,
      clientY: 0,
      button: 0,
      pointerId: 1,
      altKey,
      shiftKey,
    };
    input.down(event);
    input.move({ ...event, clientX: 90, clientY: 4 });
    const { x, y } = ed.area.value.blocks[0];
    input.cancel();
    return [x, y];
  }
  expect(drag(undefined)).toEqual([100, 0]);
  expect(drag({ joinPx: 0 })).toEqual([90, 0]);
  expect(drag({ joinMaxUnits: 5, alignPx: 0 })).toEqual([90, 4]);
  expect(drag({ joinStartPx: 100 })).toEqual([90, 0]);
  expect(drag({}, true)).toEqual([90, 4]);
  expect(drag({}, false, true)).toEqual([90, 0]);
  expect(drag({}, false, false, 2)).toEqual([90, 4]);
  expect(() => drag({ joinPx: NaN })).toThrow();
});
