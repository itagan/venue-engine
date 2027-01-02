import { drawDashedPolygon } from "./dashes";
import type { Graphics } from "pixi.js";
import type {
  ReadView,
  VenueDocumentView,
  VenueRoomBounds,
  VenueSpatialFeature,
} from "@itagan/venue-model";
import type { SpatialFeatureStyle, ViewerTheme } from "./theme";

export const DEFAULT_ROOM_STYLE: Required<SpatialFeatureStyle> = {
  fill: "#f8fafc",
  fillAlpha: 0.45,
  stroke: "#64748b",
  strokeWidth: 1.5,
  strokeAlpha: 0.85,
  dashed: false,
  dashPx: 8,
  gapPx: 5,
};

const dashDefaults = { dashPx: 7, gapPx: 4 };
export const DEFAULT_SPATIAL_FEATURE_STYLES: Record<
  VenueSpatialFeature["role"],
  Required<SpatialFeatureStyle>
> = {
  boundary: {
    ...dashDefaults,
    fill: "#f1f5f9",
    fillAlpha: 0,
    stroke: "#64748b",
    strokeWidth: 1.5,
    strokeAlpha: 0.85,
    dashed: true,
  },
  zone: {
    ...dashDefaults,
    fill: "#eff6ff",
    fillAlpha: 0.45,
    stroke: "#60a5fa",
    strokeWidth: 1.2,
    strokeAlpha: 0.8,
    dashed: true,
  },
  obstacle: {
    ...dashDefaults,
    fill: "#cbd5e1",
    fillAlpha: 0.65,
    stroke: "#64748b",
    strokeWidth: 1.2,
    strokeAlpha: 0.9,
    dashed: false,
  },
  corridor: {
    ...dashDefaults,
    fill: "#f1f5f9",
    fillAlpha: 0.7,
    stroke: "#94a3b8",
    strokeWidth: 1,
    strokeAlpha: 0.75,
    dashed: true,
  },
  entrance: {
    ...dashDefaults,
    fill: "#dcfce7",
    fillAlpha: 0.75,
    stroke: "#16a34a",
    strokeWidth: 1.5,
    strokeAlpha: 0.9,
    dashed: false,
  },
  exit: {
    ...dashDefaults,
    fill: "#fee2e2",
    fillAlpha: 0.75,
    stroke: "#dc2626",
    strokeWidth: 1.5,
    strokeAlpha: 0.9,
    dashed: false,
  },
};

function mergeStyle(
  base: Required<SpatialFeatureStyle>,
  override?: SpatialFeatureStyle,
): Required<SpatialFeatureStyle> {
  if (!override) return base;
  return {
    fill: override.fill ?? base.fill,
    fillAlpha: override.fillAlpha ?? base.fillAlpha,
    stroke: override.stroke ?? base.stroke,
    strokeWidth: override.strokeWidth ?? base.strokeWidth,
    strokeAlpha: override.strokeAlpha ?? base.strokeAlpha,
    dashed: override.dashed ?? base.dashed,
    dashPx: override.dashPx ?? base.dashPx,
    gapPx: override.gapPx ?? base.gapPx,
  };
}

function drawPolygonPath(
  gfx: Graphics,
  pts: readonly { x: number; y: number }[],
) {
  gfx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) gfx.lineTo(pts[i]!.x, pts[i]!.y);
  gfx.closePath();
}

function paint(
  g: Graphics,
  pts: { x: number; y: number }[],
  style: Required<SpatialFeatureStyle>,
  px: number,
  edgeOnly = false,
) {
  if (!edgeOnly && style.fillAlpha > 0) {
    drawPolygonPath(g, pts);
    g.fill({ color: style.fill, alpha: style.fillAlpha });
  }
  if (style.strokeAlpha > 0 && style.strokeWidth > 0) {
    if (style.dashed)
      drawDashedPolygon(g, pts, style.dashPx * px, style.gapPx * px);
    else drawPolygonPath(g, pts);
    g.stroke({
      color: style.stroke,
      width: style.strokeWidth * px,
      alpha: style.strokeAlpha,
    });
  }
}

