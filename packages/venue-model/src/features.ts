import { polygonBounds, VenueError } from "@itagan/venue-geometry";
import type {
  ReadView,
  VenueSpatialFeature,
  SpatialFeatureStyle,
} from "./scene";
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
// Keep the public string validators non-throwing. Construction and editing
// additionally identify the invalid object without echoing its contents.
export function invalidFeature(
  features: readonly ReadView<VenueSpatialFeature>[],
  floors: Set<string>,
  strict = false,
) {
  function fail(i: number, reason: string) {
    if (strict)
      throw new VenueError("INVALID_DOCUMENT", "空间要素无效", {
        path: i < 0 ? "features" : "features[" + i + "]",
        featureId:
          typeof features?.[i]?.id === "string" ? features[i].id : undefined,
        reason,
      });
    return i;
  }
  if (!Array.isArray(features)) return fail(-1, "features");
  const ids = new Set<string>();
  for (const [i, f] of features.entries()) {
    const p = f?.position;
    if (typeof f?.id !== "string" || !f.id.trim() || ids.has(f.id))
      return fail(i, "id");
    if (!floors.has(f.floorId)) return fail(i, "floorId");
    if (!roles.has(f.role)) return fail(i, "role");
    if (!p || ![p.x, p.y, p.z].every(Number.isFinite))
      return fail(i, "position");
    if (
      ![f.rotation, f.width, f.depth].every(Number.isFinite) ||
      f.width <= 0 ||
      f.depth <= 0 ||
      (f.height !== undefined && (!Number.isFinite(f.height) || f.height < 0))
    )
      return fail(i, "bounds");
    if (
      [f.showLabel, f.locked, f.wallBound, f.edgeOnly].some(
        (flag) => flag !== undefined && typeof flag !== "boolean",
      )
    )
      return fail(i, "flag");
    const ring = f.outline;
    if (ring !== undefined) {
      if (!Array.isArray(ring) || ring.length < 3)
        return fail(i, "outline.length");
      const points = [];
      for (const v of ring) {
        if (!v || ![v.x, v.y, v.z].every(Number.isFinite) || v.y !== p.y)
          return fail(i, "outline.point");
        points.push({ x: (v.x - p.x) * 1000, y: (v.z - p.z) * 1000 });
      }
      if (!polygonBounds(points)) return fail(i, "outline.geometry");
    }
    if (f.style !== undefined && !validStyle(f.style)) return fail(i, "style");
    ids.add(f.id);
  }
}
