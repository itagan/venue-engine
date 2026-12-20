import { splitDrawShape } from "./chunks";
import { bindPointers } from "./pointers";
import { Application, Container, Graphics, Text } from "pixi.js";
import { CameraContainer } from "./camera";
import { createViewer, VenueError } from "@ep/venue-model/viewer";
import {
  createSeatStateStore,
  type SeatVisualState,
} from "@ep/venue-model/seat-state";
import {
  createSeatLookup,
  createSpatialIndex,
  gridStep,
  insidePolygon,
  local,
  polygonHolePoints,
  polygonPoints,
  world,
  type SpatialIndex,
} from "@ep/venue-geometry";
import type { VenueDocument } from "@ep/venue-model";
export type { VenueDocument, VenueSeat, VenueEntity } from "@ep/venue-model";
export type { SeatVisualState } from "@ep/venue-model/seat-state";
import type { DrawShape, Palette } from "./shape";
import type {
  SeatRenderContext,
  ViewerCameraOptions,
  ViewerGestureOptions,
  ViewerLabels,
  ViewerLodOptions,
  ViewerRenderHooks,
  ViewerTheme,
} from "./theme";
export type {
  SeatRenderContext,
  ViewerCameraOptions,
  ViewerGestureOptions,
  ViewerLabels,
  ViewerLodOptions,
  ViewerRenderHooks,
  ViewerTheme,
};
import { projectDocument } from "./project";
import { createLayer, fitScene } from "./layer";
import { createOverview } from "./overview";

export interface ViewerViewportState {
  /** 相对适屏倍率的百分比（100 = 适屏） */
  zoom: number;
  /** 原始视口缩放比例 */
  scale: number;
  /** 视口中心世界坐标（米） */
  center: { x: number; z: number };
}

export interface FocusEntityOptions {
  /** 适屏四周留白像素，默认 48 */
  padding?: number;
  /** 最大缩放比例上限，默认 2.8 */
  maxZoom?: number;
  /** 底部预留安全像素（如移动端底抽屉高度），居中时会向上避让 */
  bottomInset?: number;
}

export interface ViewerBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RouteOverlay {
  id: string;
  /** 世界米制折线点列 */
  points: readonly { x: number; z: number }[];
  color?: string;
  width?: number;
  dashed?: boolean;
  startMarker?: boolean;
  endMarker?: boolean;
}

export interface ProjectedLabel2D {
  id: string;
  text: string;
  kind: "entity" | "seat" | "feature";
  role?: string;
  x: number;
  y: number;
}

/**
 * 轻量座位覆盖层：在不修改 VenueDocument 或占用 styleId 的前提下，
 * 按 seatId 附加外圈高亮、角标圆点与短文本标签（如姓名、票价、分组标记）。
 */
export interface SeatOverlay {
  /** 短标签文本（放大后显示） */
  label?: string;
  /** 标签文字颜色，默认 #17314d */
  labelColor?: string;
  /** 外圈高亮描边颜色 */
  ringColor?: string;
  /** 右上角角标圆点颜色 */
  badgeColor?: string;
}

type EntityRef = {
  floorId: string;
  index: number;
  shape: DrawShape;
};

