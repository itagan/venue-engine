// Compiled from a clean install with no workspace aliases.
import { toVenueDocument, type Plan } from "@itagan/venue-engine";
import { createEditor } from "@itagan/venue-engine/core";
import { createScene } from "@itagan/venue-engine/editor";
import {
  createPixiViewer,
  type ViewerRenderDiagnostics,
} from "@itagan/venue-engine/viewer";
import {
  type ProjectedRowRailItem,
  type ViewerRenderDiagnostics as ProfileDiagnostics,
  type ViewerLodOptions,
  createSceneViewer,
  createEntityRegistry,
  createSceneSync as legacySceneSync,
} from "@itagan/venue-engine/profiles";
import {
  type PointXY,
  type Point as LegacyXY,
} from "@itagan/venue-engine/geometry";
import { mountObjectEditor } from "@itagan/venue-engine/objects";
import { seats } from "@itagan/venue-engine/layout";
import {
  bounds as legacySelectionBounds,
  editorCommand,
  selectionBounds,
  resolveEditorShortcut,
} from "@itagan/venue-engine/interaction";
import { createSceneSync } from "@itagan/venue-engine/scene";
import {
  bounds as legacyFootprintBounds,
  footprintBounds,
  type PointXZ,
  type Point as LegacyXZ,
} from "@itagan/venue-engine/space";
import { findRoute } from "@itagan/venue-engine/routing";
import { solveAllocation } from "@itagan/venue-seating";
import { createThreeVenue } from "@itagan/venue-three";
declare const plan: Plan;
const doc = toVenueDocument(plan);
createScene(createEditor(plan));
const renderSample: ViewerRenderDiagnostics | undefined = createPixiViewer(
  doc,
  {
    diagnostics: true,
    lod: { seatLabelPitch: { showPx: 20, hidePx: 16 } },
  },
).getRenderDiagnostics();
void renderSample?.detailMode;
const lod: ViewerLodOptions = { seatLabelPitch: { showPx: 26 } };
const profiled = createSceneViewer(doc, { lod });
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
legacyFootprintBounds([xz]);
legacySelectionBounds([]);
editorCommand({ key: "Escape" });
const oldXY: LegacyXY = xy;
const oldXZ: LegacyXZ = xz;
const newXY: PointXY = oldXY;
const newXZ: PointXZ = oldXZ;
footprintBounds([newXZ]);
// @ts-expect-error XZ is required, even when the point comes from the legacy XY alias.
footprintBounds([newXY]);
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
const compatibleSync: typeof createSceneSync = legacySceneSync;
compatibleSync(target).snapshot();
declare const request: Parameters<typeof solveAllocation>[0];
solveAllocation(request);
