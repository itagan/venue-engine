import { createPlans, createAnnotations } from "./annotations.js";
import {
  BoxGeometry,
  Path,
  Shape,
  ExtrudeGeometry,
  Vector2,
  Plane,
  CylinderGeometry,
  Frustum,
  Matrix4,
  Sphere,
  type Camera,
  type BufferGeometry,
  type Material,
  Color,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  Raycaster,
  Vector3,
  type Intersection,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  visibleEntities,
  validateVenueDocument,
  createSceneSession,
  VenueError,
  type SceneSnapshot,
  type SceneCommand,
  type VenueSeat,
  type VenueEntity,
  type VenueDocument,
  type Position3,
  type SeatVisualState,
} from "@itagan/venue-engine/scene";

export interface Hit {
  floorId: string;
  entityId: string;
  seatId?: string;
  partId?: string;
}
export interface ThreeAsset {
  /** 归一化单位模型，原点位于包围盒中心。调用方拥有资源的释放权。 */
  geometry: BufferGeometry;
  material?: Material;
}
export interface ThreeOptions {
  /** 启用实体遮挡检测，每次最多投射 limit * 2 条射线。 */
  occlusion?: boolean;
  chunkSize?: number;
  assets?: ReadonlyMap<string, ThreeAsset>;
  assetKey?: (source: VenueSeat | VenueEntity) => string | undefined;
  label?: (seat: VenueSeat) => string | undefined;
  validate?: (doc: VenueDocument) => readonly string[];
  style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
}
function chairGeometry() {
  const parts = [
    new BoxGeometry(1, 0.14, 1).translate(0, -0.06, 0),
    new BoxGeometry(1, 0.53, 0.12).translate(0, 0.235, 0.44),
  ];
  for (const x of [-0.4, 0.4])
    for (const z of [-0.38, 0.38])
      parts.push(new BoxGeometry(0.1, 0.4, 0.1).translate(x, -0.3, z));
  const result = mergeGeometries(parts);
  for (const piece of parts) piece.dispose();
  return result;
}
type Instance = Hit & {
  asset?: string;
  solid?: BufferGeometry;
  part?: { x: number; z: number };
  round?: boolean;
  pickable?: boolean;
  label?: string;
  position: Position3;
  rotation: number;
  width: number;
  depth: number;
  height: number;
  color: string;
};
type Ref = { mesh: InstancedMesh; index: number; item: Instance };

