import { Container, Graphics, Text } from "pixi.js";
import { gridStep } from "@itagan/venue-geometry";
import type { VenueSeat } from "@itagan/venue-model";
import type { CameraContainer } from "./camera";
import type { RouteOverlay, SeatOverlay } from "./viewer";
import { DEFAULT_FONT_FAMILY, type ViewerTheme } from "./theme";

export function sameOverlay(a: SeatOverlay | undefined, b: SeatOverlay) {
  return (
    !!a &&
    a.label === b.label &&
    a.labelColor === b.labelColor &&
    a.ringColor === b.ringColor &&
    a.badgeColor === b.badgeColor
  );
}

export function drawViewerGrid(
  gridLayer: Graphics,
  view: CameraContainer | undefined,
  showGrid: boolean,
  screenWidth: number,
  screenHeight: number,
  metersPerUnit: number,
  gridColor: string,
  prevKey: string,
): string {
  if (!view || !showGrid) {
    gridLayer.visible = false;
    return "";
  }
  const scaleX = view.scale.x || 1;
  const worldPerPx = metersPerUnit / scaleX;
  const stepM = gridStep(worldPerPx, 36);
  const stepPx = stepM / metersPerUnit;
  const minX = Math.floor(-view.x / scaleX / stepPx) * stepPx - stepPx;
  const minY = Math.floor(-view.y / scaleX / stepPx) * stepPx - stepPx;
  const maxX =
    Math.ceil((screenWidth - view.x) / scaleX / stepPx) * stepPx + stepPx;
  const maxY =
    Math.ceil((screenHeight - view.y) / scaleX / stepPx) * stepPx + stepPx;
  const key = `${gridColor}|${stepPx}|${minX}|${minY}|${maxX}|${maxY}`;
  if (key === prevKey) {
    gridLayer.visible = true;
    return key;
  }
  gridLayer.visible = true;
  gridLayer.clear();
  const strokeW = Math.max(0.75 / scaleX, 0.5);
  for (let x = minX; x <= maxX; x += stepPx) {
    gridLayer.moveTo(x, minY).lineTo(x, maxY);
  }
  for (let y = minY; y <= maxY; y += stepPx) {
    gridLayer.moveTo(minX, y).lineTo(maxX, y);
  }
  gridLayer.stroke({ color: gridColor, width: strokeW, alpha: 0.7 });
  return key;
}

export function drawViewerRoutes(
  routeLayer: Graphics,
  view: CameraContainer | undefined,
  routes: readonly RouteOverlay[],
  routeVersion: number,
  metersPerUnit: number,
  prevKey: string,
  defaultColor = "#1769ed",
): string {
  if (!view || routes.length === 0) {
    routeLayer.visible = false;
    return "";
  }
  const scaleX = view.scale.x || 1;
  const key = `${defaultColor}|${routeVersion}|${Math.round(scaleX * 100)}`;
  if (key === prevKey) {
    routeLayer.visible = true;
    return key;
  }
  routeLayer.visible = true;
  routeLayer.clear();
  const px = 1 / scaleX;
  for (const r of routes) {
    if (r.points.length < 2) continue;
    const color = r.color ?? defaultColor;
    const width = (r.width ?? 2.5) * px;
    if (r.dashed) {
      const dash = 8 * px;
      const gap = 5 * px;
      for (let i = 1; i < r.points.length; i++) {
        const a = r.points[i - 1]!;
        const b = r.points[i]!;
        const ax = a.x / metersPerUnit;
        const ay = a.z / metersPerUnit;
        const bx = b.x / metersPerUnit;
        const by = b.z / metersPerUnit;
        const len = Math.hypot(bx - ax, by - ay);
        if (len <= 0) continue;
        const ux = (bx - ax) / len;
        const uy = (by - ay) / len;
        for (let d = 0; d < len; d += dash + gap) {
          const end = Math.min(len, d + dash);
          routeLayer
            .moveTo(ax + ux * d, ay + uy * d)
            .lineTo(ax + ux * end, ay + uy * end);
        }
      }
    } else {
      routeLayer.moveTo(
        r.points[0]!.x / metersPerUnit,
        r.points[0]!.z / metersPerUnit,
      );
      for (let i = 1; i < r.points.length; i++) {
        routeLayer.lineTo(
          r.points[i]!.x / metersPerUnit,
          r.points[i]!.z / metersPerUnit,
        );
      }
    }
    routeLayer.stroke({ color, width, cap: "round", join: "round" });
    if (r.startMarker) {
      routeLayer
        .circle(
          r.points[0]!.x / metersPerUnit,
          r.points[0]!.z / metersPerUnit,
          5 * px,
        )
        .fill(color);
    }
    if (r.endMarker) {
      const last = r.points[r.points.length - 1]!;
      routeLayer
        .circle(last.x / metersPerUnit, last.z / metersPerUnit, 5.5 * px)
        .fill("#ffffff")
        .stroke({ color, width: 2 * px });
    }
  }
  return key;
}

