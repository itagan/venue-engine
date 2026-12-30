import { describe, expect, it } from "vitest";
import { createOverlayIconCache } from "../../packages/venue-renderer/src/icon-cache";

describe("OverlayIconCache", () => {
  it("deduplicates concurrent loads, notifies once, and supports evict/clear", async () => {
    const loaded: string[] = [];
    let calls = 0;
    const cache = createOverlayIconCache(
      (url) => loaded.push(url),
      async (url) => {
        calls++;
        if (url.includes("broken")) throw new Error("404");
        if (url.includes("empty")) return { width: 0, height: 0 } as never;
        return { width: 32, height: 32 } as never;
      },
    );

    expect(cache.get("https://cdn.example.com/a.png")).toBeUndefined();
    expect(cache.get("https://cdn.example.com/a.png")).toBeUndefined();
    expect(calls).toBe(1);

    await Promise.resolve();
    await Promise.resolve();
    expect(loaded).toEqual(["https://cdn.example.com/a.png"]);
    expect(cache.size).toBe(1);
    expect(cache.get("https://cdn.example.com/a.png")?.width).toBe(32);

    // Failed and empty textures are quarantined until evict()
    expect(cache.get("https://cdn.example.com/broken.png")).toBeUndefined();
    expect(cache.get("https://cdn.example.com/empty.png")).toBeUndefined();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(3);

    expect(cache.get("https://cdn.example.com/broken.png")).toBeUndefined();
    expect(calls).toBe(3);

    cache.evict("https://cdn.example.com/broken.png");
    expect(cache.get("https://cdn.example.com/broken.png")).toBeUndefined();
    expect(calls).toBe(4);

    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get("https://cdn.example.com/new.png")).toBeUndefined();
  });
});

it("ignores late results after eviction and bounds ready textures", async () => {
  const loads: Array<(v: never) => void> = [];
  const cache = createOverlayIconCache(
    () => {},
    () => new Promise((resolve) => loads.push(resolve)),
    { maxEntries: 2, maxBytes: 64 },
  );
  cache.get("a");
  cache.evict("a");
  cache.get("a");
  loads[0]({ width: 3, height: 3 } as never);
  await Promise.resolve();
  expect(cache.size).toBe(0);
  loads[1]({ width: 4, height: 4 } as never);
  await Promise.resolve();
  expect(cache.get("a")?.width).toBe(4);
  cache.get("b");
  loads[2]({ width: 2, height: 2 } as never);
  await Promise.resolve();
  expect(cache.size).toBe(1);
  expect(cache.get("a")).toBeUndefined();
  cache.clear();
});

it("drops destroyed assets without reading their dimensions or retaining their bytes", async () => {
  const stale = { width: 4, height: 4, destroyed: false };
  const small = { width: 2, height: 2 };
  let calls = 0;
  const cache = createOverlayIconCache(
    () => {},
    async () => (++calls === 1 ? stale : small) as never,
    { maxBytes: 64 },
  );
  cache.get("a");
  await Promise.resolve();
  stale.destroyed = true;
  Object.defineProperty(stale, "width", {
    get() {
      throw Error("unloaded");
    },
  });
  expect(cache.get("a")).toBeUndefined();
  cache.get("b");
  await Promise.resolve();
  expect(cache.get("a")).toBe(small);
  expect(cache.size).toBe(2);
});

it("releases pending capacity after synchronous failures and ignores loads after clear", async () => {
  const loaded: string[] = [];
  const cache = createOverlayIconCache(
    (url) => loaded.push(url),
    (url) => {
      if (url === "bad") throw Error("bad");
      return Promise.resolve({ width: 1, height: 1 } as never);
    },
    { maxEntries: 1 },
  );
  cache.get("bad");
  cache.get("ok");
  await Promise.resolve();
  expect(loaded).toEqual(["ok"]);
  cache.get("late");
  cache.clear();
  await Promise.resolve();
  expect(loaded).toEqual(["ok"]);
  expect(cache.size).toBe(0);
});
