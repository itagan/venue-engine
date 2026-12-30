/**
 * 自适应网格步进（1-2-5-10 序列），根据当前每像素世界长度返回易读间距。
 */
export function gridStep(worldPerPixel: number, minPixels = 24): number {
  if (!Number.isFinite(worldPerPixel) || worldPerPixel <= 0) return 1;
  const value = worldPerPixel * Math.max(1, minPixels);
  const power = 10 ** Math.floor(Math.log10(Math.max(0.001, value)));
  return ([1, 2, 5, 10].find((n) => n * power >= value) ?? 10) * power;
}
