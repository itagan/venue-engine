export {
  createMarkerStore,
  createMarkerSync,
  createSceneInteraction,
  diffMarkers,
  findSceneFocus,
  type MarkerRecord,
  type MarkerCellTest,
  type MarkerAnchor,
  type VenueMarker,
  type MarkerStyle,
  type MarkerOptions,
  type ProjectedMarker,
  type MarkerViewport,
  type SceneTarget,
  type SceneFocusPoint,
} from "@itagan/venue-model/markers";
export { openSceneCheckpoints } from "./checkpoints";
export {
  entityPolicy,
  createAssemblyIndex,
  toSpatialVolumes,
  checkEntitySightlines,
  type SpatialVolumeOptions,
  type AssemblyTarget,
  type AssemblyCollision,
  type AssemblyMove,
} from "./assembly";
import type { SceneSnapshot } from "./session";
export {
  sceneSnapshot,
  reviewSceneCommand,
  type SceneSessionPolicy,
  type SceneSnapshot,
  createSceneSession,
  createVisualFeed,
  type SceneCommand,
  type PoseEdit,
  type ObjectEdit,
  type ComponentEdit,
  type VisualBatch,
} from "./session";

import { VenueError as _VenueError } from "@itagan/venue-model/viewer";
import type {
  ReadView,
  VenueDocumentView,
  VenueSeat,
  SeatVisualState,
} from "@itagan/venue-model";
export type {
  SpatialPolicy,
  VenueGroup,
  VenueDocument,
  VenueSeat,
  VenueEntity,
  Position3,
  SeatVisualState,
  VenueRoomBounds,
  VenueSpatialFeature,
  VenueLayer,
  VenueUnderlay,
} from "@itagan/venue-model";
export {
  visibleEntities,
  CURRENT_SCHEMA_VERSION,
  migrateVenueDocument,
  validateVenueDocument,
  parseVenueDocument,
  type SceneIssue,
  createViewer,
  VenueError,
  isVenueError,
  type VenueErrorCode,
  isCustomEntityKind,
  isCustomParametricGenerator,
  isObjectLikeKind,
  isValidExtensionFields,
  isValidExtensionValue,
  isValidParametricSpec,
  querySeats,
  querySeatIds,
  type SeatQueryFilter,
} from "@itagan/venue-model/viewer";
export {
  MAX_PARAMETRIC_SEATS,
  rebuildEntityFromParametric,
  type ParametricSeatBuilder,
  type ParametricSeatDraft,
  type RebuildParametricOptions,
  type RebuildParametricResult,
} from "@itagan/venue-model/parametric";
export {
  diffVenueDocuments,
  type DiffVenueOptions,
  type SeatChangeField,
  type SeatDiffEntry,
  type EntityDiffEntry,
  type FloorChangeField,
  type FloorDiffEntry,
  type VenueDiffConflict,
  type VenueDocumentDiff,
} from "@itagan/venue-model/diff";
export type {
  EntityKind,
  BuiltinEntityKind,
  CustomEntityKind,
  ExtensionPrimitive,
  ExtensionValue,
  BuiltinParametricGenerator,
  CustomParametricGenerator,
  ParametricGenerator,
  ParametricSpec,
} from "@itagan/venue-model";
export {
  createSeatStateStore,
  type SeatStateStore,
  createSeatStateSync,
  createSeatOverlaySync,
  diffSeatStates,
  type SeatOverlay,
  type SeatOverlayIcon,
} from "@itagan/venue-model/seat-state";
export {
  createSceneSync,
  type GeometryInput,
  type GeometryChecks,
  type SceneSync,
  type SceneSyncTarget,
  type SceneSyncSnapshot,
  type SceneSyncPatch,
} from "@itagan/venue-model/scene-sync";

