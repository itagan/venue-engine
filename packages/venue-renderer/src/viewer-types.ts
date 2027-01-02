import type { ReadView } from "@itagan/venue-model";
import type { Container } from "pixi.js";
import type { VenueDocument, VenueSpatialFeature } from "@itagan/venue-model";
import type { SeatVisualState } from "@itagan/venue-model/seat-state";
import type { CacheBudget } from "./cache-budget";
import type { EntityRegistry } from "./entity-registry";
import type {
  RenderBackendInfo,
  RenderBackendPreference,
} from "./render-adapter";
import type { LayerVisibility } from "./viewer-layers";
import type {
  ViewerCameraOptions,
  ViewerGestureOptions,
  ViewerLabels,
  ViewerLodOptions,
  ViewerRenderHooks,
  ViewerTheme,
} from "./theme";

export interface ViewerMarqueeOptions {
  /** 是否开启矩形框选模式（默认 false，零破坏现有平移/点击行为） */
  enabled?: boolean;
  /** 触发框选的修饰键，默认 "shift"；设为 "none" 时主按键拖拽直接框选 */
  modifier?: "shift" | "none";
  /** 视为有效框选的最小拖拽像素距离，默认 4 */
  minDistance?: number;
  fill?: string;
  fillAlpha?: number;
  stroke?: string;
  strokeWidth?: number;
}

export interface ViewerViewportState {
  /** 相对适屏倍率的百分比（100 = 适屏） */
  zoom: number;
  /** 原始视口缩放比例 */
  scale: number;
  /** 视口中心世界坐标（米） */
  center: { x: number; z: number };
}

export interface ViewerViewportMetrics {
  /** 相对初始适屏的缩放百分比（100 = 适屏） */
  zoom: number;
  /** 当前原始视口缩放比例 */
  scale: number;
  /** 当前楼层适屏基准倍率 */
  baseScale: number;
  /** 画布容器宽高（CSS px） */
  screen: { width: number; height: number };
  /** 扣除 padding 与 bottomInset 后的可用视口宽高（CSS px） */
  availableScreen: { width: number; height: number };
  /** 当前楼层内容在世界坐标系（米）与当前屏幕坐标系（CSS px）下的投影尺寸 */
  content: {
    worldBounds: ViewerBounds;
    screenBounds: { minX: number; maxX: number; minY: number; maxY: number };
    screenWidth: number;
    screenHeight: number;
  };
  /** 当前缩放下内容是否超出可用视口 */
  overflowsX: boolean;
  overflowsY: boolean;
  overflows: boolean;
}

export interface FocusEntityOptions {
  /** 适屏四周留白像素，默认 48 */
  padding?: number;
  /** 最大缩放比例上限，默认 2.8 */
  maxZoom?: number;
  /** 底部预留安全像素（如移动端底抽屉高度），居中时会向上避让 */
  bottomInset?: number;
  /** 可选平滑相机补间动画时长（毫秒），默认 0（瞬时跳转） */
  durationMs?: number;
  /** 可选自定义缓动曲线函数 (t in [0, 1]) => [0, 1]，默认 easeOutCubic */
  easing?: (t: number) => number;
  /** 动画完成或瞬时跳转完成后的回调 */
  onComplete?: () => void;
  /** 动画被用户拖拽/滚轮或新聚焦打断时的回调 */
  onCancel?: () => void;
}

export interface FocusSeatOptions {
  /** 底部预留安全像素（如移动端底抽屉高度），居中时会向上避让 */
  bottomInset?: number;
  /** 聚焦单座时的最小缩放倍率，默认 2 */
  minScale?: number;
  /** 可选平滑相机补间动画时长（毫秒），默认 0（瞬时跳转） */
  durationMs?: number;
  /** 可选自定义缓动曲线函数 (t in [0, 1]) => [0, 1]，默认 easeOutCubic */
  easing?: (t: number) => number;
  /** 动画完成或瞬时跳转完成后的回调 */
  onComplete?: () => void;
  /** 动画被用户拖拽/滚轮或新聚焦打断时的回调 */
  onCancel?: () => void;
}

