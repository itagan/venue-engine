import { createPlans, createAnnotations } from "./annotations.js";
import { createThreeEditorWith, type ThreeEditorOptions } from "./editor.js";
import { buildFloorFeatures, type FeatureLabelAnchor } from "./features.js";
import {
  chairGeometry,
  extrudeEntitySolid,
  resolveEntityAssetKey,
  writeInstanceMatrix,
  type ThreeAssetSpec,
  type ThreeHit,
  type ThreeInstance,
} from "./geometry.js";
import {
  BoxGeometry,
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
  InstancedBufferAttribute,
  MeshBasicMaterial,
  Object3D,
  Raycaster,
  Vector2,
  Vector3,
  type Intersection,
} from "three";
import {
  visibleEntities,
  validateVenueDocument,
  VenueError,
  type ReadView,
  type SceneSnapshot,
  type VenueSeat,
  type VenueEntity,
  type VenueDocument,
  type VenueDocumentView,
  type Position3,
  type SeatVisualState,
} from "@itagan/venue-engine/scene";

export type Hit = ThreeHit;
export type ThreeAsset = ThreeAssetSpec;
export { resolveEntityAssetKey };
export interface ThreeOptions {
  /** Fallback for physically disabled seats. Explicit visual colors take precedence. */
  theme?: { seat?: { disabled?: { color?: string } } };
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
  label?: (seat: ReadView<VenueSeat>) => string | undefined;
  validate?: (doc: ReadView<VenueDocument>) => readonly string[];
  style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
}
type Instance = ThreeInstance;
type Ref = { mesh: InstancedMesh; index: number; item: Instance };

