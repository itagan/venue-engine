/** Interactive generation limit per block. Imported document slot limits are separate. */
export const MAX_PARAMETRIC_SEATS = 15_000;
/** Shared unit-independent row primitives. The caller supplies one consistent length unit. */
export function rowX(
  c: number,
  n: number,
  gaps: readonly number[],
  gap: number,
) {
  return (
    (c - (n - 1) / 2 + gaps.filter((k) => k <= c).length - gaps.length / 2) *
    gap
  );
}
export function rowY(r: number, rows: number, step: number) {
  return (r - (rows - 1) / 2) * step;
}
export function aisleCuts(aisles: string) {
  return [
    ...new Set(
      aisles
        .split(/[,，]/)
        .map(Number)
        .filter((n) => n > 0),
    ),
  ];
}
export function alphabet(mode: string) {
  return mode === "letter-no-io"
    ? "ABCDEFGHJKLMNPQRSTUVWXYZ"
    : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
}
export function rowText(mode: string, n: number) {
  if (mode === "none") return "";
  if (mode === "number") return String(n);
  const letters = alphabet(mode);
  let result = "";
  while (n > 0) {
    result = letters[(n - 1) % letters.length] + result;
    n = Math.floor((n - 1) / letters.length);
  }
  return result;
}
export function seatNumber(
  b: {
    first: number;
    reverse: boolean;
    numbering: string;
    rowOffsets?: number[];
  },
  r: number,
  c: number,
  n: number,
  offset: number,
) {
  const i = b.reverse ? n - 1 - c : c;
  switch (b.numbering) {
    case "odd":
      return b.first + Number(b.first % 2 === 0) + 2 * i;
    case "even":
      return b.first + Number(b.first % 2 !== 0) + 2 * i;
    case "skip":
      return b.first + 2 * i;
    case "serial":
      return b.first + offset + i;
    case "center-parity": {
      const d = i - Math.floor(n / 2);
      return d < 0 ? -2 * d : 2 * d + 1;
    }
    // Keep existing maps and show snapshots on their original sequence.
    case "split-center":
      return b.first + Math.abs(2 * i - n + 1) + (2 * i < n - 1 ? -1 : 0);
    default:
      return b.first + i + (b.rowOffsets?.[r] ?? 0);
  }
}

// Use whole-unit drag increments. An imported extent outside the interactive
// range can move toward that range without jumping or growing further away.
export function resizeExtent(
  start: number,
  delta: number,
  min: number,
  max: number,
) {
  return Math.max(
    Math.min(start, min),
    Math.min(Math.max(start, max), start + Math.round(delta)),
  );
}
