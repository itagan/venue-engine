import { afterEach, expect, it, vi } from "vitest";
import { createPatchableOverview as createOverview } from "../../packages/venue-renderer/src/overview-patch";
import type { DrawShape } from "../../packages/venue-renderer/src/shape";
vi.mock("pixi.js", () => {
  const Texture = {
    EMPTY: {},
    from: () => ({
      destroy: vi.fn(),
      source: { resize: vi.fn(), update: vi.fn() },
      update: vi.fn(),
    }),
  };
  return {
    Texture,
    Sprite: class {
      texture = Texture.EMPTY;
      position = { set: vi.fn() };
      scale = { set: vi.fn() };
    },
  };
});
vi.mock("../../packages/venue-renderer/src/upload", () => ({
  uploadTiles: () => false,
}));
afterEach(() => vi.unstubAllGlobals());
function fixture() {
  let count = 0;
  const ctx = {
    resetTransform() {},
    clearRect() {},
    setTransform() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    rect() {},
    fill: vi.fn(),
    stroke: vi.fn(),
    clip() {},
    beginPath() {},
    fillRect() {
      count++;
    },
  };
  const image = { width: 0, height: 0, getContext: () => ctx };
  vi.stubGlobal("document", { createElement: () => image });
  return { atlas: createOverview(256, true), image, count: () => count };
}
function row(id: string, n: number) {
  return {
    b: { id, kind: "rows", x: 0, y: 0, rotation: 0 },
    w: 100,
    h: 100,
    cy: 0,
    list: Array(n).fill({ x: 0, y: 0 }),
  } as DrawShape;
}
it("distinguishes comma-containing IDs and frees the last excluded texture", () => {
  const { atlas, image, count } = fixture();
  const shapes = [row("a,b", 1), row("a", 2), row("b", 3)];
  atlas.draw(shapes, [], new Set(["a,b"]), "v");
  expect(count()).toBe(5);
  atlas.draw(shapes, [], new Set(["a", "b"]), "v");
  expect(count()).toBe(6);
  atlas.sprite.visible = false;
  atlas.draw(shapes, [], new Set(["b", "a"]), "v");
  expect(atlas.sprite.visible).toBe(true);
  expect(count()).toBe(6);
  const texture = atlas.sprite.texture;
  atlas.draw(shapes, [], new Set(["a,b", "a", "b"]), "v");
  atlas.release();
  expect(texture.destroy).toHaveBeenCalledOnce();
  expect(texture.destroy).toHaveBeenCalledWith(true);
  expect(atlas.pixels).toBe(0);
  expect(image.width).toBe(0);
  expect(atlas.sprite.visible).toBe(false);
});
it.each([65535, 65536])(
  "replays all %i linked seats without overflowing the head index",
  (n) => {
    const { atlas, count } = fixture();
    const data = [row("a", n)];
    atlas.draw(data, [], new Set(), "v");
    expect(atlas.patch([{ x: 0, y: 0 }], data, {} as never, {} as never)).toBe(
      true,
    );
    expect(count()).toBe(2 * n);
    atlas.destroy();
  },
);

it("opts boundaries into the overview with the same stroke and zero fill", () => {
  const { image, atlas } = fixture();
  const shape = row("zone", 0);
  Object.assign(shape.b, { kind: "boundary", w: 40, h: 20, color: "#123456" });
  atlas.draw([shape], [], new Set(), "default");
  const ctx = image.getContext();
  expect(ctx.stroke).not.toHaveBeenCalled();
  atlas.draw([shape], [], new Set(), "configured", {
    boundaryStyle: () => ({ fillAlpha: 0, strokeWidth: 2.6, color: "#ff0000" }),
  });
  expect(ctx.stroke).toHaveBeenCalledOnce();
  expect(ctx).toMatchObject({ strokeStyle: "#ff0000", lineWidth: 2.6 });
  atlas.draw([shape], [], new Set(), "independent", {
    boundaryStyle: () => ({
      color: "#ff0000",
      strokeColor: "#0088ff",
      strokeAlpha: 0.96,
    }),
  });
  expect(ctx).toMatchObject({
    fillStyle: "#ff0000",
    strokeStyle: "#0088ff",
    globalAlpha: 0.96,
  });
  atlas.draw([shape], [], new Set(), "transparent", {
    boundaryStyle: () => ({ strokeAlpha: 0 }),
  });
  expect(ctx).toMatchObject({ globalAlpha: 0 });
  atlas.draw([shape], [], new Set(), "invalid", {
    boundaryStyle: () => ({ strokeAlpha: NaN }),
  });
  expect(ctx).toMatchObject({ globalAlpha: 1 });
  atlas.destroy();
});
