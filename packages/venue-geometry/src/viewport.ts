import type { Viewport } from "./fit";

/**
 * 视口剔除：仅保留与当前视口（含余量比例，默认 25%）相交的对象。
 * 纯渲染过滤，不修改命中索引、统计或业务身份。
 */
export function viewportCull<
  T extends { minX: number; maxX: number; minZ: number; maxZ: number },
>(objects: readonly T[], view: Viewport, marginFraction = 0.25): readonly T[] {
  if (
    ![view.x, view.z, view.width, view.depth, marginFraction].every(
      Number.isFinite,
    ) ||
    view.width <= 0 ||
    view.depth <= 0
  )
    return objects;
  const margin = Math.max(0, marginFraction);
  const mx = view.width * margin;
  const mz = view.depth * margin;
  const minX = view.x - mx;
  const maxX = view.x + view.width + mx;
  const minZ = view.z - mz;
  const maxZ = view.z + view.depth + mz;
  return objects.filter(
    (o) => o.maxX >= minX && o.minX <= maxX && o.maxZ >= minZ && o.minZ <= maxZ,
  );
}
