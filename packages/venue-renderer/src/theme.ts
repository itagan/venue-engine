import { mergeText, type TextStyle, type TextRole } from "./text";
import type { Graphics } from "pixi.js";
import type { DrawShape } from "./shape";

export const DEFAULT_FONT_FAMILY = "system-ui, -apple-system, sans-serif";

import type { ReadView, SpatialFeatureStyle } from "@itagan/venue-model";
export type { SpatialFeatureStyle };
export interface ViewerTheme {
  /** 画布背景颜色 */
  background?: string;
  /** 自适应坐标网格线颜色 */
  gridColor?: string;
  fontFamily?: string;
  text?: Partial<Record<TextRole, TextStyle>>;
  fallbackColor?: string;
  selectionStroke?: string;
  selectionIconColor?: string;
  /** Return a style to include this boundary in overview too. Width in drawing units. */
  boundaryStyle?: (
    id: string,
    objectType: string | undefined,
    entityColor: string,
  ) =>
    | {
        color?: string;
        fillAlpha?: number;
        strokeWidth?: number;
        strokeColor?: string;
        strokeAlpha?: number;
      }
    | undefined;
  tableFill?: string;
  tableStroke?: string;
  /** Automatic row labels only. Defaults to #536c70. */
  rowLabelColor?: string;
  /** Hide the built-in table name when another layer supplies it. */
  showTableLabels?: boolean;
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
    /** Optional selection style. "fill" and "inset" stay within `size` on the native fast path. */
    selection?: {
      mode?: "outline" | "fill" | "inset";
      fill?: string;
      stroke?: string;
      iconColor?: string;
      strokeWidth?: number;
    };
  };
}

/** Merge two `ViewerTheme` objects, preserving nested `room`, per-role `features`, and `seat` overrides. */
export function mergeViewerTheme(
  base: ViewerTheme | undefined,
  next: ViewerTheme | undefined,
): ViewerTheme {
  const merged = { ...base, ...next };
  if (next?.text) merged.text = mergeText(base?.text, next.text);
  if (base?.room || next?.room) merged.room = { ...base?.room, ...next?.room };
  if (base?.features || next?.features) {
    const features: NonNullable<ViewerTheme["features"]> = {};
    for (const layer of [base?.features, next?.features]) {
      for (const [role, style] of Object.entries(layer ?? {})) {
        const key = role as keyof typeof features;
        if (style) features[key] = { ...features[key], ...style };
      }
    }
    merged.features = features;
  }
  if (base?.seat || next?.seat) {
    const seat = { ...base?.seat, ...next?.seat };
    if (seat.disabled || base?.seat?.disabled)
      seat.disabled = { ...base?.seat?.disabled, ...next?.seat?.disabled };
    if (seat.selection || base?.seat?.selection)
      seat.selection = { ...base?.seat?.selection, ...next?.seat?.selection };
    merged.seat = seat;
  }
  return merged;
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
  /** Soft CPU budget per progressive detail pass in ms. Default 4. Compact settle at 10k+ seats starts at 2 and can use 3.5 after two smooth 60 Hz intervals. */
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
  seat: ReadView<DrawShape["list"][number]>;
  selected: boolean;
  color: string;
  alpha: number;
  showNumber: boolean;
  graphics: Graphics;
}

export interface SeatCanvasContext {
  seat: ReadView<DrawShape["list"][number]>;
  color: string;
  alpha: number;
  showNumber: boolean;
  ctx: CanvasRenderingContext2D;
}

export interface EntityRenderContext {
  entity: ReadView<DrawShape["b"]>;
  color: string;
  width: number;
  height: number;
  outline?: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  holes?: ReadonlyArray<
    ReadonlyArray<{ readonly x: number; readonly y: number }>
  >;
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

/** Atlas margins must accommodate half the maximum supported stroke. */
export const BOUNDARY_MARGIN = 12;
export function boundaryStyle(
  theme: ViewerTheme | undefined,
  b: DrawShape["b"],
  fallback: string,
) {
  const style = theme?.boundaryStyle?.(b.id, b.objectType, b.color);
  if (!style) return;
  const {
    color = fallback,
    fillAlpha = 0.07,
    strokeWidth = 2,
    strokeAlpha = 1,
  } = style;
  return {
    color,
    strokeColor: style.strokeColor ?? color,
    strokeAlpha: strokeAlpha >= 0 && strokeAlpha <= 1 ? strokeAlpha : 1,
    alpha: fillAlpha >= 0 && fillAlpha <= 1 ? fillAlpha : 0.07,
    width:
      strokeWidth >= 0 && strokeWidth <= 2 * BOUNDARY_MARGIN ? strokeWidth : 2,
  };
}
