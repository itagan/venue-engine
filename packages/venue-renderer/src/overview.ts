import { Sprite, Texture } from "pixi.js";
import type { DrawShape, Palette } from "./shape";

/** One bounded texture for stationary shapes at overview scale. Selected objects
 * stay in the normal vector layer during movement. Picking always uses geometry. */
export function createOverview() {
  const image = document.createElement("canvas");
  const sprite = new Sprite();
  sprite.visible = false;
  let key: string | undefined;
  function invalidate() {
    key = undefined;
  }
  function draw(
    shapes: DrawShape[],
    palette: Palette,
    exclude: Set<string>,
    versionKey?: string,
  ) {
    const id =
      versionKey !== undefined
        ? `${versionKey}|${exclude.size ? [...exclude].sort().join(",") : ""}`
        : [...exclude].sort().join(",");
    if (id === key) return;
    const entries = shapes.filter((s) => !exclude.has(s.b.id));
    if (!entries.length) {
      sprite.visible = false;
      invalidate();
      return;
    }
    let x = Infinity,
      y = Infinity,
      r = -Infinity,
      bottom = -Infinity;
    for (const { b, w, h, cy } of entries) {
      const radius = Math.hypot(w, h) / 2 + Math.abs(cy) + 12;
      x = Math.min(x, b.x - radius);
      y = Math.min(y, b.y - radius);
      r = Math.max(r, b.x + radius);
      bottom = Math.max(bottom, b.y + radius);
    }
    const span = Math.max(r - x, bottom - y, 1);
    const k = Math.min(0.65, 3072 / span);
    image.width = Math.max(1, Math.ceil((r - x) * k));
    image.height = Math.max(1, Math.ceil((bottom - y) * k));
    const ctx = image.getContext("2d")!;
    ctx.clearRect(0, 0, image.width, image.height);
    ctx.setTransform(k, 0, 0, k, -x * k, -y * k);
    const colors = new Map(palette.map((p) => [p.id, p.color]));
    for (const { b, list } of entries) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate((b.rotation * Math.PI) / 180);
      if (b.kind === "stage") {
        ctx.fillStyle = b.color || "#1f2937";
        ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      } else if (b.kind === "standing") {
        ctx.fillStyle = colors.get(b.band) ?? b.color ?? "#f59e0b";
        ctx.globalAlpha = 0.35;
        ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colors.get(b.band) ?? b.color ?? "#f59e0b";
        ctx.lineWidth = Math.max(2, 1.5 / k);
        ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
      } else if (b.kind === "table") {
        ctx.fillStyle = "#c7d9de";
        if (b.parts?.length)
          for (const p of b.parts)
            ctx.fillRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
        else if (b.tableShape === "矩形")
          ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        else {
          ctx.beginPath();
          ctx.arc(0, 0, b.w / 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      for (const seat of list) {
        ctx.fillStyle = colors.get(seat.band) ?? "#138576";
        ctx.fillRect(seat.x - 7, seat.y - 7, 14, 14);
      }
      ctx.restore();
    }
    if (sprite.texture === Texture.EMPTY)
      sprite.texture = Texture.from(image, true);
    else {
      sprite.texture.source.resize(image.width, image.height);
      sprite.texture.source.update();
      sprite.texture.update();
    }
    sprite.position.set(x, y);
    sprite.scale.set(1 / k);
    sprite.visible = true;
    key = id;
  }
  return {
    sprite,
    draw,
    invalidate,
    destroy() {
      if (!sprite.destroyed && sprite.texture !== Texture.EMPTY) {
        sprite.texture.destroy(true);
      }
    },
  };
}
