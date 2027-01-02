import {
  createSceneInput,
  type SceneInputOptions,
} from "@itagan/venue-engine/interaction";
import {
  Box3,
  Frustum,
  Raycaster,
  Vector2,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
  Vector4,
  Matrix4,
  type Camera,
  type Group,
} from "three";
import {
  createMarkerStore,
  findSceneFocus,
  type SceneTarget,
  type ProjectedMarker,
  createSceneInteraction,
  VenueError,
  visibleEntities,
  type MarkerOptions,
  type VenueMarker,
  type VenueDocumentView,
} from "@itagan/venue-engine/scene";

type Images = ReadonlyMap<string, HTMLImageElement | HTMLCanvasElement>;

/** Attach only host-approved images. Planes never participate in picking or label occlusion. */
export function createPlans(
  doc: VenueDocumentView,
  floors: Map<string, Group>,
) {
  const meshes: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
  function clear() {
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    meshes.length = 0;
  }
  return {
    clear,
    set(images: Images) {
      clear();
      for (const u of doc.underlays ?? []) {
        const image = images.get(u.url);
        if (!image) continue;
        const map = new Texture(image);
        map.colorSpace = SRGBColorSpace;
        map.needsUpdate = true;
        const mesh = new Mesh(
          new PlaneGeometry(u.width, u.depth).rotateX(-Math.PI / 2),
          new MeshBasicMaterial({
            map,
            transparent: true,
            opacity: u.opacity ?? 1,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
            toneMapped: false,
          }),
        );
        mesh.rotation.y = (-(u.rotation ?? 0) * Math.PI) / 180;
        mesh.position.set(
          u.position?.x ?? 0,
          u.position?.y ??
            doc.floors.find((f) => f.id === u.floorId)!.elevation,
          u.position?.z ?? 0,
        );
        mesh.raycast = () => {};
        mesh.renderOrder = -10000 + meshes.length;
        floors.get(u.floorId)!.add(mesh);
        meshes.push(mesh);
      }
    },
  };
}