export function drawViewerOverlays(
  overlayLayer: Container,
  overlayGfx: Graphics,
  overlayLabels: Container,
  view: CameraContainer | undefined,
  overlays: ReadonlyMap<string, SeatOverlay>,
  overlayVersion: number,
  floor: string,
  overscan: number,
  screenWidth: number,
  screenHeight: number,
  metersPerUnit: number,
  getSeat: (id: string) => Readonly<VenueSeat> | undefined,
  theme: ViewerTheme,
  prevKey: string,
  labelMinScale = 0.85,
): string {
  if (!view || overlays.size === 0) {
    overlayLayer.visible = false;
    return "";
  }
  const scaleX = view.scale.x || 1;
  const showLabels = scaleX >= labelMinScale;
  const unitSize = overscan / scaleX;
  const edge = (px: number) => Math.floor(px / overscan) * unitSize;
  const minX = edge(-view.x) - unitSize;
  const minY = edge(-view.y) - unitSize;
  const maxX = edge(screenWidth - view.x) + 2 * unitSize;
  const maxY = edge(screenHeight - view.y) + 2 * unitSize;
  const fontFamily = theme.fontFamily ?? DEFAULT_FONT_FAMILY;
  const defaultLabelColor = theme.overlayLabelColor ?? "#17314d";
  const key = `${floor}|${overlayVersion}|${fontFamily}|${defaultLabelColor}|${showLabels ? 1 : 0}|${minX}|${minY}|${maxX}|${maxY}`;
  if (key === prevKey) {
    overlayLayer.visible = true;
    return key;
  }
  overlayLayer.visible = true;
  overlayGfx.clear();
  const px = 1 / scaleX;
  const strokeW = Math.min(3, Math.max(1.2, 2 * px));
  // Pool existing Text nodes instead of destroying/recreating on every overlay patch.
  const pool = overlayLabels.children as Text[];
  let used = 0;
  for (const [id, ov] of overlays) {
    const seat = getSeat(id);
    if (!seat || seat.floorId !== floor) continue;
    const sx = seat.position.x / metersPerUnit;
    const sy = seat.position.z / metersPerUnit;
    if (sx < minX || sx > maxX || sy < minY || sy > maxY) continue;
    if (ov.ringColor) {
      overlayGfx
        .circle(sx, sy, 11)
        .stroke({ color: ov.ringColor, width: strokeW });
    }
    if (ov.badgeColor) {
      overlayGfx.circle(sx + 7, sy - 7, 3.5).fill(ov.badgeColor);
    }
    if (showLabels && ov.label) {
      const fill = ov.labelColor ?? defaultLabelColor;
      let text = pool[used];
      if (!text) {
        text = new Text({
          text: ov.label,
          style: { fontFamily, fontSize: 9, fill },
        });
        text.anchor.set(0.5, 0);
        overlayLabels.addChild(text);
      } else {
        if (text.text !== ov.label) text.text = ov.label;
        if (text.style.fontFamily !== fontFamily)
          text.style.fontFamily = fontFamily;
        if (text.style.fill !== fill) text.style.fill = fill;
        text.visible = true;
      }
      text.position.set(sx, sy + 11);
      used++;
    }
  }
  for (let i = used; i < pool.length; i++) pool[i]!.visible = false;
  return key;
}
