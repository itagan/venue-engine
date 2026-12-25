import { Assets, type Texture } from "pixi.js";

export interface OverlayIconCache {
  /** Return a ready Texture synchronously, or trigger background load and invoke `onLoaded` once ready. */
  get(url: string): Texture | undefined;
  /** Evict a single URL (including failed state) so the next `get()` can retry loading. */
  evict(url: string): void;
  /** Release all cached texture references and clear pending loads. */
  clear(): void;
  readonly size: number;
}

/**
 * Shared cross-backend (WebGL / WebGPU / Canvas2D) icon & avatar texture cache
 * for `SeatOverlay.icon`. Deduplicates concurrent requests by URL.
 */
export function createOverlayIconCache(
  onLoaded: (url: string) => void,
  loader: (url: string) => Promise<Texture | undefined> = (url) =>
    Assets.load<Texture>(url),
): OverlayIconCache {
  const ready = new Map<string, Texture>();
  const pending = new Set<string>();
  const failed = new Set<string>();
  let cleared = false;

  return {
    get size() {
      return ready.size;
    },
    get(url: string): Texture | undefined {
      if (!url || cleared || failed.has(url)) return undefined;
      const hit = ready.get(url);
      if (hit) return hit;
      if (pending.has(url)) return undefined;
      pending.add(url);
      void loader(url)
        .then((texture) => {
          pending.delete(url);
          if (
            cleared ||
            !texture ||
            texture.width <= 0 ||
            texture.height <= 0
          ) {
            if (!cleared) failed.add(url);
            return;
          }
          ready.set(url, texture);
          onLoaded(url);
        })
        .catch(() => {
          pending.delete(url);
          if (!cleared) failed.add(url);
        });
      return undefined;
    },
    evict(url: string) {
      ready.delete(url);
      failed.delete(url);
      pending.delete(url);
    },
    clear() {
      cleared = true;
      ready.clear();
      pending.clear();
      failed.clear();
    },
  };
}
