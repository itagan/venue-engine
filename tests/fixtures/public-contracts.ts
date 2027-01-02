// Compiled from a clean install with no workspace aliases.
import {
  getSeatPitchStats,
  type SeatPitchStats,
  toVenueDocument,
  type Plan,
} from "@itagan/venue-engine";
import {
  createEditor,
  featurePolygon,
  createFeatureTool,
} from "@itagan/venue-engine/core";
import {
  createScene,
  VenueEditor,
  type ViewerRenderHooks,
} from "@itagan/venue-engine/editor";
import {
  createPixiViewer,
  type ViewerRenderDiagnostics,
} from "@itagan/venue-engine/viewer";
import {
  type ProjectedRowRailItem,
  type ViewerRenderDiagnostics as ProfileDiagnostics,
  type ViewerLodOptions,
  type ProjectedText,
  type SceneViewerOptions,
  createSceneViewer,
  createEntityRegistry,
} from "@itagan/venue-engine/profiles";
import { type PointXY } from "@itagan/venue-engine/geometry";
import { mountObjectEditor } from "@itagan/venue-engine/objects";
import { seats } from "@itagan/venue-engine/layout";
import {
  selectionBounds,
  resolveEditorShortcut,
} from "@itagan/venue-engine/interaction";
import { createSceneSync } from "@itagan/venue-engine/scene";
import { footprintBounds, type PointXZ } from "@itagan/venue-engine/space";
import { findRoute } from "@itagan/venue-engine/routing";
import { solveAllocation } from "@itagan/venue-seating";
import { createThreeEditor, createThreeVenue } from "@itagan/venue-three";
declare const plan: Plan;
const doc = toVenueDocument(plan);
const spacing: SeatPitchStats | undefined = getSeatPitchStats(doc, {
  floorId: "f",
});
void spacing;
const editor = createEditor(plan);
editor.execute([{ op: "lock", blockId: "b", value: true }], editor.editBase);
editor.execute([{ op: "block", blockId: "b", value: { name: "Stage" } }]);
void editor.getBlock("b")?.name;
editor.isLocked("b");
editor.selectAll();
// @ts-expect-error Lock commands require a boolean, even for imported geometry.
editor.execute([{ op: "lock", blockId: "b", value: 1 }]);
const scene = createScene(editor);
scene.toolkit.register(
  "move-feature",
  createFeatureTool(editor, { mode: "move", id: "f" }),
);
editor.setFeature("f", {
  role: "zone",
  name: "Zone",
  floorId: "a",
  position: { x: 1, y: 0, z: 1 },
  rotation: 0,
  width: 1,
  depth: 2,
  style: { dashPx: 6, gapPx: 3, dashed: true },
});

const polygon = featurePolygon([
  { x: 0, z: 0 },
  { x: 1, z: 0 },
  { x: 0, z: 1 },
]);
if (polygon)
  editor.setFeature("poly", {
    ...polygon,
    role: "zone",
    floorId: "a",
    name: "P",
    showLabel: false,
    style: { fillAlpha: 0 },
  });
scene.toolkit.register(
  "vertex",
  createFeatureTool(editor, { mode: "vertex", id: "poly" }),
);

