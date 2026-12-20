import type { Renderer, Texture } from "pixi.js";
export type PixelRect = { x: number; y: number; width: number; height: number };

/** Keep a tight dirty rectangle per touched tile, including both sides of seams. */
export function dirtyTiles(image: HTMLCanvasElement, changes: PixelRect[]) {
  const tiles = new Map<number, PixelRect>();
  const size = 128,
    cols = Math.ceil(image.width / size);
  for (const { x, y, width, height } of changes) {
    const right = Math.min(image.width, x + width),
      bottom = Math.min(image.height, y + height);
    for (
      let row = Math.max(0, Math.floor(y / size));
      row * size < bottom;
      row++
    ) {
      for (
        let col = Math.max(0, Math.floor(x / size));
        col * size < right;
        col++
      ) {
        const key = row * cols + col;
        const old = tiles.get(key);
        const left = Math.min(old?.x ?? Infinity, Math.max(x, col * size)),
          top = Math.min(old?.y ?? Infinity, Math.max(y, row * size));
        const r = Math.max(
          old ? old.x + old.width : 0,
          Math.min(right, (col + 1) * size),
        );
        const b = Math.max(
          old ? old.y + old.height : 0,
          Math.min(bottom, (row + 1) * size),
        );
        if (r > left && b > top)
          tiles.set(key, { x: left, y: top, width: r - left, height: b - top });
      }
    }
  }
  return [...tiles.values()];
}

/** Pixi owns the texture and active texture unit. Restore bindings and unpack state before returning. */
export function uploadTiles(
  renderer: Renderer,
  texture: Texture,
  canvas: HTMLCanvasElement,
  changes: PixelRect[],
  compact = false,
) {
  if (
    !("gl" in renderer) ||
    typeof WebGL2RenderingContext === "undefined" ||
    !(renderer.gl instanceof WebGL2RenderingContext)
  )
    return false;
  const gl = renderer.gl;
  const source = texture.source;
  if (
    gl.isContextLost() ||
    source.autoGenerateMipmaps ||
    !["rgba8unorm", "bgra8unorm"].includes(source.format)
  )
    return false;
  const tiles = dirtyTiles(canvas, changes);
  if (
    !tiles.length ||
    tiles.length > 192 ||
    tiles.reduce((n, r) => n + r.width * r.height, 0) >
      (canvas.width * canvas.height) / 2
  )
    return false;
  const gpu = renderer.texture.getGlSource(source);
  if (
    !gpu?.texture ||
    gpu.format !== gl.RGBA ||
    gpu.type !== gl.UNSIGNED_BYTE ||
    gpu.width !== canvas.width ||
    gpu.height !== canvas.height
  )
    return false;
  const previous = gl.getParameter(gl.TEXTURE_BINDING_2D);
  const restore = [
    gl.UNPACK_SKIP_PIXELS,
    gl.UNPACK_SKIP_ROWS,
    gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,
    gl.UNPACK_FLIP_Y_WEBGL,
  ].map((flag) => [flag, Number(gl.getParameter(flag))]);
  try {
    gl.bindTexture(gl.TEXTURE_2D, gpu.texture);
    if (compact) {
      // A canvas sub-upload can copy the entire source per tile on software GL.
      const context = canvas.getContext("2d")!;
      for (const [flag] of restore) gl.pixelStorei(flag, 0);
      for (const { x, y, width, height } of tiles) {
        const { data } = context.getImageData(x, y, width, height);
        if (source.alphaMode === "premultiply-alpha-on-upload") {
          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a === 255) continue;
            for (let j = i; j < i + 3; j++)
              data[j] = Math.round((data[j] * a) / 255);
          }
        }
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          x,
          y,
          width,
          height,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          new Uint8Array(data.buffer),
        );
      }
      return true;
    }
    gl.pixelStorei(
      gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,
      Number(source.alphaMode === "premultiply-alpha-on-upload"),
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    for (const { x, y, width, height } of tiles) {
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        x,
        y,
        width,
        height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        canvas,
      );
    }
    return true;
  } finally {
    for (const [flag, value] of restore) gl.pixelStorei(flag, value);
    gl.bindTexture(gl.TEXTURE_2D, previous);
  }
}
