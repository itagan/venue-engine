// Compiled from a clean install with no workspace aliases.
import { toVenueDocument, type Plan } from "@itagan/venue-engine";
import { createEditor } from "@itagan/venue-engine/core";
import { createScene } from "@itagan/venue-engine/editor";
import { createPixiViewer } from "@itagan/venue-engine/viewer";
import { createEntityRegistry } from "@itagan/venue-engine/profiles";
import { type Point as PointXY } from "@itagan/venue-engine/geometry";
import { mountObjectEditor } from "@itagan/venue-engine/objects";
import { seats } from "@itagan/venue-engine/layout";
import {
  selectionBounds,
  resolveEditorShortcut,
} from "@itagan/venue-engine/interaction";
import { createSceneSync } from "@itagan/venue-engine/scene";
import {
  footprintBounds,
  type Point as PointXZ,
} from "@itagan/venue-engine/space";
import { findRoute } from "@itagan/venue-engine/routing";
import { solveAllocation } from "@itagan/venue-seating";
import { createThreeVenue } from "@itagan/venue-three";
declare const plan: Plan;
const doc = toVenueDocument(plan);
createScene(createEditor(plan));
createPixiViewer(doc);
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
declare const request: Parameters<typeof solveAllocation>[0];
solveAllocation(request);
