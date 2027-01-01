import { Container, type DestroyOptions } from "pixi.js";

/**
 * 轻量 2D 相机容器：替代 pixi-viewport，只依赖 pixi.js 基础 Container，
 * 提供平移、缩放、屏幕/世界坐标互转、滚轮缩放（含触控板 pinch）与变更通知。
 * 需要惯性滑行、回弹等高级特效的宿主，可在应用层自行接入 pixi-viewport 或自定义控制器。
 */
export class CameraContainer extends Container {
  declare private screenWidth: number;
  declare private screenHeight: number;
  declare private minScale: number;
  declare private maxScale: number;
  declare private wheelEnabled: boolean;
  declare private trackpadPinchEnabled: boolean;
  declare private wheelAbort?: AbortController;
  declare readonly plugins: {
    pause(name: string): void;
    resume(name: string): void;
  };

  constructor(...args: ConstructorParameters<typeof Container>) {
    super(...args);
    this.screenWidth = 1;
    this.screenHeight = 1;
    this.minScale = 0.001;
    this.maxScale = 10;
    this.wheelEnabled = true;
    this.trackpadPinchEnabled = true;
    this.plugins = {
      pause: (name) => {
        if (name === "wheel") this.wheelEnabled = false;
      },
      resume: (name) => {
        if (name === "wheel") this.wheelEnabled = true;
      },
    };
  }

  resize(width: number, height: number) {
    this.screenWidth = Math.max(1, width);
    this.screenHeight = Math.max(1, height);
  }

  get center() {
    const s = this.scale.x || 1;
    return {
      x: (this.screenWidth / 2 - this.x) / s,
      y: (this.screenHeight / 2 - this.y) / s,
    };
  }

  clampZoom(options: { minScale?: number; maxScale?: number }) {
    if (options.minScale !== undefined && options.minScale > 0) {
      this.minScale = options.minScale;
    }
    if (options.maxScale !== undefined && options.maxScale >= this.minScale) {
      this.maxScale = options.maxScale;
    }
    return this;
  }

  private clampScale(scale: number) {
    if (!Number.isFinite(scale) || scale <= 0) return this.scale.x || 1;
    return Math.min(this.maxScale, Math.max(this.minScale, scale));
  }

  setZoom(scale: number, center = false) {
    const next = this.clampScale(scale);
    const prev = this.scale.x || 1;
    if (center) {
      const c = this.center;
      this.scale.set(next);
      this.position.set(
        this.screenWidth / 2 - c.x * next,
        this.screenHeight / 2 - c.y * next,
      );
    } else {
      this.scale.set(next);
    }
    if (next !== prev) this.emit("zoomed", this);
  }

  moveCenter(x: number, y: number) {
    const s = this.scale.x || 1;
    this.position.set(
      this.screenWidth / 2 - x * s,
      this.screenHeight / 2 - y * s,
    );
    this.emit("moved", this);
  }

  /** Convert viewport CSS pixels to logical canvas pixels, independent of DPR. */
  local(rect: DOMRect, clientX: number, clientY: number) {
    return {
      x:
        (clientX - rect.left) *
        (rect.width ? this.screenWidth / rect.width : 1),
      y:
        (clientY - rect.top) *
        (rect.height ? this.screenHeight / rect.height : 1),
    };
  }

  toWorld(screenX: number, screenY: number) {
    const s = this.scale.x || 1;
    return {
      x: (screenX - this.x) / s,
      y: (screenY - this.y) / s,
    };
  }

  toScreen(worldX: number, worldY: number) {
    const s = this.scale.x || 1;
    return {
      x: worldX * s + this.x,
      y: worldY * s + this.y,
    };
  }

  setWheelOptions(options: { wheel?: boolean; trackpadPinch?: boolean }) {
    if (options.wheel !== undefined) this.wheelEnabled = options.wheel;
    if (options.trackpadPinch !== undefined) {
      this.trackpadPinchEnabled = options.trackpadPinch;
    }
  }

  wheel(
    canvas: HTMLCanvasElement,
    options?: { wheel?: boolean; trackpadPinch?: boolean },
  ) {
    this.wheelAbort?.abort();
    const controller = new AbortController();
    this.wheelAbort = controller;
    if (options?.wheel !== undefined) this.wheelEnabled = options.wheel;
    if (options?.trackpadPinch !== undefined) {
      this.trackpadPinchEnabled = options.trackpadPinch;
    }
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.wheelEnabled && !(e.ctrlKey && this.trackpadPinchEnabled)) {
          return;
        }
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const { x: sx, y: sy } = this.local(rect, e.clientX, e.clientY);
        const anchor = this.toWorld(sx, sy);
        const factor =
          e.ctrlKey && this.trackpadPinchEnabled
            ? Math.exp(-e.deltaY * 0.01)
            : this.wheelEnabled
              ? Math.pow(1.0015, -e.deltaY)
              : 1;
        if (factor === 1) return;
        const prev = this.scale.x || 1;
        const next = this.clampScale(prev * factor);
        if (next === prev) return;
        this.scale.set(next);
        this.position.set(sx - anchor.x * next, sy - anchor.y * next);
        this.emit("zoomed", this);
      },
      { passive: false, signal: controller.signal },
    );
    return this;
  }

  override destroy(options?: DestroyOptions) {
    this.wheelAbort?.abort();
    this.wheelAbort = undefined;
    super.destroy(options);
  }
}
