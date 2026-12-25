import {
  BoxGeometry,
  ExtrudeGeometry,
  Path,
  Shape,
  Vector2,
  type BufferGeometry,
  type InstancedMesh,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type {
  Position3,
  VenueEntity,
  VenueSeat,
} from "@itagan/venue-engine/scene";

export interface ThreeHit {
  floorId: string;
  entityId: string;
  seatId?: string;
  partId?: string;
}

export interface ThreeAssetSpec {
  /** 归一化单位模型，原点位于包围盒中心。调用方拥有资源的释放权。 */
  geometry: BufferGeometry;
  material?: Material;
}

export type ThreeInstance = ThreeHit & {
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

export function chairGeometry(): BufferGeometry {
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

export function extrudeEntitySolid(
  entity: VenueEntity,
  cos: number,
  sin: number,
): BufferGeometry {
  const toLocal2 = (p: { x: number; z: number }) => {
    const x = p.x - entity.position.x,
      z = p.z - entity.position.z;
    return new Vector2(
      (cos * x + sin * z) / entity.width,
      (sin * x - cos * z) / entity.depth,
    );
  };
  const shape = new Shape(entity.outline!.map(toLocal2));
  for (const hole of entity.holes ?? []) {
    shape.holes.push(new Path(hole.map(toLocal2)));
  }
  return new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })
    .rotateX(-Math.PI / 2)
    .translate(0, -0.5, 0);
}

export function writeInstanceMatrix(
  scratch: Object3D,
  mesh: InstancedMesh,
  index: number,
  item: ThreeInstance,
) {
  scratch.position.set(
    item.position.x,
    item.position.y + item.height / 2,
    item.position.z,
  );
  scratch.rotation.y = (-item.rotation * Math.PI) / 180;
  scratch.scale.set(item.width, item.height, item.depth);
  scratch.updateMatrix();
  mesh.setMatrixAt(index, scratch.matrix);
}

/**
 * Resolve the matching asset key for an entity in `assets`.
 * Priority:
 * 1. Explicit `assetKey(entity)` callback result (if present in `assets`)
 * 2. Exact `entity.kind` (including `x-*` custom kinds)
 * 3. `entity.extension?.type`
 * 4. `entity.appearance?.objectType`
 * Returns `undefined` when no slot matches (falls back to built-in geometry).
 */
export function resolveEntityAssetKey(
  entity: VenueEntity,
  assets: ReadonlyMap<string, ThreeAssetSpec> | undefined,
  assetKey?: (source: VenueSeat | VenueEntity) => string | undefined,
): string | undefined {
  if (!assets || assets.size === 0) return undefined;
  const explicit = assetKey?.(entity);
  if (explicit !== undefined && assets.has(explicit)) return explicit;
  if (assets.has(entity.kind)) return entity.kind;
  const extType = entity.extension?.type;
  if (extType !== undefined && assets.has(extType)) return extType;
  const objType = entity.appearance?.objectType;
  if (objType !== undefined && assets.has(objType)) return objType;
  return undefined;
}
