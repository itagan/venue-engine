import {
  BufferGeometry,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  Mesh,
  MeshBasicMaterial,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from "three";
import type { VenueSpatialFeature } from "@itagan/venue-engine/scene";

type SpatialFeatureStyle = NonNullable<VenueSpatialFeature["style"]>;

const DASH_DEFAULTS = { dashPx: 7, gapPx: 4 };
const ROLE_STYLES: Record<
  VenueSpatialFeature["role"],
  Required<SpatialFeatureStyle>
> = {
  boundary: {
    ...DASH_DEFAULTS,
    fill: "#f1f5f9",
    fillAlpha: 0,
    stroke: "#64748b",
    strokeWidth: 1.5,
    strokeAlpha: 0.85,
    dashed: true,
  },
  zone: {
    ...DASH_DEFAULTS,
    fill: "#eff6ff",
    fillAlpha: 0.45,
    stroke: "#60a5fa",
    strokeWidth: 1.2,
    strokeAlpha: 0.8,
    dashed: true,
  },
  obstacle: {
    ...DASH_DEFAULTS,
    fill: "#cbd5e1",
    fillAlpha: 0.65,
    stroke: "#64748b",
    strokeWidth: 1.2,
    strokeAlpha: 0.9,
    dashed: false,
  },
  corridor: {
    ...DASH_DEFAULTS,
    fill: "#f1f5f9",
    fillAlpha: 0.7,
    stroke: "#94a3b8",
    strokeWidth: 1,
    strokeAlpha: 0.75,
    dashed: true,
  },
  entrance: {
    ...DASH_DEFAULTS,
    fill: "#dcfce7",
    fillAlpha: 0.75,
    stroke: "#16a34a",
    strokeWidth: 1.5,
    strokeAlpha: 0.9,
    dashed: false,
  },
  exit: {
    ...DASH_DEFAULTS,
    fill: "#fee2e2",
    fillAlpha: 0.75,
    stroke: "#dc2626",
    strokeWidth: 1.5,
    strokeAlpha: 0.9,
    dashed: false,
  },
};

function resolveStyle(f: VenueSpatialFeature): Required<SpatialFeatureStyle> {
  const base = ROLE_STYLES[f.role];
  const o = f.style;
  if (!o) return base;
  return {
    fill: o.fill ?? base.fill,
    fillAlpha: o.fillAlpha ?? base.fillAlpha,
    stroke: o.stroke ?? base.stroke,
    strokeWidth: o.strokeWidth ?? base.strokeWidth,
    strokeAlpha: o.strokeAlpha ?? base.strokeAlpha,
    dashed: o.dashed ?? base.dashed,
    dashPx: o.dashPx ?? base.dashPx,
    gapPx: o.gapPx ?? base.gapPx,
  };
}

function featureRing(f: VenueSpatialFeature): { x: number; z: number }[] {
  if (f.outline && f.outline.length >= 3) {
    return f.outline.map((p) => ({ x: p.x, z: p.z }));
  }
  const hw = f.width / 2,
    hd = f.depth / 2;
  const a = (f.rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([lx, lz]) => ({
    x: f.position.x + c * lx - s * lz,
    z: f.position.z + s * lx + c * lz,
  }));
}

export interface FeatureLabelAnchor {
  id: string;
  floorId: string;
  text: string;
  position: { x: number; y: number; z: number };
}

/**
 * Build closed spatial reference area meshes and outlines for one floor.
 * All geometries and materials are registered in `owned` for deterministic disposal.
 */
export function buildFloorFeatures(
  features: readonly VenueSpatialFeature[],
  elevation: number,
  layer: Group,
  owned: Set<{ dispose(): void }>,
): FeatureLabelAnchor[] {
  const anchors: FeatureLabelAnchor[] = [];
  for (const f of features) {
    const ring = featureRing(f);
    if (ring.length < 3) continue;
    const style = resolveStyle(f);
    const y =
      (Number.isFinite(f.position.y) ? f.position.y : elevation) + 0.004;

    if (!f.edgeOnly && style.fillAlpha > 0) {
      // Shape lives in XY; rotateX(-PI/2) maps (x, y) -> (x, 0, -y), so pass (x, -z).
      const shape = new Shape(ring.map((p) => new Vector2(p.x, -p.z)));
      const geo = new ShapeGeometry(shape).rotateX(-Math.PI / 2);
      const mat = new MeshBasicMaterial({
        color: style.fill,
        transparent: style.fillAlpha < 1,
        opacity: style.fillAlpha,
        side: DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      owned.add(geo);
      owned.add(mat);
      const mesh = new Mesh(geo, mat);
      mesh.position.y = y;
      mesh.name = "venue-feature-fill:" + f.id;
      mesh.userData = {
        featureId: f.id,
        role: f.role,
        fillAlpha: style.fillAlpha,
      };
      mesh.raycast = () => {};
      mesh.renderOrder = -500;
      layer.add(mesh);
    }

    if (style.strokeAlpha > 0 && style.strokeWidth > 0) {
      const pts = ring.map((p) => new Vector3(p.x, y + 0.002, p.z));
      pts.push(pts[0].clone());
      const geo = new BufferGeometry().setFromPoints(pts);
      const mat = style.dashed
        ? new LineDashedMaterial({
            color: style.stroke,
            transparent: style.strokeAlpha < 1,
            opacity: style.strokeAlpha,
            dashSize: Math.max(0.05, style.dashPx * 0.05),
            gapSize: Math.max(0.02, style.gapPx * 0.05),
            linewidth: style.strokeWidth,
            depthWrite: false,
          })
        : new LineBasicMaterial({
            color: style.stroke,
            transparent: style.strokeAlpha < 1,
            opacity: style.strokeAlpha,
            linewidth: style.strokeWidth,
            depthWrite: false,
          });
      owned.add(geo);
      owned.add(mat);
      const line = new Line(geo, mat);
      if (style.dashed) line.computeLineDistances();
      line.name = "venue-feature-stroke:" + f.id;
      line.userData = {
        featureId: f.id,
        role: f.role,
        dashed: style.dashed,
        strokeWidth: style.strokeWidth,
      };
      line.raycast = () => {};
      line.renderOrder = -499;
      layer.add(line);
    }

    if (f.showLabel !== false && f.name.trim()) {
      let sx = 0,
        sz = 0;
      for (const p of ring) {
        sx += p.x;
        sz += p.z;
      }
      anchors.push({
        id: f.id,
        floorId: f.floorId,
        text: f.name.trim(),
        position: { x: sx / ring.length, y: y + 0.05, z: sz / ring.length },
      });
    }
  }
  return anchors;
}
