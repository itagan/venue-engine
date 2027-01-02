import {
  Group,
  Plane,
  Vector3,
  type Camera,
  type Intersection,
  type Raycaster,
} from "three";
import {
  createSceneSession,
  VenueError,
  type VenueDocument,
  type VenueEntity,
  type SceneSnapshot,
  type SceneCommand,
  type SeatVisualState,
} from "@itagan/venue-engine/scene";
import { createAnnotations } from "./annotations.js";
import type { Hit, ThreeOptions } from "./index.js";

export type ThreeEditorOptions = ThreeOptions & {
  lockedPart?: (entityId: string, partId: string) => boolean;
  locked?: (id: string) => boolean;
  historyLimit?: number;
};

export interface ThreeBuiltModel {
  initialFloor?: string;
  api: {
    group: Group;
    setUnderlayImages: (images: ReadonlyMap<string, HTMLImageElement>) => void;
    identify: (
      hit: Pick<Intersection, "object" | "instanceId">,
    ) => Hit | undefined;
    labels: (
      camera: Camera,
      width: number,
      height: number,
      limit?: number,
      kind?: "seat" | "feature",
    ) => { id: string; text: string; x: number; y: number }[];
    pick: (ray: Raycaster) => Hit | undefined;
    focus: (id: string) => { x: number; y: number; z: number } | undefined;
    switchFloor: (id?: string) => void;
    patch: (
      changes: Iterable<readonly [string, SeatVisualState | null]>,
    ) => void;
    dispose: () => void;
  };
  sync: (
    next: VenueDocument,
    moved?: (id: string, entity?: VenueEntity) => void,
  ) => void;
}