export interface FitOptions {
  /** 适屏四周留白像素（默认水平 16、垂直 37） */
  padding?: number;
  /** 底部预留安全像素（如移动端底抽屉高度） */
  bottomInset?: number;
  /** 最大初始适屏倍率上限，默认 1.5 */
  maxZoom?: number;
  /** 可选额外参与适屏计算的边界（世界米制坐标），用于包含宿主自绘场地外框等非座位区域 */
  bounds?: ViewerBounds;
  /** 可选平滑相机补间动画时长（毫秒），默认 0（瞬时跳转） */
  durationMs?: number;
  /** 可选自定义缓动曲线函数 (t in [0, 1]) => [0, 1]，默认 easeOutCubic */
  easing?: (t: number) => number;
  /** 动画完成或瞬时跳转完成后的回调 */
  onComplete?: () => void;
  /** 动画被用户拖拽/滚轮或新聚焦打断时的回调 */
  onCancel?: () => void;
}

export interface ProjectRowRailOptions {
  /** Default row-center. Other modes choose the visible seat nearest a viewport edge or container-local CSS x. */
  anchor?:
    "row-center" | "viewport-left" | "viewport-right" | { screenX: number };
  /** 指定楼层 ID，默认使用当前激活楼层 */
  floorId?: string;
  /** 可选仅统计指定区块/看台（entityId）内的座位排 */
  entityId?: string;
  /** 可选过滤参与排号条投影的座位 */
  filter?: (seat: ReadView<import("@itagan/venue-model").VenueSeat>) => boolean;
  /** 可选自定义排号提取/格式化函数（返回空值则跳过），默认读取 seat.rowLabel */
  formatRowLabel?: (
    seat: ReadView<import("@itagan/venue-model").VenueSeat>,
  ) => string | undefined;
  /** 估算单排高度所用的排距基准（米），默认 0.55 */
  seatPitchMeters?: number;
  /** 单排胶囊最小/最大屏幕高度（CSS px），默认 16 / 44 */
  minHeight?: number;
  maxHeight?: number;
  /** 启用排号避让，并指定相邻胶囊的最小纵向间距（CSS px）。省略时返回全部投影。保留项的锚点不移动。 */
  minGapPx?: number;
}

export interface ProjectedRowRailItem {
  /** 排号文本（如 "1"、"A"） */
  rowLabel: string;
  /** 排号锚点（默认整排中心）在画布容器内的屏幕 X 坐标（CSS px） */
  screenX: number;
  /** 排号锚点（默认整排中心）在画布容器内的屏幕 Y 坐标（CSS px） */
  screenY: number;
  /** 该排最左端座位中心在画布容器内的屏幕 X 坐标（CSS px） */
  minScreenX: number;
  /** 该排最右端座位中心在画布容器内的屏幕 X 坐标（CSS px） */
  maxScreenX: number;
  /** 建议的单排胶囊高度（CSS px） */
  height: number;
  /** 该排包含的可见座位数 */
  seatCount: number;
  /** 该排跨越的所属区块/看台 ID 列表 */
  entityIds: string[];
  /** 该排中心在世界坐标系的米制位置 */
  worldCenter: { x: number; z: number };
  /** 所属楼层 ID */
  floorId: string;
  /** 左侧同行邻近其他区块座位的屏幕像素间隙（无邻近遮挡时为 undefined） */
  clearLeftPx?: number;
  /** 右侧同行邻近其他区块座位的屏幕像素间隙（无邻近遮挡时为 undefined） */
  clearRightPx?: number;
  /** 推荐放置排号的一侧（优先选择无邻区遮挡或间隙更大的一侧） */
  recommendedSide?: "left" | "right";
}