const renderSample: ViewerRenderDiagnostics | undefined = createPixiViewer(
  doc,
  {
    theme: { showTableLabels: false },
    diagnostics: true,
    lod: { seatLabelPitch: { showPx: 20, hidePx: 16 } },
  },
).getRenderDiagnostics();
void renderSample?.detailMode;
const lod: ViewerLodOptions = { seatLabelPitch: { showPx: 26 } };
const labels = {
  theme: {
    text: { section: { mode: "external" }, seatNumber: { rotation: "seat" } },
  },
  formatText: ({ role, defaultText }) =>
    role === "companion" ? "伴" : defaultText,
} satisfies SceneViewerOptions;
const profiled = createSceneViewer(doc, { lod, ...labels });
for (const surface of [
  profiled,
  createPixiViewer(doc, labels),
  createScene(createEditor(plan), labels),
]) {
  const fixed = surface.registerLayer("fixed", {
    space: "screen",
    draw(layer, frame) {
      layer.x = frame.width - 20;
    },
  });
  surface.registerLayer("plan", {
    draw(layer, frame) {
      layer.x = frame.toDraw(1, 0).x;
    },
  });
  surface.setLayerVisible("fixed", false);
  fixed.dispose();
  const stop = surface.onTextChange(() => {
    const items: readonly ProjectedText[] = surface.projectTextLabels({
      roles: ["section"],
    }).items;
    void items;
  });
  surface.invalidateText({ seatIds: ["s"] });
  stop();
}
const rail: readonly ProjectedRowRailItem[] = profiled.projectRowRail();
const diag: ProfileDiagnostics | undefined = profiled.getRenderDiagnostics();
void rail;
void diag;
createThreeVenue(doc);
createEntityRegistry();
seats(plan.areas[0].blocks[0]);
resolveEditorShortcut({ key: "Escape" });
selectionBounds([]);
const xy: PointXY = { x: 0, y: 1 };
const xz: PointXZ = { x: xy.x, z: xy.y };
footprintBounds([xz]);
// @ts-expect-error The caller must choose the mapping from XY to XZ.
footprintBounds([xy]);
// @ts-expect-error A plan must be projected first.
createThreeVenue(plan);
declare const host: HTMLElement;
declare const objects: Parameters<typeof mountObjectEditor>[1];
declare const options: Parameters<typeof mountObjectEditor>[2];
mountObjectEditor(host, objects, options);
declare const route: Parameters<typeof findRoute>[1];
findRoute(doc, route, route);
declare const target: Parameters<typeof createSceneSync>[0];
createSceneSync(target).snapshot();
createSceneSync({
  ...target,
  strictGeometry: true,
  replaceGeometry(document) {
    void document;
  },
}).update(
  { seatStates: new Map() },
  { draftId: "open-1", document: doc, geometryRevision: 1, previewSequence: 0 },
);
declare const request: Parameters<typeof solveAllocation>[0];
solveAllocation(request);
// @ts-expect-error Removed in 0.41 after migration in 0.40.
import { type Point as oldGeometryPoint } from "@itagan/venue-engine/geometry";
// @ts-expect-error Removed in 0.41 after migration in 0.40.
import { type Point as oldSpacePoint } from "@itagan/venue-engine/space";
// @ts-expect-error Removed in 0.41 after migration in 0.40.
import { bounds as oldSpaceBounds } from "@itagan/venue-engine/space";
// @ts-expect-error Removed in 0.41 after migration in 0.40.
import { bounds as oldCoreBounds } from "@itagan/venue-engine/core";
// @ts-expect-error Removed in 0.41 after migration in 0.40.
import { editorCommand as oldCoreEditorCommand } from "@itagan/venue-engine/core";
// @ts-expect-error Removed in 0.41 after migration in 0.40.
import { bounds as oldInteractionBounds } from "@itagan/venue-engine/interaction";
// @ts-expect-error Removed in 0.41 after migration in 0.40.
import { editorCommand as oldInteractionEditorCommand } from "@itagan/venue-engine/interaction";
// @ts-expect-error Removed in 0.41 after migration in 0.40.
import { createSceneSync as oldProfilesCreateSceneSync } from "@itagan/venue-engine/profiles";
// @ts-expect-error drawing XY coordinates need an explicit conversion to world XZ
featurePolygon([xy]);
// @ts-expect-error minScale sets a lower bound
profiled.focusSeat("id", { targetScale: 2 });
// @ts-expect-error maxScale is not a focus option
profiled.focusSeat("id", { maxScale: 2 });

