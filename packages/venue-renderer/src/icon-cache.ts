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
  limits: { maxEntries?: number; maxBytes?: number } = {},
): OverlayIconCache {
  const { maxEntries = 256, maxBytes = 16 * 1024 ** 2 } = limits;
  if (
    !Number.isSafeInteger(maxEntries) ||
    maxEntries < 1 ||
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1
  )
    throw new RangeError("Invalid icon cache budget");
  let bytes = 0;
  const sizeOf = (texture: Texture) => texture.width * texture.height * 4;
  function drop(url: string) {
    const texture = ready.get(url);
    if (texture) bytes -= sizeOf(texture);
    ready.delete(url);
  }
  const ready = new Map<string, Texture>();
  const pending = new Map<string, symbol>();
  const failed = new Set<string>();
  let cleared = false;

  return {
    get size() {
      return ready.size;
    },
    get(url: string): Texture | undefined {
      if (!url || cleared || failed.has(url)) return undefined;
      const hit = ready.get(url);
      if (hit) {
        ready.delete(url);
        ready.set(url, hit);
        return hit;
      }
      if (pending.has(url)) return undefined;
      if (pending.size >= maxEntries) return undefined;
      const generation = Symbol();
      pending.set(url, generation);
      if (failed.size >= maxEntries) failed.delete(failed.keys().next().value!);
      void loader(url)
        .then((texture) => {
          if (pending.get(url) !== generation) return;
          pending.delete(url);
          if (
            cleared ||
            !texture ||
            texture.width <= 0 ||
            texture.height <= 0 ||
            !Number.isFinite(sizeOf(texture)) ||
            sizeOf(texture) > maxBytes
          ) {
            if (!cleared) failed.add(url);
            return;
          }
          while (
            ready.size &&
            (ready.size >= maxEntries || bytes + sizeOf(texture) > maxBytes)
          )
            drop(ready.keys().next().value!);
          bytes += sizeOf(texture);
          ready.set(url, texture);
          onLoaded(url);
        })
        .catch(() => {
          if (pending.get(url) !== generation) return;
          pending.delete(url);
          if (!cleared) failed.add(url);
        });
      return undefined;
    },
    evict(url: string) {
      drop(url);
      failed.delete(url);
      pending.delete(url);
    },
    clear() {
      cleared = true;
      bytes = 0;
      ready.clear();
      pending.clear();
      failed.clear();
    },
  };
}