/** Read-only scene adapter. Host owns camera, WebGL context, render loop and fallback UI. */
export function createThreeVenue(
  doc: VenueDocumentView,
  options: ThreeOptions = {},
) {
  const { api: model, initialFloor } = build(doc, options);
  let floor = initialFloor;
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
function build(doc: VenueDocumentView, options: ThreeOptions) {
  const owned = new Set<{ dispose(): void }>();
  function release() {
    for (const resource of owned) resource.dispose();
    owned.clear();
  }
  try {
    return buildOwned(doc, options, owned, release);
  } catch (error) {
    release();
    throw error;
  }
}

function buildOwned(
  doc: VenueDocumentView,
  options: ThreeOptions,
  owned: Set<{ dispose(): void }>,
  release: () => void,
) {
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
  // Lazy floors must use the same asset descriptors as the initial floor.
  // Geometry and material objects are borrowed from the caller.
  const assets = new Map<string, ThreeAsset>();
  options.assets?.forEach(({ geometry, material }, key) =>
    assets.set(key, { geometry, material }),
  );
  const visibleFloors = new Map<string, Group>();
  const floorElevations = new Map<string, number>();
  const floorFeatures = new Map<
    string,
    NonNullable<VenueDocument["features"]>
  >();
  const builtFloors = new Set<string>();
  const floorBatches = new Map<string, Instance[][]>();
  const featureLabels: FeatureLabelAnchor[] = [];
  const pendingItems = new Map<string, Instance[]>();
  const pendingColors = new Map<string, SeatVisualState>();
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
      (item.asset === undefined ? "" : ":" + item.asset) +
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
    floorElevations.set(f.id, f.elevation);
  }
  for (const feature of doc.features ?? []) {
    if (!visibleFloors.has(feature.floorId)) continue;
    let bucket = floorFeatures.get(feature.floorId);
    if (!bucket) {
      bucket = [];
      floorFeatures.set(feature.floorId, bucket);
    }
    bucket.push(feature as (typeof bucket)[number]);
  }
  const visible = new Map<string, VenueEntity>();
  for (const e of visibleEntities(doc)) visible.set(e.id, e as VenueEntity);
  for (const e of visible.values()) {
    centers.set(e.id, { ...e.position });
    if (e.kind === "rows" || e.kind === "text" || e.kind === "boundary")
      continue;
    const angle = (e.rotation * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const asset = resolveEntityAssetKey(e, assets, options.assetKey);
    const customGeometry = options.entityGeometry?.(e);
    const customMaterial = options.entityMaterial?.(e);
    const hasCustomGeo = !!customGeometry || asset !== undefined;
    const parts = hasCustomGeo ? undefined : e.appearance?.parts;
    let solid: BufferGeometry | undefined;
    if (e.outline && !parts?.length && !hasCustomGeo) {
      solid = extrudeEntitySolid(e, c, s);
      owned.add(solid);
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
      color:
        (s.disabled ? options.theme?.seat?.disabled?.color : undefined) ??
        palette.get(s.styleId ?? "") ??
        "#138576",
    });
  }
  function write(mesh: InstancedMesh, index: number, item: Instance) {
    writeInstanceMatrix(matrix, mesh, index, item);
  }
  const geometry = new BoxGeometry(),
    round = new CylinderGeometry(0.5, 0.5, 1, 24),
    chair = chairGeometry(),
    material = new MeshBasicMaterial();
  for (const resource of [geometry, round, chair, material])
    owned.add(resource);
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
    const state = pendingColors.get(id);
    if (!state) return item.color;
    const key = state?.colorKey ?? "";
    return (
      state?.color ??
      palette.get(key) ??
      (key.startsWith("#") ? key : item.color)
    );
  }
  // Geometry attributes belong to geometry, not the mesh. Isolate only batches
  // that actually fade, leaving the shared chair and borrowed assets untouched.
  const materials = new WeakMap<Material, Material>();
  function fadeMaterial(base: Material) {
    const cached = materials.get(base);
    if (cached) return cached;
    const faded = base.clone();
    owned.add(faded);
    faded.transparent = true;
    // Clip zero-opacity instances before rasterization. A fragment discard
    // penalizes every visible chair on software WebGL and can block early Z.
    faded.onBeforeCompile = (shader) => {
      shader.vertexShader =
        "attribute float venueAlpha; varying float vVenueAlpha;\n" +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nvVenueAlpha = venueAlpha; if (venueAlpha <= 0.0) gl_Position = vec4(2., 2., 2., 1.);",
        );
      shader.fragmentShader =
        "varying float vVenueAlpha;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          "#include <color_fragment>\ndiffuseColor.a *= vVenueAlpha;",
        );
    };
    materials.set(base, faded);
    return faded;
  }
  const fades = new WeakMap<
    InstancedMesh,
    { attr: InstancedBufferAttribute; base: Material; count: number }
  >();
  // Bound pending uploads even when multiple patches arrive before rendering.
  function markRange(attr: InstancedBufferAttribute, index: number) {
    const n = attr.itemSize,
      start = index * n;
    const range = attr.updateRanges[0];
    if (!range) attr.addUpdateRange(start, n);
    else {
      const end = Math.max(range.start + range.count, start + n);
      range.start = Math.min(start, range.start);
      range.count = end - range.start;
    }
  }
  function setAlpha(mesh: InstancedMesh, index: number, value?: number) {
    const alpha = Number.isFinite(value)
      ? Math.fround(Math.max(0, Math.min(1, value!)))
      : 1;
    let state = fades.get(mesh);
    if (!state) {
      const base = mesh.material;
      if (
        alpha === 1 ||
        Array.isArray(base) ||
        !/^Mesh(Basic|Standard|Physical|Lambert|Phong|Toon|Matcap)Material$/.test(
          base.type,
        )
      )
        return;
      const attr = new InstancedBufferAttribute(
        new Float32Array(mesh.count).fill(1),
        1,
      );
      mesh.geometry = mesh.geometry.clone();
      owned.add(mesh.geometry);
      mesh.geometry.setAttribute("venueAlpha", attr);
      state = { attr, base, count: 0 };
      fades.set(mesh, state);
    }
    const { attr, base } = state;
    const before = attr.getX(index);
    if (before !== alpha) {
      attr.setX(index, alpha);
      markRange(attr, index);
      attr.needsUpdate = true;
      if (before === 1 && ++state.count === 1)
        mesh.material = fadeMaterial(base);
      if (alpha === 1 && --state.count === 0) mesh.material = base;
    }
  }
  const tmpColor = new Color();
  function ensureFloorBuilt(floorId: string) {
    if (builtFloors.has(floorId)) return;
    builtFloors.add(floorId);
    const layer = visibleFloors.get(floorId)!;
    const features = floorFeatures.get(floorId);
    if (features?.length) {
      featureLabels.push(
        ...buildFloorFeatures(
          features,
          floorElevations.get(floorId) ?? 0,
          layer,
          owned,
        ),
      );
      floorFeatures.delete(floorId);
    }
    const queued = floorBatches.get(floorId);
    if (!queued) return;
    for (const items of queued) {
      const first = items[0];
      const asset =
        first.asset === undefined ? undefined : assets.get(first.asset);
      const mesh = new InstancedMesh(
        first.customGeometry ??
          asset?.geometry ??
          first.solid ??
          (first.seatId ? chair : first.round ? round : geometry),
        first.customMaterial ?? asset?.material ?? material,
        items.length,
      );
      owned.add(mesh);
      identities.set(mesh, items);
      items.forEach((item, index) => {
        write(mesh, index, item);
        const id = item.seatId ?? item.entityId;
        pendingItems.delete(id);
        if (item.seatId) setAlpha(mesh, index, pendingColors.get(id)?.alpha);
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
  let initialFloor: string | undefined;
  if (options.lazyFloors && doc.floors.length > 0) {
    const initial =
      options.initialFloor !== undefined &&
      visibleFloors.has(options.initialFloor)
        ? options.initialFloor
        : doc.floors[0].id;
    initialFloor = initial;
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
    labels(
      camera: Camera,
      width: number,
      height: number,
      limit = 200,
      kind?: "seat" | "feature",
    ) {
      if (
        ![width, height].every((v) => Number.isFinite(v) && v > 0) ||
        !Number.isSafeInteger(limit) ||
        limit < 0
      )
        throw new VenueError("INVALID_ARGUMENT", "标签视口无效");
      if (kind !== undefined && kind !== "seat" && kind !== "feature")
        throw new VenueError("INVALID_ARGUMENT", "标签种类无效");
      if (!limit) return [];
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
      if (kind !== "feature") {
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
      }
      if (kind === "seat") return result;
      for (const anchor of featureLabels) {
        if (result.length >= limit) return result;
        const layer = visibleFloors.get(anchor.floorId);
        if (!layer?.visible) continue;
        marker
          .set(anchor.position.x, anchor.position.y, anchor.position.z)
          .applyMatrix4(layer.matrixWorld)
          .applyMatrix4(vp);
        if (
          Math.max(Math.abs(marker.x), Math.abs(marker.y), Math.abs(marker.z)) >
          1
        )
          continue;
        const x = ((marker.x + 1) * width) / 2,
          y = ((1 - marker.y) * height) / 2;
        const cell = Math.floor(x / 48) + "," + Math.floor(y / 20);
        if (occupied.has(cell)) continue;
        occupied.add(cell);
        result.push({ id: anchor.id, text: anchor.text, x, y });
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
      // Run host code before mutating active or lazy floors.
      // Coalesce duplicate IDs and stage host results in the same private map.
      const resolved = new Map(changes);
      for (const [id, raw] of resolved) {
        if (!centers.has(id)) resolved.delete(id);
        else if (raw !== null)
          resolved.set(id, { ...(options.style?.(id, raw) ?? raw) });
      }
      for (const [id, state] of resolved) {
        const previous = pendingColors.get(id);
        if (state === null) pendingColors.delete(id);
        else pendingColors.set(id, state);
        const list = refs.get(id);
        if (!list) continue;
        if (previous?.alpha !== state?.alpha)
          for (const { mesh, index, item } of list)
            if (item.seatId) setAlpha(mesh, index, state?.alpha);
        // Alpha-only patches do not require a color buffer upload.
        if (
          previous?.color === state?.color &&
          previous?.colorKey === state?.colorKey
        )
          continue;
        for (const { mesh, index, item } of list) {
          tmpColor.set(resolveColor(id, item));
          mesh.setColorAt(index, tmpColor);
          markRange(mesh.instanceColor!, index);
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
      for (const layer of visibleFloors.values()) layer.clear();
      release();
      group.clear();
      visibleFloors.clear();
      floorElevations.clear();
      floorFeatures.clear();
      featureLabels.length = 0;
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
  return { api, sync, initialFloor };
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
  doc: VenueDocumentView,
  options: MountThreeVenueOptions = {},
): ThreeVenueMount {
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  return mountThreeVenueWith(
    (d, o) => {
      const v = createThreeVenue(d, o);
      return {
        root: v.group,
        labels: v.labels,
        switchFloor: v.switchFloor,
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
