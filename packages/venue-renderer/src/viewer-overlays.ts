import type { ReadView } from "@itagan/venue-model";
import { Container, Graphics, Sprite, Text } from "pixi.js";
import { gridStep } from "@itagan/venue-geometry";
import { copyOverlay, sameOverlay } from "@itagan/venue-model/seat-state";
import type { VenueSeat } from "@itagan/venue-model";
import type { CameraContainer } from "./camera";
import type { OverlayIconCache } from "./icon-cache";
import type { RouteOverlay, SeatOverlay } from "./viewer";
import { DEFAULT_FONT_FAMILY, type ViewerTheme } from "./theme";

export function drawMarqueeRect(
  layer: Graphics,
  rect: { x: number; y: number; width: number; height: number } | undefined,
  style?: {
    fill?: string;
    fillAlpha?: number;
    stroke?: string;
    strokeWidth?: number;
  },
) {
  layer.clear();
  if (!rect || (rect.width <= 0 && rect.height <= 0)) {
    layer.visible = false;
    return;
  }
  layer.visible = true;
  layer
    .rect(rect.x, rect.y, rect.width, rect.height)
    .fill({
      color: style?.fill ?? "#2563eb",
      alpha: style?.fillAlpha ?? 0.14,
    })
    .stroke({
      color: style?.stroke ?? "#2563eb",
      width: style?.strokeWidth ?? 1.5,
    });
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
  const left = Math.floor(-view.x / scaleX / stepPx) - 1;
  const top = Math.floor(-view.y / scaleX / stepPx) - 1;
  const right = Math.ceil((screenWidth - view.x) / scaleX / stepPx) + 1;
  const bottom = Math.ceil((screenHeight - view.y) / scaleX / stepPx) + 1;
  // Skip grids that cannot be represented or would overwhelm a single frame.
  if (
    ![left, top, right, bottom].every(Number.isSafeInteger) ||
    !(stepPx > 0 && Number.isFinite(stepPx)) ||
    right - left > 10000 ||
    bottom - top > 10000
  ) {
    gridLayer.visible = false;
    return "";
  }
  const strokeW = Math.max(0.75 / scaleX, 0.5);
  const key = `${gridColor}|${stepPx}|${strokeW}|${left}|${top}|${right}|${bottom}`;
  if (key === prevKey) {
    gridLayer.visible = true;
    return key;
  }
  gridLayer.visible = true;
  gridLayer.clear();
  for (let i = left; i <= right; i++) {
    const x = i * stepPx;
    gridLayer.moveTo(x, top * stepPx).lineTo(x, bottom * stepPx);
  }
  for (let j = top; j <= bottom; j++) {
    const y = j * stepPx;
    gridLayer.moveTo(left * stepPx, y).lineTo(right * stepPx, y);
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

// A fixed world tile keeps the cost of a point patch independent of the hall size.
// Keep display objects only for visible tiles. Logical records survive camera changes.
type Tile = {
  x: number;
  y: number;
  entries: Map<string, SeatOverlay>;
  node?: Container;
};
const tileSize = 512;

export function createOverlayTiles(
  layer: Container,
  metersPerUnit: number,
  getSeat: (id: string) => ReadView<VenueSeat> | undefined,
  iconCache?: OverlayIconCache,
) {
  const floors = new Map<string, Map<string, Tile>>();
  const active = new Set<Tile>();
  // Stable label order must not depend on the direction of a pan or tile traversal.
  let sequence = 0;
  const labels = new Map<string, SeatOverlay & { order: number }>();
  let lastFloor: string | undefined;
  let lastStyle = "";
  const dirty = new Set<Tile>();
  let range:
    { left: number; right: number; top: number; bottom: number } | undefined;
  function invalidate() {
    dirty.clear();
    active.forEach(release);
    range = undefined;
  }

  function release(tile: Tile) {
    tile.node?.destroy({ children: true });
    tile.node = undefined;
    active.delete(tile);
  }

  function clear() {
    invalidate();
    floors.clear();
    labels.clear();
    sequence = 0;
  }

  function patch(changes: Iterable<readonly [string, SeatOverlay | null]>) {
    let changed = false;
    for (const [id, ov] of changes) {
      const seat = getSeat(id);
      if (!seat) continue;
      const x =
        Math.floor(seat.position.x / metersPerUnit / tileSize) * tileSize;
      const y =
        Math.floor(seat.position.z / metersPerUnit / tileSize) * tileSize;
      const key = x + ":" + y;
      let tiles = floors.get(seat.floorId);
      let tile = tiles?.get(key);
      if (!ov) {
        if (!tile?.entries.delete(id)) continue;
        labels.delete(id);
        if (!tile.entries.size) {
          tiles!.delete(key);
          if (!tiles!.size) floors.delete(seat.floorId);
        }
      } else {
        if (sameOverlay(tile?.entries.get(id), ov)) continue;
        if (!tiles) floors.set(seat.floorId, (tiles = new Map()));
        if (!tile) tiles.set(key, (tile = { x, y, entries: new Map() }));
        const copy = {
          ...copyOverlay(ov),
          order: ov.label ? (labels.get(id)?.order ?? ++sequence) : 0,
        };
        tile.entries.set(id, copy);
        if (ov.label) labels.set(id, copy);
        else labels.delete(id);
      }
      if (tile.node) release(tile);
      if (!range) changed = true;
      else if (
        seat.floorId === lastFloor &&
        x >= range.left &&
        x <= range.right &&
        y >= range.top &&
        y <= range.bottom
      ) {
        if (tile.entries.size) dirty.add(tile);
        else dirty.delete(tile);
        changed = true;
      }
    }
    return changed;
  }

  function visibleLabels(
    floor: string,
    view: CameraContainer,
    w: number,
    h: number,
  ): Iterable<[string, SeatOverlay]> {
    const tiles = floors.get(floor);
    if (!tiles || !labels.size) return [];
    const unit = view.scale.x * tileSize;
    const x = Math.floor((-40 - view.x) / unit),
      y = Math.floor((-24 - view.y) / unit);
    const width = Math.floor((w + 40 - view.x) / unit) - x + 1;
    const height = Math.floor((h + 24 - view.y) / unit) - y + 1;
    if (width * height >= Math.min(tiles.size, labels.size)) return labels;
    const local: [string, SeatOverlay & { order: number }][] = [];
    for (let i = 0; i < width; i++)
      for (let j = 0; j < height; j++) {
        const tile = tiles.get((x + i) * tileSize + ":" + (y + j) * tileSize);
        if (tile)
          for (const id of tile.entries.keys()) {
            const label = labels.get(id);
            if (label) local.push([id, label]);
            if (local.length >= labels.size / 2) return labels;
          }
      }
    return local.sort((a, b) => a[1].order - b[1].order);
  }

  function draw(
    view: CameraContainer,
    floor: string,
    overscan: number,
    screenWidth: number,
    screenHeight: number,
    theme: ViewerTheme,
    labelMinScale: number,
    drawLabels = true,
  ) {
    const scaleX = view.scale.x || 1;
    const showLabels = drawLabels && scaleX >= labelMinScale;
    const unitSize = overscan / scaleX;
    const edge = (px: number) => Math.floor(px / overscan) * unitSize;
    const minX = edge(-view.x) - unitSize;
    const minY = edge(-view.y) - unitSize;
    const maxX = edge(screenWidth - view.x) + 2 * unitSize;
    const maxY = edge(screenHeight - view.y) + 2 * unitSize;
    const fontFamily = theme.fontFamily ?? DEFAULT_FONT_FAMILY;
    const defaultLabelColor = theme.overlayLabelColor ?? "#17314d";
    const style = `${scaleX}\0${showLabels ? 1 : 0}\0${defaultLabelColor.length}:${defaultLabelColor}\0${fontFamily}`;
    if (lastFloor !== floor || lastStyle !== style) invalidate();
    lastFloor = floor;
    lastStyle = style;
    // Include the neighbouring tile at an exact boundary for strokes crossing the edge.
    const left = (Math.ceil(minX / tileSize) - 1) * tileSize;
    const top = (Math.ceil(minY / tileSize) - 1) * tileSize;
    const right = Math.floor(maxX / tileSize) * tileSize;
    const bottom = Math.floor(maxY / tileSize) * tileSize;
    const stationary =
      range &&
      range.left === left &&
      range.right === right &&
      range.top === top &&
      range.bottom === bottom;
    if (stationary && !dirty.size) return;
    range = { left, right, top, bottom };
    const tiles = floors.get(floor);
    if (!tiles) return;
    const outside = (t: Tile) =>
      t.x < left || t.x > right || t.y < top || t.y > bottom;
    if (!stationary) for (const t of active) if (outside(t)) release(t);
    const cols = (right - left) / tileSize + 1,
      rows = (bottom - top) / tileSize + 1;
    // Large sparse overviews are cheaper to scan than a mostly empty rectangular grid.
    let candidates: Iterable<Tile> = tiles.values();
    if (stationary) candidates = dirty;
    else if (cols * rows < tiles.size) {
      const local: Tile[] = [];
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const tile = tiles.get(
            left + i * tileSize + ":" + (top + j * tileSize),
          );
          if (tile) local.push(tile);
        }
      candidates = local;
    }
    for (const tile of candidates) {
      if (outside(tile)) continue;
      if (tile.node) continue;
      const node = (tile.node = new Container());
      const overlayGfx = new Graphics();
      node.addChild(overlayGfx);
      layer.addChild(node);
      active.add(tile);
      const strokeW = Math.min(3, Math.max(1.2, 2 / scaleX));
      for (const [id, ov] of tile.entries) {
        const seat = getSeat(id)!;
        const sx = seat.position.x / metersPerUnit;
        const sy = seat.position.z / metersPerUnit;
        if (ov.ringColor) {
          overlayGfx
            .circle(sx, sy, 11)
            .stroke({ color: ov.ringColor, width: strokeW });
        }
        if (ov.icon?.url && iconCache) {
          const texture = iconCache.get(ov.icon.url);
          if (texture) {
            const size = Math.max(4, ov.icon.size ?? 12);
            const ix = sx + (ov.icon.offset?.x ?? 0);
            const iy = sy + (ov.icon.offset?.y ?? 0);
            const sprite = new Sprite(texture);
            sprite.anchor.set(0.5);
            sprite.position.set(ix, iy);
            sprite.width = size;
            sprite.height = size;
            if (ov.icon.shape !== "square") {
              const mask = new Graphics()
                .circle(ix, iy, size / 2)
                .fill(0xffffff);
              node.addChild(mask);
              sprite.mask = mask;
            }
            node.addChild(sprite);
          }
        }
        if (ov.badgeColor) {
          overlayGfx.circle(sx + 7, sy - 7, 3.5).fill(ov.badgeColor);
        }
        if (showLabels && ov.label) {
          const fill = ov.labelColor ?? defaultLabelColor;
          const text = new Text({
            text: ov.label,
            style: { fontFamily, fontSize: 9, fill },
          });
          text.anchor.set(0.5, 0);
          text.position.set(sx, sy + 11);
          node.addChild(text);
        }
      }
    }
    dirty.clear();
  }
  return { patch, clear, draw, visibleLabels, invalidate };
}
