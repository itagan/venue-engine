import { immutable } from "@itagan/venue-model";
import type { ReadView } from "@itagan/venue-model";
import type {
  Position3,
  VenueEntity,
  VenueSeat,
  SeatVisualState,
} from "@itagan/venue-model";
import {
  validateVenueDocument,
  VenueError,
  isObjectLikeKind,
} from "@itagan/venue-model/viewer";
import { polygonBounds } from "@itagan/venue-geometry";
import type { VenueDocument } from "@itagan/venue-model";
export interface SceneSnapshot {
  readonly document: VenueDocument;
  readonly geometryRevision: number;
  readonly change?: Readonly<{
    documentId: string;
    baseRevision: number;
    revision: number;
    source: "commit" | "undo" | "redo";
    entityIds: readonly string[];
    seatIds: readonly string[];
    floorIds: readonly string[];
    domains: readonly string[];
    full: boolean;
  }>;
}
export function sceneSnapshot(
  input: unknown,
  geometryRevision: number,
): SceneSnapshot {
  if (!Number.isSafeInteger(geometryRevision) || geometryRevision < 0)
    throw new VenueError("INVALID_ARGUMENT", "场景修订无效", {
      geometryRevision,
    });
  const document = input as VenueDocument;
  const error = validateVenueDocument(document);
  if (error) throw new VenueError("INVALID_DOCUMENT", error);
  // 发布快照脱离草稿，稳定 ID 不依赖数组顺序。
  return immutable({ document: structuredClone(document), geometryRevision });
}

export interface PoseEdit {
  entityId: string;
  position: Position3;
  rotation: number;
}
export type ObjectEdit =
  | { op: "add" | "replace"; entity: VenueEntity }
  | { op: "remove"; entityId: string };
export type ComponentEdit =
  | { kind: "seat"; seatId: string; position: Position3; rotation: number }
  | {
      kind: "part";
      entityId: string;
      partId: string;
      x: number;
      z: number;
      width?: number;
      depth?: number;
      height?: number;
    };
export interface SceneCommand {
  groups?: VenueDocument["groups"];
  components?: readonly ComponentEdit[];
  documentId: string;
  baseRevision: number;
  edits?: readonly PoseEdit[];
  objects?: readonly ObjectEdit[];
}
type Delta = {
  grouping?: { value: VenueDocument["groups"] };
  parts?: { entityId: string; partId: string }[];
  structure?: { items: VenueEntity[]; ids: string[] };
  entities: Map<number, VenueEntity>;
  seats: Map<number, VenueSeat>;
};
export type SceneSessionPolicy = {
  lockedPart?: (entityId: string, partId: string) => boolean;
  locked?: (id: string) => boolean;
  /** Called after freezing. Existing explicitly typed document validators remain usable. */
  validate?(document: ReadView<VenueDocument>): readonly string[];
  historyLimit?: number;
};

