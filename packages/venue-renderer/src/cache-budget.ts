import { VenueError } from "@itagan/venue-model/viewer";

/** Per-surface RGBA8 limits. Omit a field for the profile default. */
export interface CacheBudget {
  overviewBytes?: number;
  rowBytes?: number;
  stampBytes?: number;
  releaseInactive?: boolean;
}

export function cacheLimits(compact: boolean, options: CacheBudget = {}) {
  const mib = 1024 * 1024;
  const max = compact ? 1280 : 3072;
  const overview = max * max * 4;
  const rows = (compact ? 16 : 24) * mib;
  if (
    !options ||
    typeof options !== "object" ||
    Array.isArray(options) ||
    Object.entries(options).some(([key, value]) =>
      key === "releaseInactive"
        ? typeof value !== "boolean"
        : !["overviewBytes", "rowBytes", "stampBytes"].includes(key) ||
          !Number.isSafeInteger(value) ||
          value < (key === "overviewBytes" ? 256 * 256 * 4 : 0),
    )
  )
    throw new VenueError("INVALID_ARGUMENT", "缓存预算无效");
  const side = Math.floor(
    Math.sqrt(Math.min(options.overviewBytes ?? overview, overview) / 4),
  );
  return {
    overviewBytes: side * side * 4,
    rowBytes: Math.min(options.rowBytes ?? rows, rows),
    stampBytes: compact ? Math.min(options.stampBytes ?? 4 * mib, 4 * mib) : 0,
    releaseInactive: options.releaseInactive ?? false,
  };
}

export function resolveRenderResolution(
  maxResolution: number | undefined,
  compact: boolean,
  dpr = globalThis.devicePixelRatio || 1,
): number {
  if (
    maxResolution !== undefined &&
    (!Number.isFinite(maxResolution) || maxResolution < 1 || maxResolution > 4)
  )
    throw new VenueError("INVALID_ARGUMENT", "最大渲染倍率无效");
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Math.min(Math.max(1, safeDpr), maxResolution ?? (compact ? 1 : 2));
}

export function cacheUsage(
  limits: ReturnType<typeof cacheLimits>,
  overview: { pixels: number; stampPixels: number },
  layer: { pixels(): number },
) {
  return {
    limits: { ...limits },
    overviewBytes: overview.pixels * 4,
    rowBytes: layer.pixels() * 4,
    staticCanvasBytes: overview.stampPixels * 4,
  };
}
