import {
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
  VenueError,
  visibleEntities,
  type MarkerOptions,
  type VenueMarker,
  type VenueDocument,
} from "@itagan/venue-engine/scene";

type Images = ReadonlyMap<string, HTMLImageElement | HTMLCanvasElement>;

/** Attach only host-approved images. Planes never participate in picking or label occlusion. */
export function createPlans(doc: VenueDocument, floors: Map<string, Group>) {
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
  current: () => VenueDocument,
  activeFloor: () => string | undefined,
  check: () => void,
) {
  let doc: VenueDocument | undefined;
  let store: ReturnType<typeof createMarkerStore> | undefined;
  const requests = new Map<string, VenueMarker>();
  let captions: VenueDocument["entities"] = [];
  function ensure() {
    check();
    const next = current();
    if (doc !== next) {
      doc = next;
      indexed = false;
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
        let i = indices?.get(id);
        if (i !== undefined && next.seats[i]?.id === id) return next.seats[i];
        if (!indexed) {
          indices = new Map(next.seats.map((s, index) => [s.id, index]));
          indexed = true;
          i = indices.get(id);
        }
        return i === undefined ? undefined : next.seats[i];
      }
      const entities = new Set(next.entities.map((e) => e.id));
      store = createMarkerStore(next, seat);
      // Missing anchors remain dormant until undo restores the object.
      store.update(
        [...requests].filter(([, m]) => {
          const a = m.anchor;
          return (
            a.kind === "point" ||
            (a.kind === "seat" ? !!seat(a.id) : entities.has(a.id))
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
    markers().update(batch, replace);
    if (replace) requests.clear();
    for (const [id, m] of batch) {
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
    return ({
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
        Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) > p.w * (1 + 1e-12)
      )
        return;
      return {
        x: Math.min(width, Math.max(0, ((1 + p.x / p.w) * width) / 2)),
        y: Math.min(height, Math.max(0, ((1 - p.y / p.w) * height) / 2)),
        scale: factor / p.w,
      };
    };
  }
  return {
    clear() {
      requests.clear();
      indexed = false;
      indices = undefined;
      store?.clear();
      store = undefined;
      captions = [];
      doc = undefined;
    },
    api: {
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
        return markers().project(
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
          project,
        );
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
          const point = project({ ...e.position, floorId: e.floorId });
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