function shapeWorldBounds(shape: DrawShape) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const x of [-shape.w / 2, shape.w / 2]) {
    for (const y of [shape.cy - shape.h / 2, shape.cy + shape.h / 2]) {
      const p = world(shape.b, { x, y });
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

// This adapter has no editing tools, command history or document mutation API.
export function createPixiViewer(
  data: VenueDocument,
  options: {
    chunkSize?: number;
    /** Compact caps the drawing buffer at CSS resolution and disables MSAA. */
    renderProfile?: "auto" | "quality" | "compact";
    /** Notify once on crossing the estimated atlas + row texture budget. */
    textureWarningBytes?: number;
    onTexturePressure?: (bytes: number) => void;
    onPaint?: (entityId: string, seatCount: number) => void;
    label?: (
      seat: Readonly<import("@ep/venue-model").VenueSeat>,
    ) => string | undefined;
    validate?: (doc: VenueDocument) => readonly string[];
    style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
    /** Custom predicate for non-seat selectable areas (defaults to kind === "standing"). */
    isSelectableArea?: (
      entity: Readonly<import("@ep/venue-model").VenueEntity>,
    ) => boolean;
    /** 显示自适应世界坐标网格（默认 false） */
    grid?: boolean;
    /** 初始画布主题颜色、字体与座位几何 Token */
    theme?: ViewerTheme;
    /** 可覆盖的展示文案与无障碍标签 */
    labels?: ViewerLabels;
    /** LOD 切换与栅格化阈值 */
    lod?: ViewerLodOptions;
    /** 自定义座位与选中态绘制钩子 */
    renderHooks?: ViewerRenderHooks;
    /** 相机缩放范围与滚轮/捏合/平移开关 */
    camera?: ViewerCameraOptions;
    /** 手势点击容差配置 */
    gesture?: ViewerGestureOptions;
    /** 派发 onPick/onPickEntity 前的拦截钩子；返回 false 阻止默认派发 */
    onBeforePick?: (
      hit: { placeId?: string; entityId?: string; kind?: string },
      event: PointerEvent,
    ) => boolean | void;
  } = {},
) {
  const device = globalThis.navigator as Navigator & { deviceMemory?: number };
  const compact =
    options.renderProfile === "compact" ||
    ((options.renderProfile ?? "auto") === "auto" &&
      data.seats.length >= 10000 &&
      (device?.maxTouchPoints > 0 || (device?.deviceMemory ?? Infinity) <= 4));
  const warning =
    options.textureWarningBytes ?? (compact ? 20 : 56) * 1024 * 1024;
  if (!Number.isSafeInteger(warning) || warning < 1)
    throw new VenueError("INVALID_ARGUMENT", "纹理告警阈值无效");
  const overscan = compact ? 96 : 192;
  const size = options.chunkSize ?? 256;
  if (!Number.isSafeInteger(size) || size < 1)
    throw new VenueError("INVALID_ARGUMENT", "分块大小无效");
  const model = createViewer(data);
  const issues = options.validate?.(data);
  if (issues?.length) throw new VenueError("CONFLICT", issues.join(", "));
  const drawFloors = new Map<string, DrawShape[]>();
  const drawIndices = new Map<string, SpatialIndex<DrawShape>>();
  const { floors, scale: metersPerUnit } = projectDocument(data);
  const isSelectableArea =
    options.isSelectableArea ?? ((e) => e.kind === "standing");
  const selectableAreas = new Set(
    data.entities.filter((e) => isSelectableArea(e)).map((e) => e.id),
  );
  const stateStore = createSeatStateStore();

  // Map seatId / standing entityId -> owning { floorId, entityId } for dirty-block patching
  // and keep original immutable base band per seat/standing so clearing state restores colorKey.
  const placeOwner = new Map<
    string,
    {
      floorId: string;
      band: string;
      draw: DrawShape;
      target: DrawShape["b"] | DrawShape["list"][number];
    }
  >();
  const entityIndex = new Map<string, EntityRef>();
  const floorSpatial = new Map<string, SpatialIndex<number>>();

  for (const [floorId, list] of floors) {
    const blocks: DrawShape[] = [];
    drawFloors.set(floorId, blocks);
    const entries = list.map((shape, index) => {
      const chunks = splitDrawShape(shape, size);
      for (const chunk of chunks) blocks.push(chunk);
      entityIndex.set(shape.b.id, { floorId, index, shape });
      if (selectableAreas.has(shape.b.id)) {
        placeOwner.set(shape.b.id, {
          floorId,
          band: shape.b.band,
          draw: shape,
          target: shape.b,
        });
      }
      for (const draw of chunks)
        for (const s of draw.list) {
          if (options.label)
            s.num = options.label(model.getSeat(s.id)!) ?? s.num;
          placeOwner.set(s.id, {
            floorId,
            band: s.band,
            draw,
            target: s,
          });
        }
      return { bounds: shapeWorldBounds(shape), value: index };
    });
    floorSpatial.set(floorId, createSpatialIndex(entries));
    if (blocks.length > 64)
      drawIndices.set(
        floorId,
        createSpatialIndex(
          blocks.map((value) => ({
            value,
            bounds: value.chunk?.bounds ?? shapeWorldBounds(value),
          })),
        ),
      );
  }

  const app = new Application();
  const layer = new Container();
  // Selection is independent of the low-resolution atlas: never promote an entire stand.
  const marks = new Graphics();
  marks.eventMode = "none";
  let selected = new Set<string>();
  let contentRevision = 0;
  let lastDrawKey = "";
  let visibleCache: { key: string; blocks: DrawShape[] } | undefined;
  let atlasFloor: string | undefined;
  const atlasChanges = new Map<string, { x: number; y: number }>();
  function invalidateAtlas() {
    atlasFloor = undefined;
    atlasChanges.clear();
    overview.invalidate();
  }
  let theme: ViewerTheme = {
    ...options.theme,
    gridColor: options.theme?.gridColor ?? "#dce5f2",
  };
  let themeVersion = 0;
  const labels = options.labels;
  const renderHooks = options.renderHooks;
  const lodOverviewMinSeats = options.lod?.overviewMinSeats ?? 2000;
  const lodOverviewMaxScale = options.lod?.overviewMaxScale ?? 0.42;
  const lodDetailLabelMinScale = options.lod?.detailLabelMinScale ?? 1.65;
  const lodRasterMaxScale = options.lod?.rasterMaxScale ?? 4;
  const customLayer = new Container();
  let showGrid = !!options.grid;
  const routes: RouteOverlay[] = [];
  let routeVersion = 0;
  let renderedRouteKey = "";
  let renderedGridKey = "";
  const gridLayer = new Graphics();
  const routeLayer = new Graphics();
  const overlayLayer = new Container();
  const overlayGfx = new Graphics();
  const overlayLabels = new Container();
  overlayLayer.addChild(overlayGfx, overlayLabels);
  overlayLayer.eventMode = "none";
  overlayLayer.visible = false;
  const overlays = new Map<string, SeatOverlay>();
  let overlayVersion = 0;
  let renderedOverlayKey = "";
  const painted = createLayer(layer, options.onPaint, compact);
  const overview = createOverview(compact ? 1280 : 3072, compact);
  const seatAt = createSeatLookup();
  let paletteVersion = 0;

  const picks = new Set<(id: string) => void>();
  const entityPicks = new Set<(entityId: string, kind: string) => void>();
  const dblClickListeners = new Set<
    (hit: {
      clientX: number;
      clientY: number;
      placeId?: string;
      entityId?: string;
      kind?: string;
    }) => void
  >();
  const contextMenuListeners = new Set<
    (hit: {
      clientX: number;
      clientY: number;
      placeId?: string;
      entityId?: string;
      kind?: string;
    }) => void
  >();
  function handleDblClick(e: MouseEvent) {
    if (closed || !dblClickListeners.size) return;
    const hit = hitTest(e);
    dblClickListeners.forEach((fn) =>
      fn({ clientX: e.clientX, clientY: e.clientY, ...hit }),
    );
  }
  function handleContextMenu(e: MouseEvent) {
    if (closed || !contextMenuListeners.size) return;
    e.preventDefault();
    const hit = hitTest(e);
    contextMenuListeners.forEach((fn) =>
      fn({ clientX: e.clientX, clientY: e.clientY, ...hit }),
    );
  }
  const hoverListeners = new Set<
    (
      id: string | undefined,
      event?: { clientX: number; clientY: number },
    ) => void
  >();
  const hoverEntityListeners = new Set<
    (
      hit: { entityId: string; kind: string } | undefined,
      event?: { clientX: number; clientY: number },
    ) => void
  >();
  let hoverFrame = 0;
  let pendingHover: { clientX: number; clientY: number } | undefined;
  let lastHoverId: string | undefined;
  let lastHoverEntityId: string | undefined;
  function clearHover() {
    if (hoverFrame) {
      cancelAnimationFrame(hoverFrame);
      hoverFrame = 0;
    }
    pendingHover = undefined;
    if (lastHoverId !== undefined) {
      lastHoverId = undefined;
      hoverListeners.forEach((fn) => fn(undefined));
    }
    if (lastHoverEntityId !== undefined) {
      lastHoverEntityId = undefined;
      hoverEntityListeners.forEach((fn) => fn(undefined));
    }
  }
  function flushHover() {
    hoverFrame = 0;
    const e = pendingHover;
    pendingHover = undefined;
    if (closed || !e) return;
    const hit = hitTest(e);
    if (hit.placeId !== lastHoverId) {
      lastHoverId = hit.placeId;
      hoverListeners.forEach((fn) => fn(hit.placeId, e));
    }
    if (hit.entityId !== lastHoverEntityId) {
      lastHoverEntityId = hit.entityId;
      const entity =
        hit.entityId && hit.kind
          ? { entityId: hit.entityId, kind: hit.kind }
          : undefined;
      hoverEntityListeners.forEach((fn) => fn(entity, e));
    }
  }
  function handlePointerMove(e: PointerEvent) {
    if (
      closed ||
      e.pointerType === "touch" ||
      e.buttons !== 0 ||
      (!hoverListeners.size && !hoverEntityListeners.size)
    )
      return;
    pendingHover = { clientX: e.clientX, clientY: e.clientY };
    if (!hoverFrame) hoverFrame = requestAnimationFrame(flushHover);
  }
  const viewportListeners = new Set<(state: ViewerViewportState) => void>();
  let lost = false,
    recovering = false,
    losses = 0,
    restores = 0,
    peakBytes = 0,
    pressure = false,
    draws = 0;
  const restoredListeners = new Set<() => void>();
  const contextLostListeners = new Set<() => void>();
  const errorListeners = new Set<(error: unknown) => void>();

  let pointers: ReturnType<typeof bindPointers> | undefined;
  let view: CameraContainer | undefined;
  let host: HTMLElement | undefined;
  let observer: ResizeObserver | undefined;
  let canvasEl: HTMLCanvasElement | undefined;
  let shapes: DrawShape[] = [];
  let colors: Palette = data.presentation?.palette.map((c) => ({ ...c })) ?? [];
  let frame = 0;
  let viewportDirty = false;
  let closed = false;
  let initialized = false;
  let floor = model.floorId;
  let base = 1;

  function sameOverlay(a: SeatOverlay | undefined, b: SeatOverlay) {
    return (
      !!a &&
      a.label === b.label &&
      a.labelColor === b.labelColor &&
      a.ringColor === b.ringColor &&
      a.badgeColor === b.badgeColor
    );
  }

  // Only mutate our private projection. Preserve geometry and the WeakMap hit index.
  function applyDirtyPlaces(dirty: Set<string>) {
    const changed = new Set<string>();
    const overviewVisible = overview.sprite.visible;
    const visibleSet =
      !overviewVisible && visibleCache ? new Set(visibleCache.blocks) : undefined;
    let visibleDirty = false;
    for (const id of dirty) {
      const owner = placeOwner.get(id);
      if (!owner) continue;
      const state = stateStore.get(id);
      const visual = state && (options.style?.(id, state) ?? state);
      const target = owner.target;
      target.band = visual?.colorKey ?? owner.band;
      target.tint =
        visual?.color ??
        (target.band && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(target.band)
          ? target.band
          : undefined);
      target.opacity = Number.isFinite(visual?.alpha)
        ? Math.max(0, Math.min(1, visual!.alpha!))
        : 1;
      const shape = owner.draw;
      shape.visualRevision = (shape.visualRevision ?? 0) + 1;
      changed.add(owner.floorId);
      if (
        owner.floorId === floor &&
        (overviewVisible || !visibleSet || visibleSet.has(shape))
      )
        visibleDirty = true;
      if (atlasFloor === owner.floorId) {
        if (
          target === shape.b ||
          atlasChanges.size >= (overviewVisible ? 256 : 2048)
        )
          invalidateAtlas();
        else atlasChanges.set(id, world(shape.b, target));
      }
    }

    if (changed.has(floor) && visibleDirty) {
      contentRevision++;
      redraw();
    }
  }

  function emitViewport() {
    if (!view || viewportListeners.size === 0) return;
    const center = view.center;
    const snapshot: ViewerViewportState = {
      zoom: Math.round((view.scale.x / base) * 100),
      scale: view.scale.x,
      center: {
        x: center.x * metersPerUnit,
        z: center.y * metersPerUnit,
      },
    };
    viewportListeners.forEach((fn) => fn(snapshot));
  }

  const floorSeatCount = new Map<string, number>();
  for (const [fId, list] of floors) {
    let total = 0;
    for (const s of list) total += s.list.length;
    floorSeatCount.set(fId, total);
  }

  function drawGrid() {
    if (!view || !showGrid) {
      gridLayer.visible = false;
      renderedGridKey = "";
      return;
    }
    const scaleX = view.scale.x || 1;
    const worldPerPx = metersPerUnit / scaleX;
    const stepM = gridStep(worldPerPx, 36);
    const stepPx = stepM / metersPerUnit;
    const minX = Math.floor((-view.x / scaleX) / stepPx) * stepPx - stepPx;
    const minY = Math.floor((-view.y / scaleX) / stepPx) * stepPx - stepPx;
    const maxX = Math.ceil(((app.screen.width - view.x) / scaleX) / stepPx) * stepPx + stepPx;
    const maxY = Math.ceil(((app.screen.height - view.y) / scaleX) / stepPx) * stepPx + stepPx;
    const key = `${theme.gridColor}|${stepPx}|${minX}|${minY}|${maxX}|${maxY}`;
    if (key === renderedGridKey) {
      gridLayer.visible = true;
      return;
    }
    renderedGridKey = key;
    gridLayer.visible = true;
    gridLayer.clear();
    const strokeW = Math.max(0.75 / scaleX, 0.5);
    const color = theme.gridColor ?? "#dce5f2";
    for (let x = minX; x <= maxX; x += stepPx) {
      gridLayer.moveTo(x, minY).lineTo(x, maxY);
    }
    for (let y = minY; y <= maxY; y += stepPx) {
      gridLayer.moveTo(minX, y).lineTo(maxX, y);
    }
    gridLayer.stroke({ color, width: strokeW, alpha: 0.7 });
  }

  function drawRoutes() {
    if (!view || routes.length === 0) {
      routeLayer.visible = false;
      renderedRouteKey = "";
      return;
    }
    const scaleX = view.scale.x || 1;
    const key = `${routeVersion}|${Math.round(scaleX * 100)}`;
    if (key === renderedRouteKey) {
      routeLayer.visible = true;
      return;
    }
    renderedRouteKey = key;
    routeLayer.visible = true;
    routeLayer.clear();
    const px = 1 / scaleX;
    for (const r of routes) {
      if (r.points.length < 2) continue;
      const color = r.color ?? "#1769ed";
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
        routeLayer.moveTo(r.points[0]!.x / metersPerUnit, r.points[0]!.z / metersPerUnit);
        for (let i = 1; i < r.points.length; i++) {
          routeLayer.lineTo(r.points[i]!.x / metersPerUnit, r.points[i]!.z / metersPerUnit);
        }
      }
      routeLayer.stroke({ color, width, cap: "round", join: "round" });
      if (r.startMarker) {
        routeLayer
          .circle(r.points[0]!.x / metersPerUnit, r.points[0]!.z / metersPerUnit, 5 * px)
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
  }

  function drawOverlays() {
    if (!view || overlays.size === 0) {
      overlayLayer.visible = false;
      renderedOverlayKey = "";
      return;
    }
    const scaleX = view.scale.x || 1;
    const showLabels = scaleX >= 0.85;
    // Quantize overscan rect so small pans don't trigger unnecessary text rebuilds.
    const unitSize = overscan / scaleX;
    const edge = (px: number) => Math.floor(px / overscan) * unitSize;
    const minX = edge(-view.x) - unitSize;
    const minY = edge(-view.y) - unitSize;
    const maxX = edge(app.screen.width - view.x) + 2 * unitSize;
    const maxY = edge(app.screen.height - view.y) + 2 * unitSize;
    const key = `${floor}|${overlayVersion}|${showLabels ? 1 : 0}|${minX}|${minY}|${maxX}|${maxY}`;
    if (key === renderedOverlayKey) {
      overlayLayer.visible = true;
      return;
    }
    renderedOverlayKey = key;
    overlayLayer.visible = true;
    overlayGfx.clear();
    for (const child of overlayLabels.removeChildren()) {
      child.destroy();
    }
    const px = 1 / scaleX;
    const strokeW = Math.min(3, Math.max(1.2, 2 * px));
    for (const [id, ov] of overlays) {
      const seat = model.getSeat(id);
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
        const text = new Text({
          text: ov.label,
          style: {
            fontFamily: "system-ui, -apple-system, sans-serif",
            fontSize: 9,
            fill: ov.labelColor ?? "#17314d",
          },
        });
        text.anchor.set(0.5, 0);
        text.position.set(sx, sy + 11);
        overlayLabels.addChild(text);
      }
    }
  }

  // Quantize like the layer overscan. Keep an extra margin for labels.
  function visibleBlocks(camera: CameraContainer, key: string) {
    const index = drawIndices.get(floor);
    if (!index) return drawFloors.get(floor)!;
    const scale = camera.scale.x;
    const edge = (px: number) => (Math.floor(px / overscan) * overscan) / scale;
    if (visibleCache?.key === key) return visibleCache.blocks;
    const blocks = index.queryRect({
      minX: edge(-camera.x) - overscan / scale - 40,
      minY: edge(-camera.y) - overscan / scale - 40,
      maxX: edge(app.screen.width - camera.x) + (2 * overscan) / scale + 40,
      maxY: edge(app.screen.height - camera.y) + (2 * overscan) / scale + 40,
    });
    visibleCache = { key, blocks };
    return blocks;
  }
  function refreshOverview() {
    const index = drawIndices.get(floor);
    const version = JSON.stringify([floor, paletteVersion]);
    if (
      atlasFloor === floor &&
      atlasChanges.size &&
      (!index ||
        !overview.patch(
          atlasChanges.values(),
          drawFloors.get(floor)!,
          index,
          app.renderer,
        ))
    )
      overview.invalidate();
    overview.draw(shapes, colors, new Set(), version);
    atlasFloor = floor;
    atlasChanges.clear();
  }
  /** Prepaint the CPU atlas at the end of a gesture, without changing the camera. */
  function prepareOverview() {
    if (
      !view ||
      closed ||
      lost ||
      document.hidden ||
      view.scale.x < lodOverviewMaxScale ||
      (floorSeatCount.get(floor) ?? 0) < lodOverviewMinSeats
    )
      return false;
    refreshOverview();
    overview.sprite.visible = false;
    trackTextures();
    return true;
  }
  function trackTextures() {
    const bytes = (overview.pixels + painted.pixels()) * 4;
    peakBytes = Math.max(peakBytes, bytes);
    const notify = bytes >= warning && !pressure;
    pressure = bytes >= warning;
    if (notify && !closed) options.onTexturePressure?.(bytes);
  }
  function draw() {
    frame = 0;
    if (!closed && view && !lost) {
      const scale = view.scale.x;
      const overviewMode =
        (floorSeatCount.get(floor) ?? 0) >= lodOverviewMinSeats &&
        scale < lodOverviewMaxScale;
      const region = JSON.stringify([
        floor,
        scale,
        Math.floor(-view.x / overscan),
        Math.floor(-view.y / overscan),
        Math.floor((app.screen.width - view.x) / overscan),
        Math.floor((app.screen.height - view.y) / overscan),
      ]);
      const drawKey = region + "|" + paletteVersion + "|" + contentRevision;
      if (drawKey !== lastDrawKey) {
        marks.clear();
        if (overviewMode) {
          refreshOverview();
          overview.sprite.visible = true;
          if (compact && layer.visible) {
            painted.release();
            visibleCache = undefined;
          }
          layer.visible = false;
          for (const id of selected) {
            const seat = model.getSeat(id);
            if (!seat || seat.floorId !== floor) continue;
            marks
              .circle(
                seat.position.x / metersPerUnit,
                seat.position.z / metersPerUnit,
                Math.max(10, 4 / scale),
              )
              .fill(theme.selectionStroke ?? "#132c37")
              .stroke({
                color: theme.selectionIconColor ?? "#ffffff",
                width: 1.5 / scale,
              });
          }
        } else {
          layer.visible = true;
          overview.sprite.visible = false;
          painted.draw(
            app,
            view,
            visibleBlocks(view, region),
            colors,
            selected,
            scale >= lodDetailLabelMinScale,
            undefined,
            false,
            theme,
            labels,
            renderHooks,
            lodRasterMaxScale,
            themeVersion,
          );
        }
        lastDrawKey = drawKey;
      }
      drawGrid();
      drawRoutes();
      drawOverlays();
      app.render();
      draws++;
      if (recovering) {
        recovering = false;
        restores++;
        restoredListeners.forEach((fn) => fn());
      }
      trackTextures();
      if (viewportDirty) {
        viewportDirty = false;
        emitViewport();
      }
    }
  }

  function redraw(notifyViewport = false) {
    if (notifyViewport) viewportDirty = true;
    if (view && !closed && !lost && !frame && !(compact && document.hidden))
      frame = requestAnimationFrame(draw);
  }

  function fit() {
    if (view) {
      base = fitScene(app, view, shapes);
      redraw(true);
    }
  }

  function syncFloorShapes() {
    shapes = floors.get(floor) ?? [];
    visibleCache = undefined;
    clearHover();
  }

  syncFloorShapes();

  model.onChange(() => {
    selected = new Set(model.selection);
    contentRevision++;
    if (floor !== model.floorId) {
      floor = model.floorId;
      syncFloorShapes();
      fit();
    } else {
      redraw();
    }
  });

  let lastWidth = 0;
  let lastHeight = 0;
  function resize() {
    if (!host || !view) return;
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h || (lastWidth === w && lastHeight === h)) return;
    const isFirst = lastWidth === 0 || lastHeight === 0;
    const prevCenter = isFirst ? undefined : view.center;
    const prevScale = view.scale.x;
    const wasOverview =
      !isFirst && Math.abs(prevScale - base) / Math.max(base, 0.001) < 0.05;
    lastWidth = w;
    lastHeight = h;
    visibleCache = undefined;
    app.renderer.resize(w, h);
    view.resize(w, h);
    if (isFirst || wasOverview) {
      fit();
    } else if (prevCenter) {
      view.setZoom(prevScale, false);
      view.moveCenter(prevCenter.x, prevCenter.y);
      redraw(true);
    }
  }

  function handleContextLost(e: Event) {
    e.preventDefault();
    if (closed || lost) return;
    lost = true;
    losses++;
    recovering = false;
    cancelAnimationFrame(frame);
    frame = 0;
    pointers?.cancel();
    contextLostListeners.forEach((fn) => fn());
  }

  function handleContextRestored() {
    if (closed || !lost) return;
    lost = false;
    recovering = true;
    pressure = false;
    // Pixi restores its context first. Rebuild GPU-backed caches from CPU state.
    invalidateAtlas();
    overview.release();
    painted.release();
    visibleCache = undefined;
    renderedOverlayKey = "";
    lastDrawKey = "";
    redraw(true);
  }
  function emitError(error: unknown) {
    errorListeners.forEach((fn) => fn(error));
  }

  function trimCaches() {
    if (closed) return;
    if (!layer.visible || document.hidden) {
      painted.release();
      visibleCache = undefined;
    }
    if (!overview.sprite.visible || document.hidden) {
      invalidateAtlas();
      overview.release();
    }
    lastDrawKey = "";
  }
  function visibility() {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      trimCaches();
    } else redraw(true);
  }
  function destroy() {
    if (closed) return;
    closed = true;
    if (canvasEl) {
      canvasEl.removeEventListener(
        "webglcontextrestored",
        handleContextRestored,
      );
      canvasEl.removeEventListener("webglcontextlost", handleContextLost);
      canvasEl.removeEventListener("pointermove", handlePointerMove);
      canvasEl.removeEventListener("pointerleave", clearHover);
      canvasEl.removeEventListener("dblclick", handleDblClick);
      canvasEl.removeEventListener("contextmenu", handleContextMenu);
      canvasEl = undefined;
    }
    document.removeEventListener("visibilitychange", visibility);
    observer?.disconnect();
    cancelAnimationFrame(frame);
    clearHover();
    pointers?.destroy();
    picks.clear();
    entityPicks.clear();
    dblClickListeners.clear();
    contextMenuListeners.clear();
    hoverListeners.clear();
    hoverEntityListeners.clear();
    viewportListeners.clear();
    contextLostListeners.clear();
    restoredListeners.clear();
    errorListeners.clear();
    model.destroy();
    stateStore.clear();
    painted.clear();
    overview.destroy();
    shapes = [];
    floors.clear();
    drawFloors.clear();
    drawIndices.clear();
    floorSeatCount.clear();
    atlasChanges.clear();
    entityIndex.clear();
    floorSpatial.clear();
    placeOwner.clear();
    visibleCache = undefined;
    selected.clear();
    overlays.clear();
    renderedOverlayKey = "";
    renderedRouteKey = "";
    renderedGridKey = "";
    host = undefined;
    view = undefined;
    if (initialized) app.destroy(true, { children: true });
    else {
      gridLayer.destroy();
      routeLayer.destroy();
      overlayLayer.destroy({ children: true });
    }
  }

  function hitTest(event: { clientX: number; clientY: number }): {
    placeId?: string;
    entityId?: string;
    kind?: string;
  } {
    if (!view) return {};
    const rect = app.canvas.getBoundingClientRect();
    const p = view.toWorld(event.clientX - rect.left, event.clientY - rect.top);
    const spatial = floorSpatial.get(floor);
    const candidates = spatial
      ? spatial.queryPoint(p.x, p.y)
      : shapes.map((_, idx) => idx);
    let fallbackEntity: { entityId: string; kind: string } | undefined;
    for (let c = candidates.length - 1; c >= 0; c--) {
      const shape = shapes[candidates[c]];
      const b = shape.b;
      if (b.pickable === false) continue;
      const q = local(b, p);
      if (
        Math.abs(q.x) > shape.w / 2 ||
        Math.abs(q.y - shape.cy) > shape.h / 2
      ) {
        continue;
      }
      const polygon = polygonPoints(b);
      if (polygon && !insidePolygon(polygon, q, polygonHolePoints(b))) continue;
      // Preserve original insertion order on overlap. Chunk lookup avoids building
      // a second 100k-entry hit grid on the first click.
      let seat: DrawShape["list"][number] | undefined;
      const chunks = drawIndices.get(floor);
      if (chunks && shape.list.length > size && b.kind === "rows") {
        for (const chunk of chunks.queryRect({
          minX: p.x - 13,
          maxX: p.x + 13,
          minY: p.y - 13,
          maxY: p.y + 13,
        })) {
          if (chunk.b !== b) continue;
          seat = seatAt(chunk, q);
          if (seat) break;
        }
      } else seat = seatAt(shape, q);
      if (seat) {
        return { placeId: seat.id, entityId: b.id, kind: b.kind };
      }
      if (selectableAreas.has(b.id)) {
        return { placeId: b.id, entityId: b.id, kind: b.kind };
      }
      if (!fallbackEntity) {
        fallbackEntity = { entityId: b.id, kind: b.kind };
      }
    }
    return fallbackEntity ?? {};
  }

  async function mount(element: HTMLElement) {
    if (closed || host) throw new Error("Viewer already mounted or disposed");
    host = element;
    try {
      await app.init({
        autoStart: false,
        backgroundAlpha: 0,
        antialias: !compact,
        autoDensity: true,
        resolution: Math.min(devicePixelRatio, compact ? 1 : 2),
        preference: "webgl",
      });
      if (closed) {
        app.destroy(true);
        return;
      }
      initialized = true;
      if (compact) document.addEventListener("visibilitychange", visibility);
      canvasEl = app.canvas;
      canvasEl.addEventListener("webglcontextrestored", handleContextRestored);
      canvasEl.addEventListener("webglcontextlost", handleContextLost);
      canvasEl.addEventListener("pointermove", handlePointerMove);
      canvasEl.addEventListener("pointerleave", clearHover);
      canvasEl.addEventListener("dblclick", handleDblClick);
      canvasEl.addEventListener("contextmenu", handleContextMenu);
      if (labels?.canvasAriaLabel)
        canvasEl.setAttribute("aria-label", labels.canvasAriaLabel);
      host.appendChild(app.canvas);
      view = new CameraContainer();
      app.stage.addChild(view);
      if (theme.background) app.renderer.background.color = theme.background;
      view.addChild(gridLayer);
      view.addChild(overview.sprite);
      view.addChild(layer);
      view.addChild(marks);
      view.addChild(routeLayer);
      view.addChild(customLayer);
      view.addChild(overlayLayer);
      view.clampZoom({
        minScale: options.camera?.minScale ?? 0.001,
        maxScale: options.camera?.maxScale ?? 10,
      });
      if (options.camera?.wheel !== false) {
        view.wheel(app.canvas, {
          trackpadPinch: options.camera?.trackpadPinch ?? true,
        });
      }
      pointers = bindPointers(app.canvas, view, () => redraw(true), {
        pan: options.camera?.pan,
        mouseTapSlop: options.gesture?.mouseTapSlop,
        touchTapSlop: options.gesture?.touchTapSlop,
        tap(e) {
          const hit = hitTest(e);
          if (options.onBeforePick?.(hit, e) === false) return;
          if (hit.placeId) {
            picks.forEach((fn) => fn(hit.placeId!));
          }
          if (hit.entityId && hit.kind) {
            entityPicks.forEach((fn) => fn(hit.entityId!, hit.kind!));
          }
        },
      });
      view.on("zoomed", () => redraw(true));
      view.on("moved", () => redraw(true));
      resize();
      redraw(true);
      observer = new ResizeObserver(resize);
      observer.observe(host);
    } catch (error) {
      emitError(error);
      destroy();
      throw error;
    }
  }

  const api = {
    prepareOverview,
    trimCaches,
    /** RGBA8 base-level estimate, excluding buffers, canvas copies and driver overhead. */
    textureBudget() {
      return {
        compact,
        status: closed
          ? "disposed"
          : lost
            ? "lost"
            : recovering
              ? "restoring"
              : !initialized
                ? "idle"
                : "ready",
        draws,
        losses,
        restores,
        peakBytes,
        warningBytes: warning,
        canvasBytes: (canvasEl?.width ?? 0) * (canvasEl?.height ?? 0) * 4,
        staticCanvasBytes: overview.stampPixels * 4,
        overviewBytes: overview.pixels * 4,
        rowBytes: painted.pixels() * 4,
      };
    },
    onPick(fn: (id: string) => void) {
      picks.add(fn);
      return () => {
        picks.delete(fn);
      };
    },
    onPickEntity(fn: (entityId: string, kind: string) => void) {
      entityPicks.add(fn);
      return () => {
        entityPicks.delete(fn);
      };
    },
    onHover(
      fn: (
        id: string | undefined,
        event?: { clientX: number; clientY: number },
      ) => void,
    ) {
      hoverListeners.add(fn);
      return () => {
        hoverListeners.delete(fn);
      };
    },
    onHoverEntity(
      fn: (
        hit: { entityId: string; kind: string } | undefined,
        event?: { clientX: number; clientY: number },
      ) => void,
    ) {
      hoverEntityListeners.add(fn);
      return () => {
        hoverEntityListeners.delete(fn);
      };
    },
    onDoubleClick(
      fn: (hit: {
        clientX: number;
        clientY: number;
        placeId?: string;
        entityId?: string;
        kind?: string;
      }) => void,
    ) {
      dblClickListeners.add(fn);
      return () => {
        dblClickListeners.delete(fn);
      };
    },
    onContextMenu(
      fn: (hit: {
        clientX: number;
        clientY: number;
        placeId?: string;
        entityId?: string;
        kind?: string;
      }) => void,
    ) {
      contextMenuListeners.add(fn);
      return () => {
        contextMenuListeners.delete(fn);
      };
    },
    getCustomLayer() {
      return customLayer;
    },
    onViewportChange(fn: (state: ViewerViewportState) => void) {
      viewportListeners.add(fn);
      return () => {
        viewportListeners.delete(fn);
      };
    },
    onContextRestored(fn: () => void) {
      restoredListeners.add(fn);
      return () => {
        restoredListeners.delete(fn);
      };
    },
    onContextLost(fn: () => void) {
      contextLostListeners.add(fn);
      return () => {
        contextLostListeners.delete(fn);
      };
    },
    onRenderError(fn: (error: unknown) => void) {
      errorListeners.add(fn);
      return () => {
        errorListeners.delete(fn);
      };
    },
    get zoom() {
      return view ? Math.round((view.scale.x / base) * 100) : 100;
    },
    panBy(dx: number, dy: number) {
      if (view && Number.isFinite(dx) && Number.isFinite(dy)) {
        view.position.set(view.x + dx, view.y + dy);
        redraw(true);
      }
    },
    mount,
    destroy,
    fit,
    select: model.select,
    getSeat: model.getSeat,
    switchFloor: model.switchFloor,
    get selection() {
      return model.selection;
    },
    setPalette(palette: Palette) {
      colors = palette.map((c) => ({ ...c }));
      paletteVersion++;
      invalidateAtlas();
      redraw();
    },
    setSeatStates(
      states:
        ReadonlyMap<string, SeatVisualState> | Record<string, SeatVisualState>,
    ) {
      applyDirtyPlaces(stateStore.set(states));
    },
    patchSeatStates(
      changes: Iterable<readonly [string, SeatVisualState | null]>,
    ) {
      applyDirtyPlaces(stateStore.patch(changes));
    },
    setSeatOverlays(
      next: ReadonlyMap<string, SeatOverlay> | Record<string, SeatOverlay>,
    ) {
      overlays.clear();
      const entries =
        next instanceof Map ? next.entries() : Object.entries(next);
      for (const [id, ov] of entries) {
        if (ov) overlays.set(id, { ...ov });
      }
      overlayVersion++;
      redraw();
    },
    patchSeatOverlays(
      changes: Iterable<readonly [string, SeatOverlay | null]>,
    ) {
      let changed = false;
      for (const [id, ov] of changes) {
        if (ov === null) {
          if (overlays.delete(id)) changed = true;
        } else if (!sameOverlay(overlays.get(id), ov)) {
          overlays.set(id, { ...ov });
          changed = true;
        }
      }
      if (changed) {
        overlayVersion++;
        redraw();
      }
    },
    setTheme(next: ViewerTheme) {
      theme = {
        ...theme,
        ...next,
        ...(next.seat ? { seat: { ...theme.seat, ...next.seat } } : {}),
      };
      themeVersion++;
      contentRevision++;
      if (initialized && next.background) {
        app.renderer.background.color = next.background;
      }
      renderedGridKey = "";
      redraw();
    },
    setGrid(enabled: boolean) {
      showGrid = !!enabled;
      renderedGridKey = "";
      redraw();
    },
    setRouteOverlays(next: readonly RouteOverlay[]) {
      routes.length = 0;
      for (const r of next) {
        if (r && r.points.length >= 2) {
          routes.push({ ...r, points: r.points.map((p) => ({ x: p.x, z: p.z })) });
        }
      }
      routeVersion++;
      renderedRouteKey = "";
      redraw();
    },
    projectLabels(opts?: { limit?: number }): ProjectedLabel2D[] {
      if (!view) return [];
      const limit = Math.max(1, opts?.limit ?? 120);
      const out: ProjectedLabel2D[] = [];
      const w = app.screen.width;
      const h = app.screen.height;
      for (const f of data.features ?? []) {
        if (out.length >= limit) break;
        if (f.floorId !== floor || !f.name) continue;
        const isZone = f.role === "zone";
        const fz = isZone ? f.position.z - f.depth / 2 : f.position.z;
        const p = view.toGlobal({
          x: f.position.x / metersPerUnit,
          y: fz / metersPerUnit,
        });
        const py = p.y + (isZone ? 14 : -14);
        if (p.x < -60 || p.x > w + 60 || py < -30 || py > h + 30) continue;
        out.push({ id: f.id, text: f.name, kind: "feature", role: f.role, x: p.x, y: py });
      }
      for (const e of data.entities) {
        if (out.length >= limit) break;
        if (e.floorId !== floor || !e.name || e.kind === "boundary") continue;
        const p = view.toGlobal({
          x: e.position.x / metersPerUnit,
          y: e.position.z / metersPerUnit,
        });
        if (p.x < -40 || p.x > w + 40 || p.y < -24 || p.y > h + 24) continue;
        out.push({ id: e.id, text: e.name, kind: "entity", x: p.x, y: p.y });
      }
      for (const [id, ov] of overlays) {
        if (out.length >= limit) break;
        if (!ov.label) continue;
        const seat = model.getSeat(id);
        if (!seat || seat.floorId !== floor) continue;
        const p = view.toGlobal({
          x: seat.position.x / metersPerUnit,
          y: seat.position.z / metersPerUnit,
        });
        if (p.x < -40 || p.x > w + 40 || p.y < -24 || p.y > h + 24) continue;
        out.push({ id, text: ov.label, kind: "seat", x: p.x, y: p.y });
      }
      return out;
    },
    focusBounds(bounds: ViewerBounds, focusOpts?: FocusEntityOptions) {
      if (!view) throw new Error("Viewer is not mounted");
      const pad = focusOpts?.padding ?? 48;
      const inset = Math.max(0, Math.min(app.screen.height * 0.7, focusOpts?.bottomInset ?? 0));
      const maxZoom = focusOpts?.maxZoom ?? 2.8;
      const w = Math.max(20, (bounds.maxX - bounds.minX) / metersPerUnit);
      const h = Math.max(20, (bounds.maxZ - bounds.minZ) / metersPerUnit);
      const availW = Math.max(40, app.screen.width - pad * 2);
      const availH = Math.max(40, app.screen.height - pad * 2 - inset);
      const targetScale = Math.min(
        maxZoom,
        Math.max(0.001, Math.min(availW / w, availH / h)),
      );
      const cx = (bounds.minX + bounds.maxX) / 2 / metersPerUnit;
      const cz = (bounds.minZ + bounds.maxZ) / 2 / metersPerUnit + (inset / 2) / targetScale;
      view.setZoom(targetScale, false);
      view.moveCenter(cx, cz);
      redraw(true);
    },
    focusSeat(id: string, focusOpts?: { bottomInset?: number; minScale?: number }) {
      if (!view) throw new Error("Viewer is not mounted");
      const p = model.focusSeat(id);
      const targetScale = Math.max(view.scale.x, focusOpts?.minScale ?? 2);
      const inset = Math.max(0, Math.min(app.screen.height * 0.7, focusOpts?.bottomInset ?? 0));
      view.setZoom(targetScale, false);
      view.moveCenter(
        p.x / metersPerUnit,
        p.z / metersPerUnit + (inset / 2) / targetScale,
      );
      redraw(true);
    },
    moveCenter(x: number, z: number) {
      if (!view || !Number.isFinite(x) || !Number.isFinite(z)) return;
      view.moveCenter(x / metersPerUnit, z / metersPerUnit);
      redraw(true);
    },
    focusEntity(entityId: string, options?: FocusEntityOptions) {
      if (!view) throw new Error("Viewer is not mounted");
      const ref = entityIndex.get(entityId);
      if (!ref) throw new VenueError("UNKNOWN_ENTITY", "空间对象不存在");
      if (ref.floorId !== floor) {
        model.switchFloor(ref.floorId);
      }
      const b = shapeWorldBounds(ref.shape);
      const pad = options?.padding ?? 48;
      const inset = Math.max(
        0,
        Math.min(app.screen.height * 0.7, options?.bottomInset ?? 0),
      );
      const maxZoom = options?.maxZoom ?? 2.8;
      const w = Math.max(20, b.maxX - b.minX);
      const h = Math.max(20, b.maxY - b.minY);
      const targetScale = Math.min(
        maxZoom,
        Math.max(
          0.001,
          Math.min(
            (app.screen.width - pad * 2) / w,
            (app.screen.height - pad * 2 - inset) / h,
          ),
        ),
      );
      view.setZoom(targetScale, false);
      view.moveCenter(
        (b.minX + b.maxX) / 2,
        (b.minY + b.maxY) / 2 + inset / 2 / targetScale,
      );
      redraw(true);
    },
    scale(k: number) {
      if (view && Number.isFinite(k) && k > 0) {
        view.setZoom(view.scale.x * k, true);
        redraw(true);
      }
    },
    pick(event: { clientX: number; clientY: number }) {
      return hitTest(event).placeId;
    },
    pickEntity(event: { clientX: number; clientY: number }) {
      const hit = hitTest(event);
      return hit.entityId && hit.kind
        ? { entityId: hit.entityId, kind: hit.kind }
        : undefined;
    },
  };
  return api;
}
