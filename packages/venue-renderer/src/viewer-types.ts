import type { Container } from "pixi.js";
import type { VenueDocument, VenueSpatialFeature } from "@itagan/venue-model";
import type { SeatVisualState } from "@itagan/venue-model/seat-state";
import type { CacheBudget } from "./cache-budget";
import type { EntityRegistry } from "./entity-registry";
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

/**
 * 轻量座位覆盖层：在不修改 VenueDocument 或占用 styleId 的前提下，
 * 按 seatId 附加外圈高亮、角标圆点与短文本标签（如姓名、票价、分组标记）。
 * 文本渲染模式由 `PixiViewerOptions.overlayLabelMode` 控制（`"canvas"` / `"external"` / `"none"`）。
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

/** Options accepted by `createPixiViewer`. */
export interface PixiViewerOptions {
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
  /** Optional device pixel ratio cap (1–4). Defaults to 1 in compact mode, 2 otherwise. */
  maxResolution?: number;
  /** Notify once on crossing the estimated atlas + row texture budget. */
  textureWarningBytes?: number;
  cacheBudget?: CacheBudget;
  onTexturePressure?: (bytes: number) => void;
  onPaint?: (entityId: string, seatCount: number) => void;
  label?: (
    seat: Readonly<import("@itagan/venue-model").VenueSeat>,
  ) => string | undefined;
  validate?: (doc: VenueDocument) => readonly string[];
  style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
  /** Custom predicate for non-seat selectable areas (defaults to kind === "standing"). */
  isSelectableArea?: (
    entity: Readonly<import("@itagan/venue-model").VenueEntity>,
  ) => boolean;
  /** 显示自适应世界坐标网格（默认 false） */
  grid?: boolean;
  /** 原生绘制 `doc.room` 房间边界层（默认 true，不可拾取） */
  showRoom?: boolean;
  /** 原生绘制 `doc.features` 空间要素层（默认 true，不可拾取） */
  showFeatures?: boolean;
  /** 允许点击拾取 doc.features 空间要素（默认 false，零破坏现有行为） */
  pickableFeatures?: boolean;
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
