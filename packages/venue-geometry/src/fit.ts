// Adapted from smart-seating-platform c16e4ae, apps/admin-web/src/venue-viewport.ts
/** 纯视口数学：原型与正式版共享观察坐标，不引用场景命令、权限或持久化。 */
export type Point = { x: number; z: number };
export type Viewport = Point & { width: number; depth: number };

// 全场预留4%边距；缩放始终沿固定基准宽深同比变化，保持SVG等比投影。
export function fitViewport(width: number, depth: number): Viewport {
  const pad = Math.max(width, depth) * 0.04;
  return { x: -pad, z: -pad, width: width + 2 * pad, depth: depth + 2 * pad };
}

/**
 * SVG 使用 xMidYMid meet，较长的一边在 viewBox 外仍可绘制和拾取。
 * 只扩展渲染裁剪范围，缩放、定位与相机快照继续使用原视口，避免反复放大时漂移。
 */
export function visibleSvgViewport(
  view: Viewport,
  size: { width: number; height: number },
): Viewport {
  const scale = Math.min(size.width / view.width, size.height / view.depth);
  if (!Number.isFinite(scale) || scale <= 0) return view;
  const width = size.width / scale;
  const depth = size.height / scale;
  return {
    x: view.x - (width - view.width) / 2,
    z: view.z - (depth - view.depth) / 2,
    width,
    depth,
  };
}

export function focusViewport(
  fit: Viewport,
  o: { minX: number; maxX: number; minZ: number; maxZ: number },
  bottomFraction = 0,
  maxZoom = 8,
  size?: { width: number; height: number },
): Viewport {
  const covered = Math.min(0.8, Math.max(0, bottomFraction));
  // 适配整片桌席时利用 SVG 等比绘制的两侧留白。返回值仍沿用全场宽深比，
  // 后续滚轮缩放才能沿用同一锚点，避免聚焦后第一次滚动跳位。
  const available = size ? visibleSvgViewport(fit, size) : fit;
  // 最外侧姓名在座位旁边横排，额外保留左右各 64 像素、上下各 28 像素。
  // 狭小画布最多留出四分之一，避免为文字反而缩到全场比例以下。
  const captionLimit =
    size && size.width && size.height
      ? Math.min(
          (available.width * Math.max(0.75, 1 - 128 / size.width)) /
            Math.max(0.01, o.maxX - o.minX),
          (available.depth * Math.max(0.75, 1 - 56 / size.height)) /
            Math.max(0.01, o.maxZ - o.minZ),
        )
      : Infinity;
  const upper = Math.max(8, maxZoom);
  const zoom = Math.max(
    size ? 1 : 0.25,
    Math.min(
      upper,
      captionLimit,
      Math.min(
        available.width / (o.maxX - o.minX + 1.6),
        (available.depth * (1 - covered)) / (o.maxZ - o.minZ + 1.6),
      ),
    ),
  );
  const width = fit.width / zoom,
    depth = fit.depth / zoom;
  return {
    x: (o.minX + o.maxX - width) / 2,
    z: (o.minZ + o.maxZ - depth * (1 - covered)) / 2,
    width,
    depth,
  };
}
