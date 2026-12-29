import type { Graphics } from "pixi.js";
import type { DrawShape } from "./shape";

export const DEFAULT_FONT_FAMILY = "system-ui, -apple-system, sans-serif";

export interface SpatialFeatureStyle {
  fill?: string;
  fillAlpha?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeAlpha?: number;
  dashed?: boolean;
}

export interface ViewerTheme {
  /** 画布背景颜色 */
  background?: string;
  /** 自适应坐标网格线颜色 */
  gridColor?: string;
  fontFamily?: string;
  fallbackColor?: string;
  selectionStroke?: string;
  selectionIconColor?: string;
  tableFill?: string;
  tableStroke?: string;
  /** Automatic row labels only. Defaults to #536c70. */
  rowLabelColor?: string;
  tableLabelColor?: string;
  standingLabelColor?: string;
  noteFill?: string;
  noteStroke?: string;
  routeColor?: string;
  overlayLabelColor?: string;
  /** 原生房间边界 (`doc.room`) 默认样式 */
  room?: SpatialFeatureStyle;
  /** 原生空间要素 (`doc.features`) 按角色划分的默认样式 */
  features?: Partial<
    Record<
      "boundary" | "zone" | "obstacle" | "corridor" | "entrance" | "exit",
      SpatialFeatureStyle
    >
  >;
  seat?: {
    /** Override automatic contrast for ordinary seat numbers. */
    labelColor?: string;
    size?: number;
    radius?: number;
    shape?: "rounded-rect" | "circle";
    /** Optional appearance for physically disabled seats. Explicit visual colors take precedence. */
    disabled?: {
      color?: string;
      /** Draw a diagonal mark in the detail layer. Defaults to false. */
      strike?: boolean;
      /** Draw the built-in note dot. Defaults to true. */
      showNote?: boolean;
    };
  };
}

/** Merge two `ViewerTheme` objects, preserving nested `room`, per-role `features`, and `seat` overrides. */
export function mergeViewerTheme(
  base: ViewerTheme | undefined,
  next: ViewerTheme | undefined,
): ViewerTheme {
  if (!next) return base ? { ...base } : {};
  let mergedFeatures: ViewerTheme["features"] | undefined;
  if (base?.features || next.features) {
    const features: NonNullable<ViewerTheme["features"]> = {};
    if (base?.features) {
      for (const [role, style] of Object.entries(base.features)) {
        if (style) {
          features[role as keyof NonNullable<ViewerTheme["features"]>] = {
            ...style,
          };
        }
      }
    }
    if (next.features) {
      for (const [role, style] of Object.entries(next.features)) {
        if (style) {
          const key = role as keyof NonNullable<ViewerTheme["features"]>;
          features[key] = { ...features[key], ...style };
        }
      }
    }
    mergedFeatures = features;
  }
  return {
    ...base,
    ...next,
    ...(base?.room || next.room
      ? { room: { ...base?.room, ...next.room } }
      : {}),
    ...(mergedFeatures ? { features: mergedFeatures } : {}),
    ...(base?.seat || next.seat
      ? {
          seat: {
            ...base?.seat,
            ...next.seat,
            ...(base?.seat?.disabled || next.seat?.disabled
              ? {
                  disabled: { ...base?.seat?.disabled, ...next.seat?.disabled },
                }
              : {}),
          },
        }
      : {}),
  };
}

export interface ViewerLabels {
  standingCapacity?: (name: string, capacity: number) => string;
  companion?: string;
  emptyBlock?: string;
  canvasAriaLabel?: string;
}

export interface ViewerLodOptions {
  /** Set false to suppress automatic in-canvas row labels. Keeps explicit labels and row rail projection. */
  showRowLabels?: boolean;
  overviewMinSeats?: number;
  overviewMaxScale?: number;
  detailLabelMinScale?: number;
  /** Optional local center spacing in CSS pixels. Isolated seats use detailLabelMinScale. */
  seatLabelPitch?: { showPx: number; hidePx?: number };
  /** Hold a visible overview during camera animation or continuous zoom. Defaults to true. */
  deferDetailDuringTransition?: boolean;
  /** Ordinary seat numbers only. Settle reuses visible numbers during motion and defers new chunk numbers during zoom and transitions. Default auto. */
  seatLabelPolicy?: "auto" | "settle" | "never";
  /** Override motion defaults for auto or settle. Never and the detail threshold take precedence. */
  hideSeatLabelsDuring?: {
    pan?: boolean;
    zoom?: boolean;
    transition?: boolean;
  };
  overlayLabelMinScale?: number;
  rasterMaxScale?: number;
  /** Soft CPU budget per progressive detail pass in ms. Default 4. */
  chunkPaintBudgetMs?: number;
}

export interface ViewerCameraOptions {
  minScale?: number;
  maxScale?: number;
  /** 总控手动缩放开关（默认 true）；设为 false 时同时禁用滚轮、触控板捏合与触摸双指捏合 */
  zoom?: boolean;
  /** 鼠标滚轮缩放开关（默认跟随 zoom） */
  wheel?: boolean;
  /** 桌面触控板捏合缩放开关（默认跟随 zoom） */
  trackpadPinch?: boolean;
  /** 移动端触摸双指捏合缩放开关（默认跟随 zoom） */
  touchPinch?: boolean;
  /** 拖拽平移开关（默认 true） */
  pan?: boolean;
}

export interface ViewerGestureOptions {
  mouseTapSlop?: number;
  touchTapSlop?: number;
}

export interface SeatRenderContext {
  seat: Readonly<DrawShape["list"][number]>;
  selected: boolean;
  color: string;
  alpha: number;
  showNumber: boolean;
  graphics: Graphics;
}

export interface SeatCanvasContext {
  seat: Readonly<DrawShape["list"][number]>;
  color: string;
  alpha: number;
  showNumber: boolean;
  ctx: CanvasRenderingContext2D;
}

export interface EntityRenderContext {
  entity: Readonly<DrawShape["b"]>;
  color: string;
  width: number;
  height: number;
  outline?: ReadonlyArray<{ x: number; y: number }>;
  holes?: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>;
  graphics: Graphics;
}

export interface ViewerRenderHooks {
  /** 返回 true 表示宿主已接管该座位主体绘制，跳过默认形状 */
  drawSeat?: (ctx: SeatRenderContext) => boolean | void;
  /** 返回 true 表示宿主已接管选中态绘制，跳过默认描边与勾号 */
  drawSelection?: (ctx: SeatRenderContext) => boolean | void;
  /**
   * 面向万席级 `rowRaster` 栅格化快路径的自定义 Canvas2D 绘制钩子。
   * 返回 true 表示宿主已接管该座位绘制；选中座位仍会走矢量 `drawSelection`。
   */
  drawSeatCanvas?: (ctx: SeatCanvasContext) => boolean | void;
  /**
   * 返回 true 表示宿主已接管 `object` / `stage` / `x-*` 自定义实体绘制，跳过默认填充与轮廓。
   * 返回 false/void 时在默认绘制前可叠加装饰，或继续走默认绘制。
   */
  drawEntity?: (ctx: EntityRenderContext) => boolean | void;
}