/** 面向已展开空间文档。命令只写绝对世界位姿，座位和轮廓跟随所属实体。 */
export function createSceneSession(
  initial: SceneSnapshot,
  policy: SceneSessionPolicy = {},
) {
  let current = sceneSnapshot(initial.document, initial.geometryRevision);
  const limit = policy.historyLimit ?? 80;
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw new VenueError("INVALID_ARGUMENT", "历史上限无效", {
      historyLimit: limit,
    });
  const indexEntities = () =>
    new Map(current.document.entities.map((e, i) => [e.id, i]));
  let entities = indexEntities();
  const seatIndex = new Map<string, number>();
  const slots = new Map<string, number[]>();
  current.document.seats.forEach((s, i) => {
    seatIndex.set(s.id, i);
    if (!slots.has(s.entityId)) slots.set(s.entityId, []);
    slots.get(s.entityId)!.push(i);
  });
  const past: Delta[] = [],
    future: Delta[] = [];
  const empty = (): Delta => ({ entities: new Map(), seats: new Map() });
  function check(revision: number) {
    if (
      revision !== current.geometryRevision ||
      revision >= Number.MAX_SAFE_INTEGER
    )
      throw new VenueError("REVISION_MISMATCH", "几何修订不匹配", {
        baseRevision: revision,
        currentRevision: current.geometryRevision,
      });
  }
  function prepare(command: SceneCommand) {
    check(command.baseRevision);
    if (
      command.documentId !== current.document.id ||
      (command.groups === undefined &&
        !command.edits?.length &&
        !command.objects?.length &&
        !command.components?.length)
    )
      throw new VenueError("INVALID_ARGUMENT", "命令无效");
    const delta = empty();
    if (command.groups !== undefined)
      delta.grouping = { value: immutable(structuredClone(command.groups)) };
    for (const edit of command.edits ?? []) {
      const index = entities.get(edit.entityId);
      if (index === undefined || delta.entities.has(index))
        throw new VenueError("INVALID_ARGUMENT", "实体不存在或重复", {
          entityId: edit.entityId,
        });
      const e = current.document.entities[index];
      for (const part of e.appearance?.parts ?? [])
        if (part.id)
          (delta.parts ??= []).push({ entityId: e.id, partId: part.id });
      const { x, y, z } = edit.position;
      const angle = edit.rotation - e.rotation;
      if (![x, y, z, angle].every(Number.isFinite))
        throw new VenueError("INVALID_ARGUMENT", "位姿无效", {
          entityId: edit.entityId,
        });
      const cos = Math.cos((angle * Math.PI) / 180),
        sin = Math.sin((angle * Math.PI) / 180);
      const move = (p: Position3) => {
        const dx = p.x - e.position.x,
          dz = p.z - e.position.z;
        const target = {
          x: x + cos * dx - sin * dz,
          y: y + (p.y - e.position.y),
          z: z + sin * dx + cos * dz,
        };
        if (
          !Number.isFinite(target.x) ||
          !Number.isFinite(target.y) ||
          !Number.isFinite(target.z)
        )
          throw new VenueError("INVALID_ARGUMENT", "坐标溢出", {
            entityId: edit.entityId,
          });
        return target;
      };
      delta.entities.set(index, {
        ...e,
        position: { x, y, z },
        rotation: edit.rotation,
        ...(e.outline ? { outline: e.outline.map(move) } : {}),
        ...(e.holes ? { holes: e.holes.map((h) => h.map(move)) } : {}),
      });
      for (const i of slots.get(e.id) ?? []) {
        const seat = current.document.seats[i];
        const rotation = seat.rotation + angle;
        if (!Number.isFinite(rotation))
          throw new VenueError("INVALID_ARGUMENT", "角度溢出", {
            entityId: edit.entityId,
            seatId: seat.id,
          });
        delta.seats.set(i, {
          ...seat,
          position: move(seat.position),
          rotation,
        });
      }
    }
    const poses = new Set(delta.entities.keys());
    const seenParts = new Set<string>();
    for (const edit of command.components ?? []) {
      if (edit.kind === "seat") {
        const i = seatIndex.get(edit.seatId);
        if (i === undefined || delta.seats.has(i))
          throw new VenueError("INVALID_ARGUMENT", "座位不存在或重复", {
            seatId: edit.seatId,
          });
        const seat = current.document.seats[i];
        const { x, y, z } = edit.position;
        if (![x, y, z, edit.rotation].every(Number.isFinite))
          throw new VenueError("INVALID_ARGUMENT", "座位位姿无效", {
            seatId: edit.seatId,
            entityId: seat.entityId,
          });
        const owner = current.document.entities[entities.get(seat.entityId)!];
        const a = (owner.rotation * Math.PI) / 180;
        const localX =
          Math.cos(a) * (x - owner.position.x) +
          Math.sin(a) * (z - owner.position.z);
        if (!Number.isFinite(localX))
          throw new VenueError("INVALID_ARGUMENT", "坐标溢出", {
            seatId: edit.seatId,
            entityId: seat.entityId,
          });
        delta.seats.set(i, {
          ...seat,
          position: { x, y, z },
          rotation: edit.rotation,
          localX,
        });
      } else if (edit.kind === "part") {
        const index = entities.get(edit.entityId);
        const key = `${edit.entityId.length}:${edit.entityId}:${edit.partId}`;
        if (
          index === undefined ||
          poses.has(index) ||
          seenParts.has(key) ||
          !edit.partId
        )
          throw new VenueError("INVALID_ARGUMENT", "组件不存在或重复", {
            entityId: edit.entityId,
            partId: edit.partId,
          });
        const e = delta.entities.get(index) ?? current.document.entities[index];
        const parts = e.appearance?.parts?.slice();
        const i = parts?.findIndex((p) => p.id === edit.partId) ?? -1;
        if (!parts || i < 0)
          throw new VenueError("INVALID_ARGUMENT", "桌面组件不存在", {
            entityId: edit.entityId,
            partId: edit.partId,
          });
        const old = parts[i];
        const {
          x,
          z,
          width = old.width,
          depth = old.depth,
          height = old.height,
        } = edit;
        if (
          ![x, z, width, depth].every(Number.isFinite) ||
          width <= 0 ||
          depth <= 0 ||
          (height !== undefined && (!Number.isFinite(height) || height <= 0)) ||
          2 * Math.abs(x) + width > e.width + 1e-8 ||
          2 * Math.abs(z) + depth > e.depth + 1e-8
        )
          throw new VenueError(
            "INVALID_ARGUMENT",
            "组件超出桌面范围或尺寸无效",
            { entityId: edit.entityId, partId: edit.partId },
          );
        parts[i] = {
          ...old,
          x,
          z,
          width,
          depth,
          ...(height === undefined ? {} : { height }),
        };
        delta.entities.set(index, {
          ...e,
          appearance: { ...e.appearance!, parts },
        });
        seenParts.add(key);
        (delta.parts ??= []).push({ entityId: e.id, partId: edit.partId });
      } else throw new VenueError("INVALID_ARGUMENT", "组件类型无效");
    }
    if (command.objects?.length) {
      // 结构变化保存实体引用顺序，未变的实体和座位仍然共享。
      const changed = new Set<string>();
      const replacements = new Map<string, VenueEntity | null>();
      const additions: VenueEntity[] = [];
      for (const index of delta.entities.keys())
        changed.add(current.document.entities[index].id);
      for (const edit of command.objects) {
        const id = edit.op === "remove" ? edit.entityId : edit.entity.id;
        const index = entities.get(id);
        const old =
          index === undefined ? undefined : current.document.entities[index];
        if (
          changed.has(id) ||
          slots.has(id) ||
          (edit.op === "add"
            ? old !== undefined
            : !old?.extension || !isObjectLikeKind(old.kind))
        )
          throw new VenueError(
            "INVALID_ARGUMENT",
            "自定义对象不存在、重复或包含座位",
            { entityId: id },
          );
        changed.add(id);
        // Structural edits can remove or rename a part. Retain both sides
        // in the inverse as well so history observes the current policy.
        const partIds = new Set<string>();
        const trackParts = (entity?: VenueEntity) => {
          for (const part of entity?.appearance?.parts ?? []) {
            if (!part?.id || partIds.has(part.id)) continue;
            partIds.add(part.id);
            (delta.parts ??= []).push({ entityId: id, partId: part.id });
          }
        };
        trackParts(old);
        if (edit.op === "remove") {
          replacements.set(id, null);
          continue;
        }
        if (edit.op !== "add" && edit.op !== "replace")
          throw new VenueError("INVALID_ARGUMENT", "对象操作无效", {
            entityId: id,
          });
        const item = structuredClone(edit.entity);
        const outline = item.outline;
        if (
          !isObjectLikeKind(item.kind) ||
          !item.extension ||
          !outline ||
          outline.length > 512 ||
          !polygonBounds(
            outline.map((p) => ({ x: p.x * 1000, y: p.z * 1000 })),
          ) ||
          new Set(outline.map((p) => `${p.x}\0${p.z}`)).size !== outline.length
        )
          throw new VenueError("INVALID_ARGUMENT", "自定义对象轮廓无效", {
            entityId: id,
          });
        if (item.holes?.length) {
          for (const hole of item.holes) {
            if (
              hole.length < 3 ||
              hole.length > 512 ||
              !polygonBounds(
                hole.map((p) => ({ x: p.x * 1000, y: p.z * 1000 })),
              ) ||
              new Set(hole.map((p) => `${p.x}\0${p.z}`)).size !== hole.length
            )
              throw new VenueError("INVALID_ARGUMENT", "自定义对象孔洞无效", {
                entityId: id,
              });
          }
        }
        if (Array.isArray(item.appearance?.parts)) trackParts(item);
        if (edit.op === "add") additions.push(immutable(item));
        else replacements.set(id, immutable(item));
      }
      const items: VenueEntity[] = [];
      current.document.entities.forEach((e, i) => {
        const value = replacements.has(e.id)
          ? replacements.get(e.id)
          : (delta.entities.get(i) ?? e);
        if (value) items.push(immutable(value));
      });
      items.push(...additions);
      delta.structure = { items, ids: [...changed] };
      delta.entities.clear();
    }
    return delta;
  }
  // 分别保存受影响对象的旧引用，撤销不做浮点反向推算。
  function project(delta: Delta) {
    const document = current.document;
    const next = {
      ...document,
      entities: delta.structure?.items ?? document.entities.slice(),
      seats: delta.seats.size ? document.seats.slice() : document.seats,
    };
    const lockedLayers = new Set(
      (document.layers ?? []).filter((l) => l.locked).map((l) => l.id),
    );
    // The index describes the current document, including during undo/redo.
    // New layer memberships are checked separately against the projected items.
    const isLayerLocked = (id: string) => {
      if (!lockedLayers.size) return;
      const index = entities.get(id);
      const lid =
        index === undefined ? undefined : document.entities[index].layerId;
      return lid !== undefined && lockedLayers.has(lid) ? lid : undefined;
    };
    const inverse = empty();
    if (delta.parts) {
      for (const { entityId, partId } of delta.parts) {
        const lid = isLayerLocked(entityId);
        if (lid || policy.lockedPart?.(entityId, partId))
          throw new VenueError("PART_LOCKED", "组件已锁定", {
            entityId,
            partId,
            ...(lid ? { layerId: lid } : {}),
          });
      }
      inverse.parts = delta.parts;
    }
    if (delta.structure) {
      const affectedIds = new Set(delta.structure.ids);
      for (const id of delta.structure.ids) {
        const lid = isLayerLocked(id);
        if (lid || policy.locked?.(id))
          throw new VenueError("ENTITY_LOCKED", "实体已锁定", {
            entityId: id,
            ...(lid ? { layerId: lid } : {}),
          });
      }
      for (const item of delta.structure.items) {
        if (
          affectedIds.has(item.id) &&
          item.layerId &&
          lockedLayers.has(item.layerId)
        ) {
          throw new VenueError("ENTITY_LOCKED", "实体已锁定", {
            entityId: item.id,
            layerId: item.layerId,
          });
        }
      }
      inverse.structure = {
        items: document.entities,
        ids: delta.structure.ids,
      };
    }
    for (const [i, e] of delta.entities) {
      const lid =
        isLayerLocked(e.id) ??
        (e.layerId && lockedLayers.has(e.layerId) ? e.layerId : undefined);
      if (lid || policy.locked?.(e.id))
        throw new VenueError("ENTITY_LOCKED", "实体已锁定", {
          entityId: e.id,
          ...(lid ? { layerId: lid } : {}),
        });
      inverse.entities.set(i, document.entities[i]);
      next.entities[i] = immutable(e);
    }
    for (const [i, s] of delta.seats) {
      const lid = isLayerLocked(s.entityId);
      if (lid || policy.locked?.(s.id) || policy.locked?.(s.entityId))
        throw new VenueError("SEAT_LOCKED", "座位已锁定", {
          seatId: s.id,
          entityId: s.entityId,
          ...(lid ? { layerId: lid } : {}),
        });
      inverse.seats.set(i, document.seats[i]);
      next.seats[i] = immutable(s);
    }
    if (delta.grouping) {
      inverse.grouping = { value: document.groups };
      if (delta.grouping.value === undefined) delete next.groups;
      else next.groups = delta.grouping.value;
    }
    if (delta.structure || delta.grouping) {
      const issue = validateVenueDocument(next);
      if (issue) throw new VenueError("INVALID_DOCUMENT", issue);
    }
    if (
      (policy.locked || (lockedLayers.size && delta.grouping)) &&
      (document.groups || next.groups)
    ) {
      const locked = policy.locked;
      const checkGroups = (from: VenueDocument, to: VenueDocument) => {
        const other = new Map(to.groups?.map((g) => [g.id, g]));
        const changed = new Set<string>();
        const children = new Map(from.groups?.map((g) => [g.id, g.members]));
        const protectedIds = new Set<string>();
        for (const id of children.keys())
          if (locked?.(id)) protectedIds.add(id);
        for (const id of protectedIds)
          for (const child of children.get(id) ?? []) protectedIds.add(child);
        if (delta.grouping) {
          for (const g of from.groups ?? []) {
            const target = other.get(g.id);
            if (
              !target ||
              target.name !== g.name ||
              target.members.length !== g.members.length ||
              g.members.some((id, i) => target.members[i] !== id)
            ) {
              changed.add(g.id);
              if (protectedIds.has(g.id))
                throw new VenueError("INVALID_ARGUMENT", "组合已锁定");
            }
          }
        }
        for (const id of changed) {
          const layerId = isLayerLocked(id);
          if (layerId)
            throw new VenueError("ENTITY_LOCKED", "实体已锁定", {
              entityId: id,
              layerId,
            });
          if (locked?.(id))
            throw new VenueError("INVALID_ARGUMENT", "成员已锁定");
          for (const child of children.get(id) ?? []) changed.add(child);
        }
        for (const id of delta.structure?.ids ?? [])
          if (protectedIds.has(id))
            throw new VenueError("INVALID_ARGUMENT", "组合已锁定");
        for (const e of delta.entities.values())
          if (protectedIds.has(e.id))
            throw new VenueError("INVALID_ARGUMENT", "组合已锁定");
        for (const s of delta.seats.values())
          if (protectedIds.has(s.entityId))
            throw new VenueError("INVALID_ARGUMENT", "组合已锁定");
      };
      checkGroups(document, next);
      if (delta.grouping) checkGroups(next, document);
    }
    Object.freeze(next.seats);
    Object.freeze(next.entities);
    Object.freeze(next);
    const errors = policy.validate?.(next);
    if (errors?.length)
      throw new VenueError("INVALID_ARGUMENT", errors.join(", "));
    return { next, inverse };
  }
  function apply(
    delta: Delta,
    to: Delta[],
    source: "commit" | "undo" | "redo" = "commit",
  ) {
    const base = current;
    const { next, inverse } = project(delta);
    if (base !== current)
      throw new VenueError("INVALID_ARGUMENT", "命令执行期间修订已改变");
    to.push(inverse);
    if (to.length > limit) to.shift();
    const ids = new Set(delta.structure?.ids);
    const floors = new Set<string>();
    for (const item of delta.entities.values()) {
      ids.add(item.id);
      floors.add(item.floorId);
    }
    for (const seat of delta.seats.values()) {
      ids.add(seat.entityId);
      floors.add(seat.floorId);
    }
    if (delta.structure)
      for (const doc of [base.document, next])
        for (const e of doc.entities) if (ids.has(e.id)) floors.add(e.floorId);
    const domains: string[] = [];
    if (delta.structure) domains.push("structure");
    if (delta.entities.size || delta.seats.size) domains.push("pose");
    if (delta.parts?.length) domains.push("geometry");
    if (delta.grouping) domains.push("groups");
    current = Object.freeze({
      change: Object.freeze({
        documentId: next.id,
        source,
        baseRevision: base.geometryRevision,
        revision: base.geometryRevision + 1,
        entityIds: Object.freeze([...ids]),
        seatIds: Object.freeze(Array.from(delta.seats.values(), (s) => s.id)),
        floorIds: Object.freeze([...floors]),
        domains: Object.freeze(domains),
        full: !!delta.grouping || !!delta.structure,
      }),
      document: next,
      geometryRevision: base.geometryRevision + 1,
    });
    if (delta.structure) entities = indexEntities();
    return current;
  }
  function history(revision: number, from: Delta[], to: Delta[]) {
    check(revision);
    if (!from.length) return current;
    const result = apply(
      from[from.length - 1],
      to,
      from === past ? "undo" : "redo",
    );
    from.pop();
    return result;
  }
  let busy = false;
  function run<T>(operation: () => T): T {
    if (busy) throw new VenueError("CONFLICT", "场景命令不可重入");
    busy = true;
    try {
      return operation();
    } finally {
      busy = false;
    }
  }
  return {
    // History availability only. Revision and policy are rechecked on use.
    get hasUndo() {
      return past.length > 0;
    },
    get hasRedo() {
      return future.length > 0;
    },
    get view(): ReadView<SceneSnapshot> {
      return current;
    },
    get snapshot() {
      return current;
    },
    preview(command: SceneCommand) {
      return run(() => project(prepare(command)).next);
    },
    commit(command: SceneCommand) {
      return run(() => {
        const result = apply(prepare(command), past);
        future.length = 0;
        return result;
      });
    },
    undo: (revision: number) => run(() => history(revision, past, future)),
    redo: (revision: number) => run(() => history(revision, future, past)),
  };
}

