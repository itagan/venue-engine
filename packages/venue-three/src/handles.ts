import { VenueError } from "@itagan/venue-engine/scene";
import {
  Group,
  Mesh,
  MeshBasicMaterial,
  BoxGeometry,
  TorusGeometry,
  Plane,
  Vector3,
  type Raycaster,
} from "three";
import {
  createAssemblyIndex,
  type SceneCommand,
  type SceneSnapshot,
  type ComponentEdit,
  type Position3,
} from "@itagan/venue-engine/scene";
import type { createThreeEditor } from "./index.js";

export type HandleTarget =
  | string
  | { entities: readonly string[] }
  | { seats: readonly string[] }
  | { parts: readonly { entityId: string; partId: string }[] };

function resolveTarget(snapshot: SceneSnapshot, target: HandleTarget) {
  const { document, geometryRevision } = snapshot;
  if (typeof target === "string" || "entities" in target) {
    const ids = typeof target === "string" ? target : target.entities;
    const index = createAssemblyIndex(snapshot);
    return {
      points: index.members(ids).map((e) => e.position),
      plan: (
        pivot: Vector3,
        translation: Position3,
        rotation: number,
        rejectCollisions?: boolean,
      ) => index.plan(ids, { pivot, translation, rotation, rejectCollisions }),
    };
  }
  const points: Position3[] = [],
    floors = new Set<string>();
  const edits: ((
    pivot: Vector3,
    delta: Position3,
    rotation: number,
  ) => ComponentEdit)[] = [];
  if ("seats" in target) {
    const ids = new Set(target.seats);
    const seats = document.seats.filter((s) => ids.has(s.id));
    if (seats.length !== target.seats.length)
      throw new VenueError("INVALID_ARGUMENT", "座位不存在或重复");
    for (const seat of seats) {
      const p = seat.position;
      floors.add(seat.floorId);
      points.push(p);
      edits.push((pivot, d, rotation) => {
        const a = (rotation * Math.PI) / 180,
          c = Math.cos(a),
          s = Math.sin(a),
          x = p.x - pivot.x,
          z = p.z - pivot.z;
        return {
          kind: "seat",
          seatId: seat.id,
          rotation: seat.rotation + rotation,
          position: {
            x: pivot.x + c * x - s * z + d.x,
            y: p.y + d.y,
            z: pivot.z + s * x + c * z + d.z,
          },
        };
      });
    }
  } else {
    const owners = new Map(document.entities.map((e) => [e.id, e]));
    const seen = new Set<string>();
    for (const { entityId, partId } of target.parts) {
      const e = owners.get(entityId),
        p = e?.appearance?.parts?.find((v) => v.id === partId);
      const key = `${entityId.length}:${entityId}:${partId}`;
      if (!e || !p || !partId || seen.has(key))
        throw new VenueError("INVALID_ARGUMENT", "桌面组件不存在或重复");
      seen.add(key);
      floors.add(e.floorId);
      const a = (e.rotation * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a);
      points.push({
        x: e.position.x + c * p.x - s * p.z,
        y: e.position.y,
        z: e.position.z + s * p.x + c * p.z,
      });
      edits.push((_, d) => ({
        kind: "part",
        entityId,
        partId,
        x: p.x + c * d.x + s * d.z,
        z: p.z - s * d.x + c * d.z,
      }));
    }
  }
  if (!points.length || floors.size !== 1)
    throw new VenueError("INVALID_ARGUMENT", "请选择同层组件");
  return {
    points,
    plan(pivot: Vector3, translation: Position3, rotation: number) {
      const command: SceneCommand = {
        documentId: document.id,
        baseRevision: geometryRevision,
        components: edits.map((fn) => fn(pivot, translation, rotation)),
      };
      return { command, translation, collisions: [] };
    },
  };
}

