import { createPlans, createAnnotations } from "./annotations.js";
import { createThreeEditorWith, type ThreeEditorOptions } from "./editor.js";
import {
  BoxGeometry,
  Path,
  Shape,
  ExtrudeGeometry,
  Vector2,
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
  VenueError,
  type SceneSnapshot,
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
  /** 启用按楼层惰性构建 InstancedMesh，多楼层大场馆首帧仅构建 initialFloor（或首层）。 */
  lazyFloors?: boolean;
  /** 初始展示楼层 ID（配合 lazyFloors 使用）。 */
  initialFloor?: string;
  assets?: ReadonlyMap<string, ThreeAsset>;
  assetKey?: (source: VenueSeat | VenueEntity) => string | undefined;
  /** Per-entity custom geometry hook (host owns disposal). */
  entityGeometry?: (entity: VenueEntity) => BufferGeometry | undefined;
  /** Per-entity custom material hook (host owns disposal). */
  entityMaterial?: (entity: VenueEntity) => Material | undefined;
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
  customGeometry?: BufferGeometry;
  customMaterial?: Material;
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

/**
 * Resolve the matching asset key for an entity in `options.assets`.
 * Priority:
 * 1. Explicit `assetKey(entity)` callback result (if present in `assets`)
 * 2. Exact `entity.kind` (including `x-*` custom kinds)
 * 3. `entity.extension?.type`
 * 4. `entity.appearance?.objectType`
 * Returns `undefined` when no slot matches (falls back to built-in geometry).
 */
export function resolveEntityAssetKey(
  entity: VenueEntity,
  assets: ReadonlyMap<string, ThreeAsset> | undefined,
  assetKey?: (source: VenueSeat | VenueEntity) => string | undefined,
): string | undefined {
  if (!assets || assets.size === 0) return undefined;
  const candidates = [
    assetKey?.(entity),
    entity.kind,
    entity.extension?.type,
    entity.appearance?.objectType,
  ];
  for (const key of candidates) {
    if (key !== undefined && assets.has(key)) return key;
  }
  return undefined;
}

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
  const builtFloors = new Set<string>();
  const floorBatches = new Map<string, Instance[][]>();
  const pendingItems = new Map<string, Instance[]>();
  const pendingColors = new Map<string, SeatVisualState | null>();
  let disposed = false;
  function add(item: Instance) {
    const { x, z } = item.position;
    const key =
      item.floorId +
      "|" +
      Math.floor(x / size) +
      "|" +
      Math.floor(z / size) +
      "|" +
      (item.seatId ? "1" : "0") +
      "|" +
      (item.asset ?? "") +
      "|" +
      (item.round ? "1" : "0") +
      "|" +
      (item.solid?.uuid ?? "") +
      "|" +
      (item.customGeometry?.uuid ?? "") +
      "|" +
      (item.customMaterial?.uuid ?? "");
    let list = batches.get(key);
    if (!list) {
      list = [];
      batches.set(key, list);
    }
    list.push(item);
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
    const asset = resolveEntityAssetKey(e, options.assets, options.assetKey);
    const customGeometry = options.entityGeometry?.(e);
    const customMaterial = options.entityMaterial?.(e);
    const hasCustomGeo =
      !!customGeometry || !!(asset && options.assets?.has(asset));
    const parts = hasCustomGeo ? undefined : e.appearance?.parts;
    let solid: BufferGeometry | undefined;
    if (e.outline && !parts?.length && !hasCustomGeo) {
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
        customGeometry,
        customMaterial,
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
    const fid = items[0].floorId;
    let list = floorBatches.get(fid);
    if (!list) {
      list = [];
      floorBatches.set(fid, list);
    }
    list.push(items);
    for (const item of items) {
      const id = item.seatId ?? item.entityId;
      let bucket = pendingItems.get(id);
      if (!bucket) {
        bucket = [];
        pendingItems.set(id, bucket);
      }
      bucket.push(item);
    }
  }
  batches.clear();
  function resolveColor(id: string, item: Instance) {
    if (!pendingColors.has(id)) return item.color;
    const raw = pendingColors.get(id);
    const state = raw && (options.style?.(id, raw) ?? raw);
    const key = state?.colorKey ?? "";
    return (
      state?.color ??
      palette.get(key) ??
      (key.startsWith("#") ? key : item.color)
    );
  }
  const tmpColor = new Color();
  function ensureFloorBuilt(floorId: string) {
    if (builtFloors.has(floorId)) return;
    builtFloors.add(floorId);
    const queued = floorBatches.get(floorId);
    if (!queued) return;
    const layer = visibleFloors.get(floorId)!;
    for (const items of queued) {
      const first = items[0];
      const asset =
        first.asset === undefined
          ? undefined
          : options.assets?.get(first.asset);
      const mesh = new InstancedMesh(
        first.customGeometry ??
          asset?.geometry ??
          first.solid ??
          (first.seatId ? chair : first.round ? round : geometry),
        first.customMaterial ?? asset?.material ?? material,
        items.length,
      );
      identities.set(mesh, items);
      items.forEach((item, index) => {
        write(mesh, index, item);
        const id = item.seatId ?? item.entityId;
        pendingItems.delete(id);
        tmpColor.set(resolveColor(id, item));
        mesh.setColorAt(index, tmpColor);
        let list = refs.get(id);
        if (!list) {
          list = [];
          refs.set(id, list);
        }
        list.push({ mesh, index, item });
      });
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
      layer.add(mesh);
    }
    floorBatches.delete(floorId);
  }
  if (options.lazyFloors && doc.floors.length > 0) {
    const initial =
      options.initialFloor !== undefined &&
      visibleFloors.has(options.initialFloor)
        ? options.initialFloor
        : doc.floors[0].id;
    ensureFloorBuilt(initial);
    visibleFloors.forEach((layer, key) => (layer.visible = key === initial));
  } else {
    for (const f of doc.floors) ensureFloorBuilt(f.id);
  }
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
      if (id === undefined) {
        for (const key of visibleFloors.keys()) ensureFloorBuilt(key);
      } else {
        ensureFloorBuilt(id);
      }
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
      const dirty = new Set<InstancedMesh>();
      for (const [id, raw] of new Map(changes)) {
        if (raw === null) pendingColors.delete(id);
        else pendingColors.set(id, raw);
        const state = raw && (options.style?.(id, raw) ?? raw);
        const list = refs.get(id);
        if (!list) continue;
        for (const { mesh, index, item } of list) {
          const key = state?.colorKey ?? "";
          tmpColor.set(
            state?.color ??
              palette.get(key) ??
              (key.startsWith("#") ? key : item.color),
          );
          mesh.setColorAt(index, tmpColor);
          dirty.add(mesh);
        }
      }
      for (const mesh of dirty) {
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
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
      builtFloors.clear();
      floorBatches.clear();
      pendingItems.clear();
      pendingColors.clear();
      refs.clear();
      identities.clear();
      centers.clear();
    },
  };
  // 会话只改变位姿，保持实例编号、材质、楼层及已打补丁的颜色。
  let previous = doc;
  function applyPose(
    item: Instance,
    p: Position3,
    rotation: number,
    entity?: VenueEntity,
  ) {
    const a = (rotation * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    if (item.partId && entity) {
      const part = entity.appearance?.parts?.find(
        (pt) => pt.id === item.partId,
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
  }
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
      for (const item of pendingItems.get(id) ?? []) {
        applyPose(item, p, rotation, entity);
      }
      for (const { mesh, index, item } of refs.get(id) ?? []) {
        applyPose(item, p, rotation, entity);
        write(mesh, index, item);
        dirty.add(mesh);
      }
    }
    next.entities.forEach((e, i) => {
      if (e !== previous.entities[i]) {
        for (const item of pendingItems.get(e.id) ?? [])
          item.pickable = e.spatial?.pickable;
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
  options: ThreeEditorOptions = {},
) {
  return createThreeEditorWith(build, initial, options);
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
export { stepCameraTween3D, type Vec3 } from "./camera-tween.js";
export {
  computeBoundsFocus,
  mountThreeVenueWith,
  type LightingPalette,
  type LightingPreset,
  type MountThreeVenueOptions,
  type ProjectedThreeMarker,
  type ThreeFocusBounds,
  type ThreeRendererInfo,
  type ThreeVenueInstance,
  type ThreeVenueMount,
} from "./mount.js";
import {
  mountThreeVenueWith,
  type MountThreeVenueOptions,
  type ThreeVenueMount,
} from "./mount.js";
export function mountThreeVenue(
  host: HTMLElement,
  doc: VenueDocument,
  options: MountThreeVenueOptions = {},
): ThreeVenueMount {
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  return mountThreeVenueWith(
    (d, o) => {
      const v = createThreeVenue(d, o);
      return {
        root: v.group,
        patch: (changes) => v.patch(changes),
        focus: (id) => {
          try {
            const p = v.focus(id);
            return { center: { x: p.x, y: p.y, z: p.z }, radius: 1.5 };
          } catch {
            return undefined;
          }
        },
        pick: (nx, ny, cam) => {
          raycaster.setFromCamera(ndc.set(nx, ny), cam);
          return v.pick(raycaster);
        },
        patchMarkers: (changes) => v.patchMarkers(changes),
        resetInput: () => v.resetInput(),
        bindInput: (canvas, cam, opts) => v.bindInput(canvas, cam, opts),
        onInteraction: (event, listener) => v.onInteraction(event, listener),
        onPickTarget: (listener) => v.onPickTarget(listener),
        projectMarkers: (cam, w, h, opts) => v.projectMarkers(cam, w, h, opts),
        dispose: () => v.dispose(),
      };
    },
    host,
    doc,
    options,
  );
}