/** Read-only scene adapter. Host owns camera, WebGL context, render loop and fallback UI. */
export function createThreeVenue(
  doc: VenueDocument,
  options: ThreeOptions = {},
) {
  const model = build(doc, options).api;
  let floor: string | undefined;
  const annotations = createAnnotations(
    model.group,
    () => doc,
    () => floor,
    model.check,
    model.pick,
  );
  const { check: _check, ...api } = model;
  return {
    ...api,
    ...annotations.api,
    switchFloor(id?: string) {
      model.switchFloor(id);
      if (floor !== id) annotations.invalidate();
      floor = id;
    },
    dispose() {
      annotations.clear();
      model.dispose();
    },
  };
}
function build(doc: VenueDocument, options: ThreeOptions) {
  const solids = new Set<BufferGeometry>();
  const error = validateVenueDocument(doc);
  if (error) throw new VenueError("INVALID_DOCUMENT", error);
  const issues = options.validate?.(doc);
  if (issues?.length) throw new VenueError("CONFLICT", issues.join(", "));
  const size = options.chunkSize ?? 32;
  if (!Number.isFinite(size) || size <= 0)
    throw new VenueError("INVALID_ARGUMENT", "分块尺寸无效");
  const group = new Group(),
    marker = new Vector3();
  const palette = new Map(
    doc.presentation?.palette.map((p) => [p.id, p.color]),
  );
  const batches = new Map<string, Instance[]>();
  const refs = new Map<string, Ref[]>(),
    identities = new Map<object, Instance[]>();
  const centers = new Map<string, Position3>();
  const matrix = new Object3D();
  const visibleFloors = new Map<string, Group>();
  let disposed = false;
  function add(item: Instance) {
    const { x, z } = item.position;
    const key = JSON.stringify([
      item.floorId,
      Math.floor(x / size),
      Math.floor(z / size),
      !!item.seatId,
      item.asset,
      item.round,
      item.solid?.uuid,
    ]);
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key)!.push(item);
  }
  for (const f of doc.floors) {
    const layer = new Group();
    layer.name = f.id;
    group.add(layer);
    visibleFloors.set(f.id, layer);
  }
  const visible = new Map(visibleEntities(doc).map((e) => [e.id, e]));
  for (const e of visible.values()) {
    centers.set(e.id, { ...e.position });
    if (e.kind === "rows" || e.kind === "text" || e.kind === "boundary")
      continue;
    const angle = (e.rotation * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const asset = options.assetKey?.(e);
    const parts =
      asset && options.assets?.has(asset) ? undefined : e.appearance?.parts;
    let solid: BufferGeometry | undefined;
    if (e.outline && !parts?.length && !(asset && options.assets?.has(asset))) {
      const toLocal2 = (p: { x: number; z: number }) => {
        const x = p.x - e.position.x,
          z = p.z - e.position.z;
        return new Vector2(
          (c * x + s * z) / e.width,
          (s * x - c * z) / e.depth,
        );
      };
      const shape = new Shape(e.outline.map(toLocal2));
      for (const hole of e.holes ?? []) {
        shape.holes.push(new Path(hole.map(toLocal2)));
      }
      solid = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })
        .rotateX(-Math.PI / 2)
        .translate(0, -0.5, 0);
      solids.add(solid);
    }
    for (const part of parts?.length
      ? parts
      : [{ x: 0, z: 0, width: e.width, depth: e.depth }]) {
      add({
        asset,
        solid,
        part,
        partId: part.id,
        round: !parts?.length && e.appearance?.tableShape === "circle",
        pickable: e.spatial?.pickable,
        floorId: e.floorId,
        entityId: e.id,
        rotation: e.rotation,
        width: part.width,
        depth: part.depth,
        height: Math.max(0.01, part.height ?? e.height),
        position: {
          x: e.position.x + c * part.x - s * part.z,
          y: e.position.y,
          z: e.position.z + s * part.x + c * part.z,
        },
        color: palette.get(e.styleId ?? "") ?? e.appearance?.color ?? "#becbd5",
      });
    }
  }
  for (const s of doc.seats) {
    const owner = visible.get(s.entityId);
    if (!owner) continue;
    centers.set(s.id, { ...s.position });
    add({
      pickable: owner.spatial?.pickable,
      floorId: s.floorId,
      entityId: s.entityId,
      asset: options.assetKey?.(s),
      label: options.label?.(s) ?? s.seatLabel,
      seatId: s.id,
      rotation: s.rotation,
      position: { ...s.position },
      width: 0.43,
      depth: 0.41,
      height: 0.86,
      color: palette.get(s.styleId ?? "") ?? "#138576",
    });
  }
  function write(mesh: InstancedMesh, index: number, item: Instance) {
    matrix.position.set(
      item.position.x,
      item.position.y + item.height / 2,
      item.position.z,
    );
    matrix.rotation.y = (-item.rotation * Math.PI) / 180;
    matrix.scale.set(item.width, item.height, item.depth);
    matrix.updateMatrix();
    mesh.setMatrixAt(index, matrix.matrix);
  }
  const geometry = new BoxGeometry(),
    round = new CylinderGeometry(0.5, 0.5, 1, 24),
    chair = chairGeometry(),
    material = new MeshBasicMaterial();
  for (const items of batches.values()) {
    const first = items[0];
    const asset =
      first.asset === undefined ? undefined : options.assets?.get(first.asset);
    const mesh = new InstancedMesh(
      asset?.geometry ??
        first.solid ??
        (first.seatId ? chair : first.round ? round : geometry),
      asset?.material ?? material,
      items.length,
    );
    identities.set(mesh, items);
    items.forEach((item, index) => {
      write(mesh, index, item);
      mesh.setColorAt(index, new Color(item.color));
      const id = item.seatId ?? item.entityId;
      if (!refs.has(id)) refs.set(id, []);
      refs.get(id)!.push({ mesh, index, item });
    });
    mesh.computeBoundingSphere();
    visibleFloors.get(items[0].floorId)!.add(mesh);
  }
  batches.clear();
  function identify(
    hit: Pick<Intersection, "object" | "instanceId">,
  ): Hit | undefined {
    if (!Number.isSafeInteger(hit.instanceId)) return;
    const item = identities.get(hit.object)?.[hit.instanceId ?? -1];
    if (
      item &&
      item.pickable !== false &&
      visibleFloors.get(item.floorId)?.visible
    )
      return {
        floorId: item.floorId,
        entityId: item.entityId,
        seatId: item.seatId,
        ...(item.partId ? { partId: item.partId } : {}),
      };
  }
  const plans = createPlans(doc, visibleFloors);
  function check() {
    if (disposed) throw new VenueError("DISPOSED", "场景已释放");
  }
  const api = {
    group,
    check,
    setUnderlayImages(images: Parameters<typeof plans.set>[0]) {
      check();
      plans.set(images);
    },
    identify,
    /** 仅投影可见分块，屏幕标签由宿主绘制，不为每个座位创建 Text 或 DOM。 */
    labels(camera: Camera, width: number, height: number, limit = 200) {
      if (
        ![width, height].every((v) => Number.isFinite(v) && v > 0) ||
        !Number.isSafeInteger(limit) ||
        limit < 0
      )
        throw new VenueError("INVALID_ARGUMENT", "标签视口无效");
      const sight = new Raycaster(),
        ndc = new Vector2(),
        target = new Vector3();
      const layers = [...visibleFloors.values()].filter((l) => l.visible);
      let budget = 2 * limit;
      const result: { id: string; text: string; x: number; y: number }[] = [];
      camera.updateWorldMatrix(true, false);
      group.updateWorldMatrix(true, true);
      const vp = new Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      const frustum = new Frustum().setFromProjectionMatrix(
        vp,
        camera.coordinateSystem,
      );
      const sphere = new Sphere(),
        occupied = new Set<string>();
      for (const [object, items] of identities) {
        const mesh = object as InstancedMesh;
        if (
          !items[0].seatId ||
          !mesh.parent?.visible ||
          !mesh.boundingSphere ||
          !frustum.intersectsSphere(
            sphere.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld),
          )
        )
          continue;
        for (const item of items) {
          if (result.length >= limit) return result;
          if (!item.label) continue;
          const p = item.position;
          marker
            .set(p.x, p.y + item.height, p.z)
            .applyMatrix4(mesh.matrixWorld)
            .applyMatrix4(vp);
          if (
            Math.max(
              Math.abs(marker.x),
              Math.abs(marker.y),
              Math.abs(marker.z),
            ) > 1
          )
            continue;
          const x = ((marker.x + 1) * width) / 2,
            y = ((1 - marker.y) * height) / 2;
          const cell = Math.floor(x / 48) + "," + Math.floor(y / 20);
          if (occupied.has(cell)) continue;
          if (options.occlusion) {
            if (!budget--) return result;
            target
              .set(p.x, p.y + item.height, p.z)
              .applyMatrix4(mesh.matrixWorld);
            sight.setFromCamera(ndc.set(marker.x, marker.y), camera);
            sight.far = sight.ray.origin.distanceTo(target) - 1e-5;
            if (
              sight
                .intersectObjects(layers, true)
                .some((h) => identify(h)?.seatId !== item.seatId)
            )
              continue;
          }
          occupied.add(cell);
          result.push({ id: item.seatId!, text: item.label, x, y });
        }
      }
      return result;
    },
    switchFloor(id?: string) {
      if (id !== undefined && !visibleFloors.has(id))
        throw new VenueError("UNKNOWN_FLOOR", "未知楼层", { floorId: id });
      visibleFloors.forEach(
        (layer, key) => (layer.visible = id === undefined || key === id),
      );
    },
    focus(id: string) {
      const p = centers.get(id);
      if (!p) throw new VenueError("UNKNOWN_ENTITY", "未知对象", { id });
      group.updateWorldMatrix(true, false);
      return group.localToWorld(new Vector3(p.x, p.y, p.z));
    },
    pick(ray: Raycaster) {
      group.updateWorldMatrix(true, true);
      for (const hit of ray.intersectObjects(
        [...visibleFloors.values()].filter((l) => l.visible),
        true,
      )) {
        const result = identify(hit);
        if (result) return result;
      }
    },
    patch(changes: Iterable<readonly [string, SeatVisualState | null]>) {
      if (disposed) throw new VenueError("DISPOSED", "场景已释放");
      for (const [id, raw] of new Map(changes)) {
        const state = raw && (options.style?.(id, raw) ?? raw);
        for (const { mesh, index, item } of refs.get(id) ?? []) {
          const key = state?.colorKey ?? "";
          mesh.setColorAt(
            index,
            new Color(
              state?.color ??
                palette.get(key) ??
                (key.startsWith("#") ? key : item.color),
            ),
          );
          mesh.instanceColor!.needsUpdate = true;
        }
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      plans.clear();
      group.removeFromParent();
      for (const layer of visibleFloors.values()) {
        for (const mesh of layer.children) (mesh as InstancedMesh).dispose();
        layer.clear();
      }
      for (const g of solids) g.dispose();
      solids.clear();
      geometry.dispose();
      chair.dispose();
      round.dispose();
      material.dispose();
      group.clear();
      visibleFloors.clear();
      refs.clear();
      identities.clear();
      centers.clear();
    },
  };
  // 会话只改变位姿，保持实例编号、材质、楼层及已打补丁的颜色。
  let previous = doc;
  function sync(
    next: VenueDocument,
    moved?: (id: string, entity?: VenueEntity) => void,
  ) {
    const dirty = new Set<InstancedMesh>();
    function update(
      id: string,
      p: Position3,
      rotation: number,
      entity?: VenueEntity,
    ) {
      if (!centers.has(id)) return;
      moved?.(id, entity);
      centers.set(id, { ...p });
      for (const { mesh, index, item } of refs.get(id) ?? []) {
        const a = (rotation * Math.PI) / 180,
          c = Math.cos(a),
          s = Math.sin(a);
        if (item.partId && entity) {
          const part = entity.appearance?.parts?.find(
            (p) => p.id === item.partId,
          );
          if (part) {
            item.part = part;
            item.width = part.width;
            item.depth = part.depth;
            item.height = Math.max(0.01, part.height ?? entity.height);
          }
        }
        item.rotation = rotation;
        item.position = item.part
          ? {
              x: p.x + c * item.part.x - s * item.part.z,
              y: p.y,
              z: p.z + s * item.part.x + c * item.part.z,
            }
          : { ...p };
        write(mesh, index, item);
        dirty.add(mesh);
      }
    }
    next.entities.forEach((e, i) => {
      if (e !== previous.entities[i]) {
        for (const ref of refs.get(e.id) ?? [])
          ref.item.pickable = e.spatial?.pickable;
        update(e.id, e.position, e.rotation, e);
      }
    });
    next.seats.forEach((e, i) => {
      if (e !== previous.seats[i]) update(e.id, e.position, e.rotation);
    });
    for (const mesh of dirty) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.boundingBox = null;
    }
    previous = next;
  }
  return { api, sync };
}

