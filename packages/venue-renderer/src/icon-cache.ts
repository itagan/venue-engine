import { Assets, type Texture } from "pixi.js";

export interface OverlayIconCache {
  /** Return a ready Texture synchronously, or trigger background load and invoke `onLoaded` once ready. */
  get(url: string): Texture | undefined;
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
      void Assets.load<Texture>(url)
        .then((texture) => {
          pending.delete(url);
          if (cleared || !texture) return;
          ready.set(url, texture);
          onLoaded(url);
        })
        .catch(() => {
          pending.delete(url);
          failed.add(url);
        });
      return undefined;
    },
    clear() {
      cleared = true;
      ready.clear();
      pending.clear();
      failed.clear();
    },
  };
}