export function createThreeEditorWith<T extends ThreeBuiltModel>(
  buildModel: (doc: VenueDocument, options: ThreeOptions) => T,
  initial: SceneSnapshot,
  options: ThreeEditorOptions = {},
) {
  // 宿主持有外层 group。结构编辑时先构造待切换场景，失败保留当前画面。
  const group = new Group();
  const states = new Map<string, SeatVisualState>();
  let floor: string | undefined;
  let displayed: VenueDocument;
  let staged: T | undefined;
  function structural(next: VenueDocument) {
    return (
      next.entities.length !== displayed.entities.length ||
      (next.seats !== displayed.seats &&
        (next.seats.length !== displayed.seats.length ||
          next.seats.some((seat, i) => {
            const old = displayed.seats[i];
            return (
              old.id !== seat.id ||
              old.entityId !== seat.entityId ||
              old.floorId !== seat.floorId
            );
          }))) ||
      next.entities.some((e, i) => {
        const old = displayed.entities[i];
        return (
          old.id !== e.id ||
          old.floorId !== e.floorId ||
          old.kind !== e.kind ||
          old.extension !== e.extension ||
          old.layerId !== e.layerId ||
          old.spatial?.pickable !== e.spatial?.pickable
        );
      })
    );
  }
  function prepare(next: VenueDocument) {
    staged?.api.dispose();
    staged = undefined;
    if (!structural(next)) return;
    const fresh = buildModel(next, { ...options, validate: undefined });
    try {
      if (plans) fresh.api.setUnderlayImages(plans);
      fresh.api.patch(states);
      fresh.api.switchFloor(floor);
      staged = fresh;
    } catch (error) {
      fresh.api.dispose();
      throw error;
    }
  }
  const session = createSceneSession(initial, {
    ...options,
    validate(next: VenueDocument) {
      const errors = options.validate?.(next) ?? [];
      if (!errors.length) prepare(next);
      return errors;
    },
  });
  displayed = session.snapshot.document;
  let model = buildModel(displayed, options);
  floor = model.initialFloor;
  const annotations = createAnnotations(
    group,
    () => displayed,
    () => floor,
    check,
    (ray) => model.api.pick(ray),
    true,
  );
  let plans: ReadonlyMap<string, HTMLImageElement> | undefined;
  group.add(model.api.group);
  function sync(next: VenueDocument) {
    if (!staged && structural(next)) prepare(next);
    if (staged) {
      model.api.dispose();
      model = staged;
      staged = undefined;
      group.add(model.api.group);
      displayed = next;
    } else {
      const poses = annotations.poses(displayed, next);
      model.sync(next, poses?.moved);
      displayed = next;
      poses?.finish();
    }
    annotations.invalidate();
  }
  let closed = false;
  function check() {
    if (closed) throw new VenueError("DISPOSED", "编辑器已释放");
  }
  function apply(s: SceneSnapshot) {
    sync(s.document);
    return s;
  }
  return {
    group,
    ...annotations.api,
    setUnderlayImages(images: ReadonlyMap<string, HTMLImageElement>) {
      check();
      model.api.setUnderlayImages(images);
      plans = new Map(images);
    },
    identify: (hit: Parameters<ThreeBuiltModel["api"]["identify"]>[0]) =>
      model.api.identify(hit),
    labels: (
      camera: Camera,
      width: number,
      height: number,
      limit?: number,
      kind?: "seat" | "feature",
    ) => model.api.labels(camera, width, height, limit, kind),
    pick: (ray: Raycaster) => model.api.pick(ray),
    focus: (id: string) => model.api.focus(id),
    switchFloor(id?: string) {
      check();
      model.api.switchFloor(id);
      if (floor !== id) annotations.invalidate();
      floor = id;
    },
    patch(changes: Iterable<readonly [string, SeatVisualState | null]>) {
      check();
      const entries = new Map(changes);
      model.api.patch(entries);
      for (const [id, state] of entries)
        if (state) states.set(id, { ...state });
        else states.delete(id);
    },
    get view() {
      return session.view;
    },
    get hasUndo() {
      return session.hasUndo;
    },
    get hasRedo() {
      return session.hasRedo;
    },
    get snapshot() {
      return session.snapshot;
    },
    preview(command: SceneCommand) {
      check();
      const doc = session.preview(command);
      sync(doc);
      return doc;
    },
    cancel() {
      check();
      prepare(session.snapshot.document);
      sync(session.snapshot.document);
    },
    commit(command: SceneCommand) {
      check();
      return apply(session.commit(command));
    },
    undo(revision: number) {
      check();
      return apply(session.undo(revision));
    },
    redo(revision: number) {
      check();
      return apply(session.redo(revision));
    },
    /** 在实体所在的局部水平面上拖动，保留抓取点到中心的偏移。 */
    beginDrag(ray: Raycaster, mode: "entity" | "component" = "entity") {
      check();
      const hit = model.api.pick(ray);
      if (!hit) return;
      const { document, geometryRevision } = session.snapshot;
      const e = document.entities.find((v) => v.id === hit.entityId)!;
      const seat =
        mode === "component" && hit.seatId
          ? document.seats.find((v) => v.id === hit.seatId)
          : undefined;
      const part =
        mode === "component" && hit.partId
          ? e.appearance?.parts?.find((v) => v.id === hit.partId)
          : undefined;
      if (mode === "component" && !seat && !part) return;
      const origin = seat ?? e;
      const plane = new Plane(new Vector3(0, 1, 0), -origin.position.y);
      const intersect = (r: Raycaster) => {
        group.updateWorldMatrix(true, false);
        return r.ray
          .clone()
          .applyMatrix4(group.matrixWorld.clone().invert())
          .intersectPlane(plane, new Vector3());
      };
      const start = intersect(ray);
      if (!start) return;
      return (r: Raycaster, rotation = origin.rotation): SceneCommand => {
        check();
        const end = intersect(r);
        if (!end) throw new VenueError("INVALID_ARGUMENT", "拖动射线无交点");
        const dx = end.x - start.x,
          dz = end.z - start.z;
        const position = {
          x: origin.position.x + dx,
          y: origin.position.y,
          z: origin.position.z + dz,
        };
        const base = {
          documentId: document.id,
          baseRevision: geometryRevision,
        };
        if (seat)
          return {
            ...base,
            components: [{ kind: "seat", seatId: seat.id, position, rotation }],
          };
        if (part) {
          if (rotation !== e.rotation)
            throw new VenueError("INVALID_ARGUMENT", "子矩形沿桌面局部轴移动");
          const a = (e.rotation * Math.PI) / 180,
            c = Math.cos(a),
            s = Math.sin(a);
          return {
            ...base,
            components: [
              {
                kind: "part",
                entityId: e.id,
                partId: part.id!,
                x: part.x + c * dx + s * dz,
                z: part.z - s * dx + c * dz,
              },
            ],
          };
        }
        return { ...base, edits: [{ entityId: e.id, rotation, position }] };
      };
    },
    dispose() {
      if (closed) return;
      closed = true;
      annotations.clear();
      plans = undefined;
      staged?.api.dispose();
      model.api.dispose();
      states.clear();
      group.removeFromParent();
    },
  } as const;
}
