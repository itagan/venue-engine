import type { Application } from "pixi.js";

/** Supported 2D PixiJS rendering backends. */
export type RenderBackendType = "webgl" | "webgpu" | "canvas";

/**
 * Preferred 2D rendering backend or ordered fallback chain.
 * `"auto"` resolves to `["webgl", "canvas"]`.
 */
export type RenderBackendPreference =
  "auto" | RenderBackendType | readonly RenderBackendType[];

/** Metadata describing the resolved rendering backend and any fallback path. */
export interface RenderBackendInfo {
  backend: RenderBackendType;
  fallbackFrom?: RenderBackendType[];
  reason?: string;
}

export interface AdapterInitOptions {
  compact: boolean;
  resolution: number;
  preference?: RenderBackendPreference;
}

/**
 * Pluggable 2D rendering adapter contract decoupling viewer lifecycle
 * from a specific GPU/Canvas backend implementation.
 */
export interface ViewerRenderAdapter {
  readonly backend: RenderBackendType;
  init(
    canvasHost: HTMLElement,
    options: AdapterInitOptions,
  ): Promise<HTMLCanvasElement>;
  resize(width: number, height: number): void;
  render(): void;
  destroy(): void;
}

const VALID_BACKENDS = new Set<RenderBackendType>([
  "webgl",
  "webgpu",
  "canvas",
]);

/** Normalize `RenderBackendPreference` into a deduplicated, ordered backend list. */
export function resolveBackendChain(
  preference: RenderBackendPreference = "auto",
): RenderBackendType[] {
  if (preference === "auto") return ["webgl", "canvas"];
  if (typeof preference === "string") {
    return VALID_BACKENDS.has(preference) ? [preference] : ["webgl", "canvas"];
  }
  const seen = new Set<RenderBackendType>();
  const chain: RenderBackendType[] = [];
  for (const item of preference) {
    if (VALID_BACKENDS.has(item) && !seen.has(item)) {
      seen.add(item);
      chain.push(item);
    }
  }
  return chain.length ? chain : ["webgl", "canvas"];
}

export interface InitAppWithFallbackOptions {
  compact: boolean;
  resolution: number;
  preference?: RenderBackendPreference;
}

/**
 * Initialize a PixiJS `Application` by trying each backend in `resolveBackendChain(preference)`.
 * Returns the resolved `RenderBackendInfo` on success or rethrows the last error if all fail.
 */
export async function initPixiAppWithFallback(
  app: Application,
  options: InitAppWithFallbackOptions,
): Promise<RenderBackendInfo> {
  const chain = resolveBackendChain(options.preference);
  const failed: RenderBackendType[] = [];
  let lastError: unknown;
  let lastReason: string | undefined;

  for (const backend of chain) {
    try {
      await app.init({
        autoStart: false,
        backgroundAlpha: 0,
        antialias: !options.compact && backend !== "canvas",
        autoDensity: true,
        resolution: options.resolution,
        preference: backend,
      });
      return failed.length
        ? { backend, fallbackFrom: failed, reason: lastReason }
        : { backend };
    } catch (error) {
      failed.push(backend);
      lastError = error;
      lastReason =
        error instanceof Error ? error.message : String(error ?? "init failed");
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(lastReason || "No supported render backend available");
}
