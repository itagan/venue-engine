export const hexColor = /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i;

// Bounded across palettes, including hosts that stream per-seat colours.
const inks = new Map<string, string>();
export function seatInk(fill: string, override?: string) {
  if (override) return override;
  const hit = inks.get(fill);
  if (hit) return hit;
  if (!hexColor.test(fill)) return "white";
  const hex =
    fill.length === 4 ? fill.slice(1).replace(/./g, "$&$&") : fill.slice(1);
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  const ink = luminance > 0.2 ? "#0f172a" : "white";
  if (inks.size >= 512) inks.clear();
  inks.set(fill, ink);
  return ink;
}