import { describeObject, polygonDraft, type ObjectTool } from "./drawing";
export type { ObjectTool };
export interface SceneExtension {
  tools?: readonly ObjectTool[];
  setup?: () => void | (() => void);
  key: string;
  validate?: (document: VenueDocumentView) => readonly string[];
  style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
  label?: (seat: ReadView<VenueSeat>) => string | undefined;
  dispose?: () => void;
}
export function createExtensions(plugins: readonly SceneExtension[]) {
  const list = [...plugins];
  if (
    new Set(list.map((p) => p.key)).size !== list.length ||
    list.some((p) => !p.key.trim())
  )
    throw new _VenueError("EXTENSION_INVALID", "扩展键无效或重复");
  const tools = new Map<string, ObjectTool>();
  for (const p of list)
    for (const tool of p.tools ?? []) {
      if (
        typeof tool.type !== "string" ||
        typeof tool.describe !== "function" ||
        !tool.type.trim() ||
        tools.has(tool.type) ||
        !Number.isSafeInteger(tool.version) ||
        tool.version < 1
      )
        throw new _VenueError("EXTENSION_INVALID", "绘制工具无效或重复");
      tools.set(tool.type, { ...tool, describe: tool.describe.bind(tool) });
    }
  const cleanups: (() => void)[] = [];
  let disposed = false;
  function active() {
    if (disposed) throw new _VenueError("DISPOSED", "扩展已释放");
    return list;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    tools.clear();
    list.length = 0;
    const errors: unknown[] = [];
    for (const fn of cleanups.splice(0).reverse())
      try {
        fn();
      } catch (e) {
        errors.push(e);
      }
    if (errors.length) throw new AggregateError(errors, "扩展清理失败");
  }
  try {
    for (const p of list) {
      if (p.dispose) cleanups.push(p.dispose.bind(p));
      const cleanup = p.setup?.();
      if (cleanup) cleanups.push(cleanup);
    }
  } catch (e) {
    try {
      dispose();
    } catch (error) {
      throw new AggregateError([e, error], "扩展初始化及清理失败", {
        cause: error,
      });
    }
    throw e;
  }
  return {
    begin(type: string) {
      active();
      const tool = tools.get(type);
      if (!tool) throw new _VenueError("INVALID_ARGUMENT", "未知绘制工具");
      return polygonDraft(tool, active);
    },
    validate(doc: VenueDocumentView) {
      const errors = active().flatMap((p) => p.validate?.(doc) ?? []);
      for (const e of doc.entities) {
        const ext = e.extension;
        if (!ext) continue;
        const tool = tools.get(ext.type);
        if (!tool || tool.version !== ext.version) {
          errors.push(e.id + " 对象类型或版本不匹配");
          continue;
        }
        try {
          describeObject(tool, ext.fields);
        } catch {
          errors.push(e.id + " 对象字段无效");
        }
      }
      return errors;
    },
    style: (id: string, state: Readonly<SeatVisualState>) =>
      active().reduce((s, p) => ({ ...s, ...p.style?.(id, s) }), state),
    label: (seat: ReadView<VenueSeat>) =>
      active().reduce<string | undefined>(
        (s, p) => p.label?.(seat) ?? s,
        undefined,
      ),
    dispose,
  };
}

import { sceneSnapshot as validatedSnapshot } from "./session";
/** Store confirmed geometry and group membership. Runtime state and history stay local. */
export function serializeScene(snapshot: SceneSnapshot) {
  return JSON.stringify({
    format: "venue-scene",
    version: 1,
    ...validatedSnapshot(snapshot.document, snapshot.geometryRevision),
  });
}
export function restoreScene(
  json: string,
  expected?: { documentId: string; minimumRevision?: number },
) {
  const value = JSON.parse(json);
  if (value?.format !== "venue-scene" || value.version !== 1)
    throw new _VenueError("SNAPSHOT_INVALID", "快照格式无效");
  const snapshot = validatedSnapshot(value.document, value.geometryRevision);
  if (
    expected &&
    (expected.documentId !== snapshot.document.id ||
      snapshot.geometryRevision < (expected.minimumRevision ?? 0))
  )
    throw new _VenueError("REVISION_MISMATCH", "快照身份或修订不匹配");
  return snapshot;
}

export {
  contactMode,
  isProtected,
  canStackOn,
  isPickable,
  blocksSight,
  separation,
  checkClearance,
  checkSightlines,
  type Solid,
  type ContactMode,
  type ClearanceIssue,
  type SightlinePoint,
  type Sightline,
  type SpatialVolume,
  type OcclusionIssue,
} from "./space";
export type { ReadView, VenueDocumentView } from "@itagan/venue-model";
export {
  projectFloorOverview,
  type FloorOverviewOptions,
  type FloorOverviewItem,
} from "./floor-overview";
