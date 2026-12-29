/** Local diagonal endpoints, rotated with the seat. */
export function seatStrike(
  x: number,
  y: number,
  degrees: number,
  size: number,
) {
  const angle = (degrees * Math.PI) / 180;
  const span = size * 0.27;
  const dx = span * (Math.cos(angle) + Math.sin(angle));
  const dy = span * (Math.sin(angle) - Math.cos(angle));
  return [x - dx, y - dy, x + dx, y + dy] as const;
}
