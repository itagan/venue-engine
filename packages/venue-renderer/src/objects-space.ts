import {
  align,
  selectionBounds,
  constrainFeature,
  drawFeature,
  featureAt,
  type EditObject,
  type SpaceItem,
} from "@itagan/venue-interaction";
import type { DraftTools, Markup } from "./drafting";

export interface SpaceDragState {
  pointer: number;
  start: { x: number; y: number };
  item?: SpaceItem;
  tools: DraftTools;
  targets: ReturnType<typeof selectionBounds>[];
}

export interface ObjectSpaceDeps {
  getTools: () => DraftTools | undefined;
  getObjects: () => readonly EditObject[];
  getReferences: () => readonly EditObject[];
  getScale: () => number;
  getZoom: () => number;
  getMarks: () => Markup;
  setMarks: (next: Markup) => void;
  getSpace: () => SpaceDragState | undefined;
  setSpace: (next: SpaceDragState | undefined) => void;
  getDraftMeta: () => { draftId: string; revision: number };
  isEnabled: () => boolean;
  isSnap: () => boolean;
  metres: (e: MouseEvent) => { x: number; y: number };
  draw: () => void;
  cancel: () => void;
  onDraft?: (
    event:
      | {
          draftId: string;
          revision: number;
          type: "select";
          id: string;
        }
      | {
          draftId: string;
          revision: number;
          type: "move";
          id: string;
          rect: { x: number; z: number; width: number; depth: number };
        }
      | {
          draftId: string;
          revision: number;
          type: "draw" | "place";
          rect: { x: number; z: number; width: number; depth: number };
        },
  ) => void;
}

function targetBounds(o: EditObject) {
  return selectionBounds([{ b: o, w: o.w, h: o.h, cy: o.cy ?? 0 }]);
}

/**
 * Spatial feature drawing, placement, measurement, and snapping controller
 * extracted from `objects.ts`.
 */
export function createObjectSpaceController(deps: ObjectSpaceDeps) {
  function moveSpace(e: PointerEvent) {
    const p = deps.metres(e);
    const space = deps.getSpace();
    const tools = space?.tools ?? deps.getTools();
    if (!tools) return;
    const scale = deps.getScale();
    const zoom = deps.getZoom();
    const marks = deps.getMarks();

    if (tools.measure && marks.line && !marks.line.fixed) {
      marks.line.b = p;
    } else if (tools.preset) {
      deps.setMarks({
        rect: constrainFeature(tools.room, {
          ...tools.preset,
          x: p.x,
          z: p.y,
        }),
      });
    } else if (space) {
      const { start, item, targets } = space;
      if (tools.draw) {
        deps.setMarks({ rect: drawFeature(tools.room, start, p) });
      } else if (item) {
        const nextMarks: Markup = {};
        const delta = {
          x: (p.x - start.x) / scale,
          y: (p.y - start.y) / scale,
        };
        if (Math.hypot(delta.x, delta.y) * zoom >= 4) {
          const origin = {
            ...item,
            x: item.x / scale,
            y: item.z / scale,
            w: item.width / scale,
            h: item.depth / scale,
            rotation: 0,
          };
          if (deps.isSnap() && !e.altKey) {
            nextMarks.guides = align(
              targetBounds(origin),
              targets,
              delta,
              6 / zoom,
            ).guides;
          }
          const x = item.x + delta.x * scale;
          const z = item.z + delta.y * scale;
          nextMarks.rect = constrainFeature(tools.room, { ...item, x, z });
          if (
            nextMarks.rect &&
            Math.hypot(nextMarks.rect.x - x, nextMarks.rect.z - z) > 0.001
          ) {
            nextMarks.guides = [];
          }
        }
        deps.setMarks(nextMarks);
      }
    } else {
      return;
    }
    deps.draw();
  }

  function beginSpace(e: PointerEvent) {
    const tools = deps.getTools();
    if (!tools) return false;
    const start = deps.metres(e);
    const marks = deps.getMarks();
    if (tools.measure) {
      const prev = marks.line;
      deps.setMarks({
        line:
          prev && !prev.fixed
            ? { a: prev.a, b: start, fixed: true }
            : { a: start, b: start, fixed: false },
      });
      deps.draw();
      return true;
    }
    const scale = deps.getScale();
    const zoom = deps.getZoom();
    const item =
      !tools.locked && !tools.preset && !tools.draw
        ? featureAt(tools.features, start, (5 * scale) / zoom)
        : undefined;
    if (!item && !tools.draw && !tools.preset) return false;
    deps.setSpace({
      pointer: e.pointerId,
      start,
      item,
      tools,
      targets: item
        ? [...deps.getObjects(), ...deps.getReferences()]
            .filter((o) => o.id !== item.id)
            .map(targetBounds)
        : [],
    });
    moveSpace(e);
    return true;
  }

  function endSpace(e: PointerEvent) {
    const space = deps.getSpace();
    if (!space) return;
    moveSpace(e);
    const { item, tools } = space;
    const { rect } = deps.getMarks();
    const { draftId, revision } = deps.getDraftMeta();
    deps.cancel();
    if (!deps.isEnabled()) return;
    if (item) {
      if (rect && (rect.x !== item.x || rect.z !== item.z)) {
        deps.onDraft?.({
          draftId,
          revision,
          type: "move",
          id: item.id,
          rect,
        });
      } else {
        deps.onDraft?.({ draftId, revision, type: "select", id: item.id });
      }
    } else if (rect) {
      deps.onDraft?.({
        draftId,
        revision,
        type: tools.draw ? "draw" : "place",
        rect,
      });
    }
  }

  return { beginSpace, moveSpace, endSpace };
}

/**
 * Restore objects that left the drag preview and apply delta/rotation to active ones.
 * Returns whether the moved membership set changed (invalidating compact overview cache).
 */
export function syncPreviewTransforms(
  projected: Map<string, { x: number; y: number; rotation: number }>,
  byId: Map<string, { x: number; y: number; rotation: number }>,
  previous: Set<string>,
  moved: Set<string>,
  change: { delta: { x: number; y: number }; degrees: number } | undefined,
): boolean {
  let membershipChanged = moved.size !== previous.size;
  for (const id of previous) {
    if (moved.has(id)) continue;
    membershipChanged = true;
    const b = projected.get(id)!;
    const base = byId.get(id)!;
    b.x = base.x;
    b.y = base.y;
    b.rotation = base.rotation;
  }
  if (change) {
    for (const id of moved) {
      const b = projected.get(id)!;
      const base = byId.get(id)!;
      b.x = base.x + change.delta.x;
      b.y = base.y + change.delta.y;
      b.rotation = base.rotation + change.degrees;
    }
  }
  return membershipChanged;
}