/** The editor can swap its internal model. Keep sparse marker requests outside that model. */
export function createAnnotations(
  group: Group,
  current: () => VenueDocumentView,
  activeFloor: () => string | undefined,
  check: () => void,
  pick: (
    ray: Raycaster,
  ) => { seatId?: string; entityId: string; partId?: string } | undefined,
  editable = false,
) {
  let doc: VenueDocumentView | undefined;
  let store: ReturnType<typeof createMarkerStore> | undefined;
  const requests = new Map<string, VenueMarker>();
  // Editors maintain reverse references only for anchors that have markers.
  const attached = editable ? new Map<string, Set<string>>() : undefined;
  let entities: Map<string, VenueDocumentView["entities"][number]> | undefined;
  function link(id: string, m: VenueMarker | null) {
    if (!attached) return;
    const a = requests.get(id)?.anchor;
    if (a && a.kind !== "point") {
      const set = attached.get(a.id);
      set?.delete(id);
      if (!set?.size) attached.delete(a.id);
    }
    const b = m?.anchor;
    if (b && b.kind !== "point") {
      let set = attached.get(b.id);
      if (!set) attached.set(b.id, (set = new Set()));
      set.add(id);
    }
  }
  let captions: VenueDocumentView["entities"] = [];
  const input = createSceneInput<SceneTarget>(check);
  let focusPins: ProjectedMarker[] = [];
  function invalidate() {
    focusPins = [];
    interaction.frame();
    input.reset();
  }
  const interaction = createSceneInteraction(check, (id) => store?.anchor(id));
  function pickTarget(x: number, y: number, ray: Raycaster) {
    return interaction.resolve(x, y, () => {
      const hit = pick(ray);
      if (!hit) return;
      if (hit.seatId)
        return { kind: "seat", id: hit.seatId, entityId: hit.entityId };
      return { kind: "entity", id: hit.entityId, partId: hit.partId };
    });
  }
  function ensure() {
    check();
    const next = current();
    if (doc !== next) {
      doc = next;
      indexed = false;
      entities = undefined;
      store?.clear();
      store = undefined;
      captions = visibleEntities(next).filter((e) => e.kind === "text");
    }
    return next;
  }
  // Reuse stable seat indices across drag previews. Reindex only after a structural change.
  let indices: Map<string, number> | undefined;
  let indexed = false;
  function markers() {
    const next = ensure();
    if (!store) {
      function seat(id: string) {
        const seats = current().seats;
        let i = indices?.get(id);
        if (i !== undefined && seats[i]?.id === id) return seats[i];
        if (!indexed) {
          indices = new Map(seats.map((s, index) => [s.id, index]));
          indexed = true;
          i = indices.get(id);
        }
        return i === undefined ? undefined : seats[i];
      }
      entities = new Map(next.entities.map((e) => [e.id, e]));
      store = createMarkerStore(next, seat, entities);
      // Missing anchors remain dormant until undo restores the object.
      store.update(
        [...requests].filter(([, m]) => {
          const a = m.anchor;
          return (
            a.kind === "point" ||
            (a.kind === "seat" ? !!seat(a.id) : entities!.has(a.id))
          );
        }),
      );
    }
    return store;
  }
  function patch(
    changes: Iterable<readonly [string, VenueMarker | null]>,
    replace = false,
  ) {
    const batch = [...changes];
    if (markers().update(batch, replace)) invalidate();
    if (replace) {
      requests.clear();
      attached?.clear();
    }
    for (const [id, m] of batch) {
      link(id, m);
      if (m)
        requests.set(id, {
          ...m,
          anchor: { ...m.anchor },
          offset: m.offset && { ...m.offset },
        });
      else requests.delete(id);
    }
  }
  function projector(
    camera: Camera,
    width: number,
    height: number,
    limit: number,
  ) {
    const unit = ensure().presentation?.metersPerUnit ?? 0.03;
    if (
      ![width, height].every((n) => Number.isFinite(n) && n > 0) ||
      !Number.isSafeInteger(limit) ||
      limit < 0
    )
      throw new VenueError("INVALID_ARGUMENT", "投影视口或数量无效");
    group.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    const clip = new Matrix4()
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(group.matrixWorld);
    const p = new Vector4();
    const factor =
      (height *
        camera.projectionMatrix.elements[5] *
        unit *
        group.matrixWorld.getMaxScaleOnAxis()) /
      2;
    const floor = activeFloor();
    const point = ({
      x,
      y = 0,
      z,
      floorId,
    }: {
      x: number;
      y?: number;
      z: number;
      floorId: string;
    }) => {
      if (floor !== undefined && floorId !== floor) return;
      p.set(x, y, z, 1).applyMatrix4(clip);
      // A top-down camera rotation can place an exact edge a few ulps outside
      // the frustum. Clamp that roundoff before the shared CSS viewport check.
      if (
        p.w <= 0 ||
        Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) >
          p.w * (1 + 1e-12)
      )
        return;
      return {
        x: Math.min(width, Math.max(0, ((1 + p.x / p.w) * width) / 2)),
        y: Math.min(height, Math.max(0, ((1 - p.y / p.w) * height) / 2)),
        scale: factor / p.w,
      };
    };
    return { point, clip };
  }
  return {
    invalidate,
    // A pose change keeps topology and visibility. Structural changes still
    // reconstruct the index lazily, so deletion and undo restore dormant pins.
    poses(previous: VenueDocumentView, next: VenueDocumentView) {
      if (doc !== previous) return;
      doc = next;
      const changes = new Map<string, VenueMarker>();
      const mark = (id: string) =>
        attached
          ?.get(id)
          ?.forEach((key) => changes.set(key, requests.get(key)!));
      return {
        moved(id: string, e?: VenueDocumentView["entities"][number]) {
          if (e) entities?.set(id, e);
          mark(id);
        },
        finish() {
          if (changes.size) store?.update(changes);
          if (captions.length)
            captions = visibleEntities(next).filter((e) => e.kind === "text");
        },
      };
    },
    clear() {
      input.destroy();
      focusPins = [];
      interaction.clear();
      requests.clear();
      attached?.clear();
      indexed = false;
      indices = undefined;
      entities = undefined;
      store?.clear();
      store = undefined;
      captions = [];
      doc = undefined;
    },
    api: {
      ...interaction.api,
      onInteraction: input.onInteraction,
      resetInput: () => input.reset(),
      bindInput(
        canvas: HTMLCanvasElement,
        camera: Camera,
        options: SceneInputOptions = {},
      ) {
        const ray = new Raycaster(),
          ndc = new Vector2();
        return input.attach(canvas, {
          ...options,
          pick(e) {
            const rect = canvas.getBoundingClientRect();
            const u = (e.clientX - rect.left) / rect.width,
              v = (e.clientY - rect.top) / rect.height;
            if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return;
            camera.updateWorldMatrix(true, false);
            ray.setFromCamera(ndc.set(u * 2 - 1, 1 - v * 2), camera);
            return pickTarget(
              u * canvas.clientWidth,
              v * canvas.clientHeight,
              ray,
            );
          },
          activate: interaction.dispatch,
          navigate(from, key) {
            const w = canvas.clientWidth,
              h = canvas.clientHeight;
            if (!w || !h) return;
            const project = projector(camera, w, h, 0);
            const next = ensure();
            return findSceneFocus(w, h, from, key, (offer) => {
              for (const pin of focusPins) {
                const anchor = store?.anchor(pin.id);
                if (anchor)
                  offer(pin.x, pin.y, { kind: "marker", id: pin.id, anchor });
              }
              const owners = new Set<string>();
              for (const e of visibleEntities(next)) {
                if (
                  e.spatial?.pickable === false ||
                  e.kind === "boundary" ||
                  e.kind === "text"
                )
                  continue;
                owners.add(e.id);
                if (e.kind === "rows") continue;
                const point = project.point({
                  ...e.position,
                  floorId: e.floorId,
                });
                if (point)
                  offer(point.x, point.y, {
                    kind: "entity",
                    id: e.id,
                    entityKind: e.kind,
                  });
              }
              for (const seat of next.seats) {
                if (!owners.has(seat.entityId)) continue;
                const point = project.point({
                  ...seat.position,
                  floorId: seat.floorId,
                });
                if (point)
                  offer(point.x, point.y, {
                    kind: "seat",
                    id: seat.id,
                    entityId: seat.entityId,
                  });
              }
            });
          },
        });
      },
      pickTarget,
      activateTarget: (x: number, y: number, ray: Raycaster) =>
        interaction.dispatch(pickTarget(x, y, ray)),
      setMarkers(items: readonly VenueMarker[]) {
        patch(
          items.map((m) => [m?.id, m] as const),
          true,
        );
      },
      patchMarkers(changes: Iterable<readonly [string, VenueMarker | null]>) {
        patch(changes);
      },
      projectMarkers(
        camera: Camera,
        width: number,
        height: number,
        options: MarkerOptions = {},
        measure: (label: string) => number = (label) =>
          Array.from(label).length * 12,
      ) {
        const project = projector(camera, width, height, options.limit ?? 100);
        if (!Number.isFinite(options.gap ?? 4) || (options.gap ?? 4) < 0)
          throw new VenueError("INVALID_ARGUMENT", "标记间距无效");
        if (!requests.size) return [];
        const frustum = new Frustum().setFromProjectionMatrix(project.clip);
        const box = new Box3();
        const result = markers().project(
          {
            width,
            height,
            floorId: activeFloor(),
            originX: 0,
            originY: 0,
            scale: 1,
          },
          options,
          measure,
          project.point,
          (x, z, size, minY, maxY) => {
            box.min.set(x, minY, z);
            box.max.set(x + size, maxY, z + size);
            return frustum.intersectsBox(box.expandByScalar(1e-7));
          },
        );
        interaction.frame(result);
        focusPins = result.filter((p) => p.interactive).map((p) => ({ ...p }));
        return result;
      },
      /** Billboard text stays upright. Rotation is available to hosts drawing oriented labels. */
      projectText(camera: Camera, width: number, height: number, limit = 200) {
        const project = projector(camera, width, height, limit);
        const result: {
          id: string;
          text: string;
          x: number;
          y: number;
          color: string;
          fontSize: number;
          rotation: number;
          maxWidth: number;
        }[] = [];
        for (const e of captions) {
          if (result.length >= limit) break;
          const point = project.point({ ...e.position, floorId: e.floorId });
          if (!point) continue;
          const style = e.appearance;
          result.push({
            id: e.id,
            text: style?.caption ?? e.name,
            x: point.x,
            y: point.y,
            color: style?.color ?? "#193c40",
            fontSize: (style?.fontSize || 14) * point.scale,
            rotation: e.rotation,
            maxWidth:
              (e.width * point.scale) /
              (doc!.presentation?.metersPerUnit ?? 0.03),
          });
        }
        return result;
      },
    },
  };
}
