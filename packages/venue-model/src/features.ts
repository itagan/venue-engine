import { polygonBounds } from "@itagan/venue-geometry";
import type { VenueSpatialFeature, SpatialFeatureStyle } from "./scene";
const roles = new Set([
  "boundary",
  "zone",
  "obstacle",
  "corridor",
  "entrance",
  "exit",
]);
function validStyle(s: SpatialFeatureStyle) {
  return (
    !!s &&
    typeof s === "object" &&
    !Array.isArray(s) &&
    [s.fill, s.stroke].every(
      (v) => v === undefined || (typeof v === "string" && v.trim()),
    ) &&
    [s.fillAlpha, s.strokeAlpha].every(
      (v) => v === undefined || (Number.isFinite(v) && v >= 0 && v <= 1),
    ) &&
    (s.dashed === undefined || typeof s.dashed === "boolean") &&
    [s.strokeWidth, s.gapPx].every(
      (v) => v === undefined || (Number.isFinite(v) && v >= 0),
    ) &&
    (s.dashPx === undefined || (Number.isFinite(s.dashPx) && s.dashPx > 0))
  );
}
export function invalidFeature(
  features: VenueSpatialFeature[],
  floors: Set<string>,
) {
  if (!Array.isArray(features)) return -1;
  const ids = new Set<string>();
  for (const [i, f] of features.entries()) {
    const p = f?.position;
    if (
      typeof f?.id !== "string" ||
      !f.id.trim() ||
      ids.has(f.id) ||
      !floors.has(f.floorId) ||
      !roles.has(f.role) ||
      !p ||
      ![p.x, p.y, p.z, f.rotation, f.width, f.depth].every(Number.isFinite) ||
      f.width <= 0 ||
      f.depth <= 0 ||
      (f.height !== undefined &&
        (!Number.isFinite(f.height) || f.height < 0)) ||
      [f.showLabel, f.locked, f.wallBound, f.edgeOnly].some(
        (flag) => flag !== undefined && typeof flag !== "boolean",
      ) ||
      (f.outline !== undefined &&
        (!Array.isArray(f.outline) ||
          !Array.from(f.outline).every(
            (v) => v && [v.x, v.y, v.z].every(Number.isFinite) && v.y === p.y,
          ) ||
          !polygonBounds(
            f.outline.map((v) => ({
              x: (v.x - p.x) * 1000,
              y: (v.z - p.z) * 1000,
            })),
          ))) ||
      (f.style !== undefined && !validStyle(f.style))
    )
      return i;
    ids.add(f.id);
  }
}