export type VisualBatch = {
  scope: string;
  revision: number;
  changes: readonly (readonly [string, SeatVisualState | null])[];
};
/** 单场次单几何版本的有序状态流。跳号后只接受权威全量快照。 */
export function createVisualFeed(
  scope: string,
  target: {
    setSeatStates: (states: ReadonlyMap<string, SeatVisualState>) => void;
    patchSeatStates: (
      changes: Iterable<readonly [string, SeatVisualState | null]>,
    ) => void;
  },
  options?: {
    /** Start an asynchronous recovery. Called once per gap while push/reset are locked. */
    onResync?: (
      scope: string,
      lastRevision: number,
      requiredSnapshotRevision: number,
    ) => void;
  },
) {
  const onResync = options?.onResync;
  let notified = false;
  let delivering = false;
  function assertIdle() {
    if (delivering)
      throw new VenueError("CONFLICT", "视觉状态投递中，不能重入");
  }
  let currentScope = scope;
  let revision = -1,
    required = 0;
  return {
    get scope() {
      return currentScope;
    },
    get revision() {
      return revision;
    },
    /** The lowest acceptable full revision. Undefined when the feed is current. */
    get requiredSnapshotRevision() {
      return required > revision ? required : undefined;
    },
    reset(nextScope?: string) {
      assertIdle();
      if (nextScope !== undefined) currentScope = nextScope;
      revision = -1;
      required = 0;
      notified = false;
    },
    /**
     * Return applied, stale or resync for a valid batch in the current scope.
     * @throws VenueError INVALID_ARGUMENT for another scope or an invalid revision,
     * before delivery or recovery. Filter obsolete requests before calling push.
     * @throws VenueError CONFLICT for reentrant calls. Target errors propagate.
     */
    push(batch: VisualBatch, full = false) {
      assertIdle();
      delivering = true;
      try {
        const { revision: incoming, scope: incomingScope } = batch;
        if (
          !Number.isSafeInteger(incoming) ||
          incoming < 0 ||
          incomingScope !== currentScope
        )
          throw new VenueError("INVALID_ARGUMENT", "状态流上下文无效");
        if (incoming <= revision) return "stale" as const;
        if (
          incoming < required ||
          (!full &&
            (revision < 0 || required > revision || incoming !== revision + 1))
        ) {
          required = Math.max(required, incoming);
          if (onResync && !notified) {
            onResync(currentScope, revision, required);
            notified = true;
          }
          return "resync" as const;
        }
        // A throwing target may have applied part of this batch. Until a
        // successful acknowledgement, require a full snapshot at least this new.
        try {
          if (full) {
            const states = new Map<string, SeatVisualState>();
            for (const [id, s] of batch.changes) {
              if (s === null) states.delete(id);
              else states.set(id, s);
            }
            target.setSeatStates(states);
          } else target.patchSeatStates(new Map(batch.changes));
        } catch (error) {
          required = incoming;
          throw error;
        }
        revision = required = incoming;
        notified = false;
        return "applied" as const;
      } finally {
        delivering = false;
      }
    },
  };
}