export interface ViewerBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RouteOverlay {
  /** Defaults to the active floor when set. */
  floorId?: string;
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

export interface ProjectLabelsOptions {
  /** 最多返回的标签数量。有限值向下取整，非正值返回空数组，省略或非有限值使用 120。 */
  limit?: number;
  /** 当前帧优先展示的 ID 集合。先受楼层、图层、类别、缩放与 priority 过滤，再按原顺序优先排布。 */
  priorityIds?: readonly string[];
  /** 可见候选的优先级，数值越大越靠前，同级保持原顺序。非有限值按 0，false 排除。 */
  priority?: (label: Readonly<ProjectedLabel2D>) => number | false;
  /** 按标签类别指定优先级顺序（如 `["feature", "entity", "seat"]`），靠前者优先保留。 */
  priorityOrder?: readonly ProjectedLabel2D["kind"][];
  /** 屏幕 CSS 像素保留区，x/y 为中心。即使关闭标签间避让，也跳过与保留区碰撞的标签。 */
  reservedAreas?: readonly {
    x: number;
    y: number;
    width: number;
    height: number;
  }[];
  /** 是否启用屏幕空间 AABB 避让（默认 false，保持与 0.15 行为完全兼容） */
  avoidOverlap?: boolean;
  /** 避让外扩间距（CSS 像素，默认 4；对标签间避让和保留区均生效） */
  gap?: number;
  /**
   * 仅当当前相机 scale >= minSeatLabelScale 时才输出 kind === "seat" 的标签。
   * 低缩放下自动跳过座位标签，保留 feature / entity 标签不被挤出 limit。
   */
  minSeatLabelScale?: number;
  /** 可选类别过滤，缺省输出全部类别（"seat" | "feature" | "entity"） */
  kinds?: readonly ProjectedLabel2D["kind"][];
  /**
   * 可选自定义标签边界估算函数（CSS 像素），用于精确匹配宿主 HTML 胶囊宽高；
   * 缺省使用轻量字符宽度估算（区分 CJK/ASCII）与默认高度 22px。
   */
  measure?: (label: ProjectedLabel2D) => { width: number; height: number };
}

export type OverlayLabelMode = "canvas" | "external" | "none";

export type { SeatOverlay } from "@itagan/venue-model/seat-state";

/** Measurements from the last completed frame. CPU timings include no GPU timer. */
export type ViewerRenderDiagnostics = Readonly<{
  detailMode: "overview" | "rowRaster" | "vector" | "mixed";
  seatLabels: "hidden" | "deferred" | "visible";
  cpuFrameMs: number;
  cpuDetailMs: number;
  paintedChunks: number;
  /** Seats in newly painted chunks, counting a paired seat/number pass only once. */
  paintedSeats: number;
  pendingChunks: number;
  rowRasterChunks: number;
  vectorChunks: number;
  /** Estimated memory for row textures, including cached chunks offscreen. */
  rowTextureBytes: number;
  rowTextureLimitBytes: number;
  /** Visible vector chunks by row texture fallback reason. Overview has no detail chunks. */
  rowCacheSkippedReasons: Readonly<
    Partial<Record<import("./row-raster").RowCacheSkipReason, number>>
  >;
  /** New or redrawn row raster sources in this frame. */
  rowTextureWrites: number;
  /** Full pixel area of those sources. GPU upload extent and timing may differ. */
  rowTextureWritePixels: number;
}>;

/** Options accepted by `createPixiViewer`. */
export interface PixiViewerOptions {
  /** Collect per-frame CPU timings and detail counters. Off by default. */
  diagnostics?: boolean;
  /** Optional CSS-pixel layer, rendered after all world layers. */
  screenOverlay?: {
    background?: Container;
    resetInput?(): void;
    layer: Container;
    draw(
      frame: import("@itagan/venue-model/markers").MarkerViewport,
      canvas: HTMLCanvasElement,
    ): void;
  };
  layers?: LayerVisibility;
  chunkSize?: number;
  /** Compact caps the drawing buffer at CSS resolution and disables MSAA. */
  renderProfile?: "auto" | "quality" | "compact";
  /**
   * 渲染后端偏好与降级链（默认 `"auto"`，等价 `["webgl", "canvas"]`）。
   * 支持指定 `"webgl"` / `"webgpu"` / `"canvas"` 或优先级数组。
   */
  renderBackend?: RenderBackendPreference;
  /** 当渲染后端完成初始化或发生自动降级时触发通知 */
  onRenderBackendChange?: (info: RenderBackendInfo) => void;
  /** Optional device pixel ratio cap (1–4). Defaults to 1 in compact mode, 2 otherwise. */
  maxResolution?: number;
  /** Notify once on crossing the estimated atlas + row texture budget. */
  textureWarningBytes?: number;
  cacheBudget?: CacheBudget;
  onTexturePressure?: (bytes: number) => void;
  onPaint?: (entityId: string, seatCount: number) => void;
  label?: (
    seat: ReadView<import("@itagan/venue-model").VenueSeat>,
  ) => string | undefined;
  validate?: (doc: ReadView<VenueDocument>) => readonly string[];
  style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
  /** Custom predicate for non-seat selectable areas (defaults to kind === "standing"). */
  isSelectableArea?: (
    entity: ReadView<import("@itagan/venue-model").VenueEntity>,
  ) => boolean;
  /** 显示自适应世界坐标网格（默认 false） */
  grid?: boolean;
  /** 原生绘制 `doc.room` 房间边界层（默认 true，不可拾取） */
  showRoom?: boolean;
  /** 原生绘制 `doc.features` 空间要素层（默认 true，不可拾取） */
  showFeatures?: boolean;
  /** 允许点击拾取 doc.features 空间要素（默认 false，零破坏现有行为） */
  pickableFeatures?: boolean;
  /** 低倍率全景下座位/区域的最小屏幕命中半径（CSS 像素，默认不额外扩大；移动端推荐 10–14） */
  minHitRadiusPx?: number;
  /**
   * 座位覆盖层文本（SeatOverlay.label）渲染模式（默认 "canvas"）：
   * - "canvas"：画布内按 lod.overlayLabelMinScale 渲染 Pixi 文本，且 projectLabels() 可投影；
   * - "external"：跳过画布内 Pixi 文本创建（避免与宿主 HTML 胶囊重影并节省文本纹理内存），
   *   仍正常绘制 ringColor/badgeColor，并由 projectLabels() 投影文本；
   * - "none"：画布内与 projectLabels() 均不渲染/投影座位覆盖层文本（仅保留 ringColor/badgeColor）。
   */
  overlayLabelMode?: OverlayLabelMode;
  /** 初始画布主题颜色、字体与座位几何 Token */
  theme?: ViewerTheme;
  /** 可覆盖的展示文案与无障碍标签 */
  labels?: ViewerLabels;
  formatText?: import("./text").TextFormatter;
  /** LOD 切换与栅格化阈值 */
  lod?: ViewerLodOptions;
  /** 声明式实体渲染与拾取能力注册表 */
  entityRegistry?: EntityRegistry;
  /** 自定义座位与选中态绘制钩子 */
  renderHooks?: ViewerRenderHooks;
  /** 相机缩放范围与滚轮/捏合/平移开关 */
  camera?: ViewerCameraOptions;
  /** 手势点击容差配置 */
  gesture?: ViewerGestureOptions;
  /** 可选矩形框选模式（默认关闭） */
  marquee?: ViewerMarqueeOptions;
  /** 框选松手后的回调，返回当前楼层选框内可见且可拾取的座位 ID 列表 */
  onMarqueeSelect?: (seatIds: string[], event: PointerEvent) => void;
  /** 派发 onPick/onPickEntity/onPickFeature 前的拦截钩子；返回 false 阻止默认派发 */
  onBeforePick?: (
    hit: {
      placeId?: string;
      entityId?: string;
      kind?: string;
      featureId?: string;
      featureRole?: VenueSpatialFeature["role"];
    },
    event: PointerEvent,
  ) => boolean | void;
}