const seatHooks: ViewerRenderHooks = {
  drawEntity({ entity, holes, graphics }) {
    // @ts-expect-error borrowed part
    entity.parts?.pop();
    // @ts-expect-error borrowed point
    holes![0][0].x = 1;
    graphics.clear();
  },
  drawSeat({ graphics, seat }) {
    graphics.circle(seat.x, seat.y, 5);
    return true;
  },
  drawSeatCanvas({ ctx, seat }) {
    ctx.fillRect(seat.x, seat.y, 8, 8);
    return true;
  },
  drawSelection({ selected }) {
    return selected;
  },
};
createScene(editor, { renderHooks: seatHooks });
const ve = new VenueEditor({
  data: plan,
  container: document.createElement("div"),
  renderHooks: seatHooks,
});
ve.isBlockLocked("b");
ve.selectAll();
void ve.pickTarget({
  pointerId: 1,
  clientX: 0,
  clientY: 0,
  button: 0,
  shiftKey: false,
  altKey: false,
})?.locked;
createSceneViewer(doc, {
  renderHooks: seatHooks,
  theme: { seat: { selection: { mode: "fill", fill: "#10b981" } } },
});

import { querySeats, createViewer } from "@itagan/venue-engine";
import {
  visibleEntities,
  createAssemblyIndex,
  toSpatialVolumes,
  validateVenueDocument,
  createSceneSession,
  sceneSnapshot,
  projectFloorOverview,
} from "@itagan/venue-engine/scene";
import {
  createEditorProjection,
  createPlanProjection,
} from "@itagan/venue-engine/core";
export function readContracts(source: Plan) {
  const projection = createPlanProjection(source);
  const session = createSceneSession(sceneSnapshot(projection.document, 0), {
    validate(next) {
      // @ts-expect-error validated candidate has already been frozen
      next.entities[0].position.x = 10;
      return [];
    },
  });
  projection.replace(projection.view, []);
  getSeatPitchStats(projection.view);
  visibleEntities(doc)[0].position.x = 1;
  // @ts-expect-error layer filtering preserves readonly entities
  visibleEntities(projection.view)[0].position.x = 1;
  const three = createThreeEditor(session.snapshot);
  // @ts-expect-error three mirrors session history without writable controls
  three.hasRedo = false;
  createAssemblyIndex(three.view);
  three.dispose();
  createAssemblyIndex(session.view);
  validateVenueDocument(projection.view);
  toSpatialVolumes(projection.view.entities, {
    label(entity) {
      // @ts-expect-error label formatters borrow nested positions
      entity.position.z = 2;
      return entity.id;
    },
  });
  // @ts-expect-error stack state is queried, not assigned
  session.hasUndo = true;
  const viewer = createViewer(projection.view);
  // @ts-expect-error nested snapshot position
  session.view.document.entities[0].position.x = 3;
  // @ts-expect-error nested array
  projection.view.entities[0].holes?.pop();
  // @ts-expect-error frozen seat
  viewer.getSeat("id")!.position.x = 1;
  // @ts-expect-error read query preserves the view
  querySeats(session.view.document)[0].position.z = 2;
  querySeats(projection.view, {
    predicate(seat) {
      // @ts-expect-error predicate receives readonly seat from view
      seat.position.x = 1;
      return true;
    },
  });
  // @ts-expect-error nested seat position on session view
  session.view.document.seats[0].position.x = 1;
  // @ts-expect-error nested feature outline on session view
  session.view.document.features![0].outline![0].x = 1;
  const edProj = createEditorProjection(createEditor(source));
  // @ts-expect-error editor projection view is deeply readonly
  edProj.view.entities[0].position.x = 1;
  edProj.dispose();
  projectFloorOverview(session.view.document, { floorId: "f" });
  const ed = createEditor(source);
  // @ts-expect-error private history
  ed.past.value.pop();
  // @ts-expect-error private redo history
  ed.future.value.pop();
  // @ts-expect-error editBase is a frozen revision token
  ed.editBase.revision = 1;
  // @ts-expect-error save point token is readonly
  ed.captureSavePoint().snapshot = "";
  viewer.destroy();
}

// @ts-expect-error selection is changed through select()
editor.ids.value.pop();
// @ts-expect-error derived membership must stay consistent with ids
editor.chosen.value.clear();