/** Prepare a NEW preview after a revision conflict. Never applies the command.
 * Reject structural changes and any edits to an affected object or its seats.
 * Hosts still decide whether to resubmit, with the current authorization policy.
 */
export function reviewSceneCommand(
  before: SceneSnapshot,
  latest: SceneSnapshot,
  input: SceneCommand,
  policy: SceneSessionPolicy = {},
) {
  const command = structuredClone(input);
  if (
    before.document.id !== latest.document.id ||
    latest.geometryRevision <= before.geometryRevision ||
    command.objects !== undefined ||
    command.groups !== undefined
  )
    throw new VenueError("INVALID_ARGUMENT", "需要重新选择编辑目标");
  createSceneSession(before).preview(command);
  const owners = new Set(command.edits?.map((e) => e.entityId));
  const seats = new Map(before.document.seats.map((s) => [s.id, s.entityId]));
  for (const c of command.components ?? [])
    owners.add(c.kind === "seat" ? seats.get(c.seatId)! : c.entityId);
  function dependencies({ document: d }: SceneSnapshot) {
    return JSON.stringify([
      d.coordinates,
      d.room,
      d.features,
      d.floors,
      d.groups,
      d.entities.filter((e) => owners.has(e.id)),
      d.seats.filter((s) => owners.has(s.entityId)),
    ]);
  }
  if (dependencies(before) !== dependencies(latest))
    throw new VenueError(
      "INVALID_ARGUMENT",
      "编辑目标或场地已变更，请重新选择",
    );
  command.baseRevision = latest.geometryRevision;
  const preview = createSceneSession(latest, policy).preview(command);
  return { command, preview };
}