export type HandleAxis = "x" | "y" | "z" | "yaw";
/** One gesture per handle set. Hosts can take the preview command instead of writing SDK history. */
export function createTransformHandles(
  editor: ReturnType<typeof createThreeEditor>,
  options: {
    size?: number;
    step?: number;
    angleStep?: number;
    vertical?: boolean;
    batchRotation?: boolean;
    /** Fixed pivot in venue coordinates, including for single targets. */
    pivot?: Position3;
    rejectCollisions?: boolean;
  } = {},
) {
  const pivot = options.pivot && { ...options.pivot };
  if (pivot && ![pivot.x, pivot.y, pivot.z].every(Number.isFinite))
    throw new VenueError("INVALID_ARGUMENT", "枢轴无效");
  const { size = 1, step = 0, angleStep = 0 } = options;
  if (
    ![size, step, angleStep].every(Number.isFinite) ||
    size <= 0 ||
    step < 0 ||
    angleStep < 0
  )
    throw new VenueError("INVALID_ARGUMENT", "手柄尺寸或步长无效");
  const group = new Group();
  group.visible = false;
  editor.group.add(group);
  const meshes = new Map<Mesh, HandleAxis>();
  for (const axis of ["x", "y", "z", "yaw"] as const) {
    if (axis === "y" && options.vertical === false) continue;
    const geometry =
      axis === "yaw"
        ? new TorusGeometry(0.76, 0.035, 8, 64)
        : new BoxGeometry(
            axis === "x" ? 1 : 0.09,
            axis === "y" ? 1 : 0.09,
            axis === "z" ? 1 : 0.09,
          );
    const mesh = new Mesh(
      geometry,
      new MeshBasicMaterial({
        color: { x: 0xd53e32, y: 0x129962, z: 0x2563eb, yaw: 0xe59a13 }[axis],
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    );
    if (axis === "yaw") mesh.rotation.x = Math.PI / 2;
    else mesh.position[axis] = 0.55;
    mesh.renderOrder = axis === "yaw" ? 100 : 101;
    group.add(mesh);
    meshes.set(mesh, axis);
  }
  group.scale.setScalar(size);
  let selected: HandleTarget | undefined,
    closed = false;
  let active: ReturnType<typeof start>;
  let cached:
    | { snapshot: SceneSnapshot; resolved: ReturnType<typeof resolveTarget> }
    | undefined;
  function local(r: Raycaster) {
    editor.group.updateWorldMatrix(true, false);
    return r.ray
      .clone()
      .applyMatrix4(editor.group.matrixWorld.clone().invert());
  }
  function select(id?: HandleTarget) {
    if (closed) throw new VenueError("DISPOSED", "手柄已释放");
    if (active) cancel();
    cached = undefined;
    selected = undefined;
    group.visible = false;
    if (!id) return;
    const target = structuredClone(id);
    if (
      options.rejectCollisions &&
      typeof target !== "string" &&
      !("entities" in target)
    )
      throw new VenueError(
        "INVALID_ARGUMENT",
        "组件移动请使用宿主校验，碰撞拒绝仅支持实体与组合",
      );
    cached = {
      snapshot: editor.snapshot,
      resolved: resolveTarget(editor.snapshot, target),
    };
    const items = cached.resolved.points;
    const part = typeof target !== "string" && "parts" in target;
    for (const [mesh, axis] of meshes)
      mesh.visible =
        !(part && (axis === "y" || axis === "yaw")) &&
        !(
          axis === "yaw" &&
          options.batchRotation === false &&
          items.length > 1
        );
    group.position.set(0, 0, 0);
    for (const e of items) group.position.add(new Vector3(e.x, e.y, e.z));
    group.position.divideScalar(items.length);
    if (pivot) group.position.set(pivot.x, pivot.y, pivot.z);
    selected = target;
    group.visible = true;
  }
  function pick(ray: Raycaster) {
    if (!group.visible || closed) return;
    group.updateWorldMatrix(true, true);
    const hit = ray.intersectObjects(
      group.children.filter((m) => m.visible),
      false,
    )[0];
    if (hit) return meshes.get(hit.object as Mesh);
  }
  function start(ray: Raycaster, axis?: HandleAxis) {
    const id = selected;
    if (!axis || !id || closed || (axis === "y" && options.vertical === false))
      return;
    if (cached?.snapshot !== editor.snapshot) select(id);
    if (![...meshes].some(([mesh, name]) => mesh.visible && name === axis))
      return;
    const origin = group.position.clone();
    const initial = local(ray);
    const normal =
      axis === "yaw" ? new Vector3(0, 1, 0) : initial.direction.clone();
    if (axis !== "yaw") normal[axis] = 0;
    if (normal.lengthSq() < 1e-10) return;
    const plane = new Plane().setFromNormalAndCoplanarPoint(
      normal.normalize(),
      origin,
    );
    const intersect = (r: Raycaster) => {
      const line = local(r);
      if (Math.abs(line.direction.dot(normal)) < 1e-7) return;
      return line.intersectPlane(plane, new Vector3())?.sub(origin);
    };
    const first = intersect(ray);
    if (!first || (axis === "yaw" && first.lengthSq() < 1e-10)) return;
    const resolved = cached!.resolved;
    const snap = (n: number, spacing: number) =>
      spacing ? Math.round(n / spacing) * spacing : n;
    let pending: SceneCommand | undefined;
    function update(r: Raycaster) {
      const point = intersect(r);
      if (!point || (axis === "yaw" && point.lengthSq() < 1e-10))
        throw new VenueError("INVALID_ARGUMENT", "拖动射线无交点");
      const translation = { x: 0, y: 0, z: 0 };
      let rotation = 0;
      if (axis === "yaw")
        rotation = snap(
          (Math.atan2(
            first!.x * point.z - first!.z * point.x,
            first!.dot(point),
          ) *
            180) /
            Math.PI,
          angleStep,
        );
      else if (axis) translation[axis] = snap(point[axis] - first![axis], step);
      const result = resolved.plan(
        origin,
        translation,
        rotation,
        options.rejectCollisions,
      );
      editor.preview(result.command);
      group.position
        .copy(origin)
        .add(new Vector3(translation.x, translation.y, translation.z));
      pending = result.command;
      return result;
    }
    return {
      update,
      get command() {
        return pending;
      },
    };
  }
  function cancel() {
    if (!active) return;
    active = undefined;
    editor.cancel();
    select(selected);
  }
  return {
    group,
    select,
    pick,
    begin(ray: Raycaster, axis = pick(ray)) {
      if (active) throw new VenueError("CONFLICT", "正在拖动");
      active = start(ray, axis);
      return !!active;
    },
    update(ray: Raycaster) {
      try {
        return active?.update(ray);
      } catch (error) {
        cancel();
        throw error;
      }
    },
    get command() {
      return active?.command;
    },
    cancel,
    commit() {
      if (!active?.command) {
        cancel();
        return;
      }
      try {
        const result = editor.commit(active.command);
        active = undefined;
        select(selected);
        return result;
      } catch (error) {
        cancel();
        throw error;
      }
    },
    dispose() {
      if (closed) return;
      cancel();
      cached = undefined;
      selected = undefined;
      closed = true;
      group.removeFromParent();
      for (const mesh of meshes.keys()) {
        mesh.geometry.dispose();
        for (const material of Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material])
          material.dispose();
      }
      meshes.clear();
      group.clear();
    },
  };
}