export function createThreeEditor(
  initial: SceneSnapshot,
  options: ThreeOptions & {
    lockedPart?: (entityId: string, partId: string) => boolean;
    locked?: (id: string) => boolean;
    historyLimit?: number;
  } = {},
) {
  // 宿主持有外层 group。结构编辑时先构造待切换场景，失败保留当前画面。
  const group = new Group();
  const states = new Map<string, SeatVisualState>();
  let floor: string | undefined;
  let displayed: VenueDocument;
  let staged: ReturnType<typeof build> | undefined;
  function structural(next: VenueDocument) {
    return (
      next.entities.length !== displayed.entities.length ||
      next.entities.some((e, i) => {
        const old = displayed.entities[i];
        return (
          old.id !== e.id ||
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
    const fresh = build(next, { ...options, validate: undefined });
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
    validate(next) {
      const errors = options.validate?.(next) ?? [];
      if (!errors.length) prepare(next);
      return errors;
    },
  });
  displayed = session.snapshot.document;
  let model = build(displayed, options);
  const annotations = createAnnotations(
    group,
    () => displayed,
    () => floor,
    check,
    (ray) => model.api.pick(ray),
    true,
  );
  let plans: Parameters<typeof model.api.setUnderlayImages>[0] | undefined;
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
    setUnderlayImages(
      images: Parameters<typeof model.api.setUnderlayImages>[0],
    ) {
      check();
      model.api.setUnderlayImages(images);
      plans = new Map(images);
    },
    identify: (...args: Parameters<typeof model.api.identify>) =>
      model.api.identify(...args),
    labels: (...args: Parameters<typeof model.api.labels>) =>
      model.api.labels(...args),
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
  };
}
export {
  createTransformHandles,
  type HandleTarget,
  type HandleAxis,
} from "./handles.js";
export {
  createRoomShell,
  type RoomShellDimensions,
  type RoomShellOptions,
} from "./room-shell.js";
