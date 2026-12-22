import { Graphics, type Application } from "pixi.js";
import type { CameraContainer } from "./camera";
import { drawMarqueeRect } from "./viewer-overlays";
import type { ViewerMarqueeOptions } from "./viewer-types";

interface MarqueeContext {
  app: Application;
  view(): CameraContainer | undefined;
  floor(): string;
  options?: ViewerMarqueeOptions;
  /** World-unit rectangle query, e.g. `space.querySeatsInRect`. */
  query(
    floor: string,
    ax: number,
    ay: number,
    bx: number,
    by: number,
  ): string[];
  onSelect?(seatIds: string[], event: PointerEvent): void;
}

/**
 * Rectangle selection bridge: client → screen → world conversion, the screen-space
 * marquee layer, and the `PointerMarqueePort` handed to `bindPointers`.
 */
export function createViewerMarquee(ctx: MarqueeContext) {
  const { app } = ctx;
  const layer = new Graphics();
  layer.eventMode = "none";
  layer.visible = false;
  let config: ViewerMarqueeOptions = { ...ctx.options };

  const toScreen = (clientX: number, clientY: number) => {
    const rect = app.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) * app.screen.width) / rect.width,
      y: ((clientY - rect.top) * app.screen.height) / rect.height,
    };
  };
  const clear = () => drawMarqueeRect(layer, undefined);
  const clearAndRender = () => {
    clear();
    app.render();
  };

  return {
    layer,
    clear,
    get enabled() {
      return !!config.enabled;
    },
    /** Merge a partial config (or toggle `enabled`). */
    configure(next: boolean | Partial<ViewerMarqueeOptions>) {
      config =
        typeof next === "boolean"
          ? { ...config, enabled: next }
          : { ...config, ...next };
    },
    port: {
      isActive(e: { shiftKey: boolean }) {
        if (!config.enabled) return false;
        return (config.modifier ?? "shift") === "none" ? true : e.shiftKey;
      },
      get minDistance() {
        return config.minDistance ?? 4;
      },
      move(from: { x: number; y: number }, to: { x: number; y: number }) {
        const a = toScreen(from.x, from.y);
        const b = toScreen(to.x, to.y);
        drawMarqueeRect(
          layer,
          {
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            width: Math.abs(b.x - a.x),
            height: Math.abs(b.y - a.y),
          },
          config,
        );
        app.render();
      },
      end(
        from: { x: number; y: number },
        to: { x: number; y: number },
        e: PointerEvent,
      ) {
        clearAndRender();
        const view = ctx.view();
        if (!view || !config.enabled) return;
        const a = toScreen(from.x, from.y);
        const b = toScreen(to.x, to.y);
        const wa = view.toWorld(a.x, a.y);
        const wb = view.toWorld(b.x, b.y);
        ctx.onSelect?.(ctx.query(ctx.floor(), wa.x, wa.y, wb.x, wb.y), e);
      },
      cancel: clearAndRender,
    },
  };
}
