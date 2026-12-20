import type { Graphics } from "pixi.js";
import type { DrawShape } from "./shape";

export const DEFAULT_FONT_FAMILY = "system-ui, -apple-system, sans-serif";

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
  tableLabelColor?: string;
  standingLabelColor?: string;
  noteFill?: string;
  noteStroke?: string;
  routeColor?: string;
  overlayLabelColor?: string;
  seat?: {
    size?: number;
    radius?: number;
    shape?: "rounded-rect" | "circle";
  };
}

export interface ViewerLabels {
  standingCapacity?: (name: string, capacity: number) => string;
  companion?: string;
  emptyBlock?: string;
  canvasAriaLabel?: string;
}

export interface ViewerLodOptions {
  overviewMinSeats?: number;
  overviewMaxScale?: number;
  detailLabelMinScale?: number;
  overlayLabelMinScale?: number;
  rasterMaxScale?: number;
}

export interface ViewerCameraOptions {
  minScale?: number;
  maxScale?: number;
  wheel?: boolean;
  trackpadPinch?: boolean;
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

export interface ViewerRenderHooks {
  /** 返回 true 表示宿主已接管该座位主体绘制，跳过默认形状 */
  drawSeat?: (ctx: SeatRenderContext) => boolean | void;
  /** 返回 true 表示宿主已接管选中态绘制，跳过默认描边与勾号 */
  drawSelection?: (ctx: SeatRenderContext) => boolean | void;
}