export function roomRectPx(room: VenueRoomBounds, metersPerUnit: number) {
  const w = room.width / metersPerUnit;
  const h = room.depth / metersPerUnit;
  const x = room.origin === "northwest-floor" ? 0 : -w / 2;
  const y = room.origin === "northwest-floor" ? 0 : -h / 2;
  return { x, y, w, h };
}

export function featureCornersPx(
  f: ReadView<VenueSpatialFeature>,
  metersPerUnit: number,
): { x: number; y: number }[] {
  if (f.outline)
    return f.outline.map((p) => ({
      x: p.x / metersPerUnit,
      y: p.z / metersPerUnit,
    }));
  const cx = f.position.x / metersPerUnit;
  const cy = f.position.z / metersPerUnit;
  const hw = f.width / metersPerUnit / 2;
  const hh = f.depth / metersPerUnit / 2;
  const rad = ((f.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corner = (lx: number, ly: number) => ({
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  });
  return [corner(-hw, -hh), corner(hw, -hh), corner(hw, hh), corner(-hw, hh)];
}

export function drawRoomBounds(
  roomLayer: Graphics,
  room: ReadView<VenueRoomBounds> | undefined,
  visible: boolean,
  metersPerUnit: number,
  scaleX: number,
  theme?: ViewerTheme,
) {
  if (!room || !visible || room.width <= 0 || room.depth <= 0) {
    roomLayer.clear();
    roomLayer.visible = false;
    return;
  }
  const style = mergeStyle(DEFAULT_ROOM_STYLE, theme?.room);
  const { x, y, w, h } = roomRectPx(room, metersPerUnit);
  const px = 1 / Math.max(scaleX, 1e-4);
  const pts = [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
  roomLayer.visible = true;
  roomLayer.clear();
  paint(roomLayer, pts, style, px);
}

export function drawSpatialFeatures(
  featuresLayer: Graphics,
  features: readonly ReadView<VenueSpatialFeature>[] | undefined,
  floorId: string,
  visible: boolean,
  metersPerUnit: number,
  scaleX: number,
  theme?: ViewerTheme,
) {
  const list = visible
    ? (features ?? []).filter(
        (f) => f.floorId === floorId && f.width > 0 && f.depth > 0,
      )
    : [];
  if (!list.length) {
    featuresLayer.clear();
    featuresLayer.visible = false;
    return;
  }
  const px = 1 / Math.max(scaleX, 1e-4);
  featuresLayer.visible = true;
  featuresLayer.clear();
  for (const f of list) {
    const base =
      DEFAULT_SPATIAL_FEATURE_STYLES[f.role] ??
      DEFAULT_SPATIAL_FEATURE_STYLES.zone;
    const style = mergeStyle(
      mergeStyle(base, theme?.features?.[f.role]),
      f.style,
    );
    paint(
      featuresLayer,
      featureCornersPx(f, metersPerUnit),
      style,
      px,
      f.edgeOnly,
    );
  }
}

export function drawDocumentSpatialLayers(
  roomLayer: Graphics,
  featuresLayer: Graphics,
  doc: Pick<VenueDocumentView, "room" | "features">,
  floorId: string,
  metersPerUnit: number,
  scaleX: number,
  prevKey: string,
  theme: ViewerTheme | undefined,
  themeVersion: number,
  showRoom: boolean,
  showFeatures: boolean,
): string {
  const key = `${floorId}|${themeVersion}|${showRoom ? 1 : 0}|${showFeatures ? 1 : 0}|${Math.round(scaleX * 100)}`;
  if (key === prevKey) return key;
  drawRoomBounds(roomLayer, doc.room, showRoom, metersPerUnit, scaleX, theme);
  drawSpatialFeatures(
    featuresLayer,
    doc.features,
    floorId,
    showFeatures,
    metersPerUnit,
    scaleX,
    theme,
  );
  return key;
}
