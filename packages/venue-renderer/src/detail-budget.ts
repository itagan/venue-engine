// Start-to-start timing includes uploads and rendering outside the layer's CPU budget.
// Only consecutive passes of the same restoration influence each other.
export function createDetailBudget() {
  let previous: number | undefined;
  let numbered = false;
  let limit = 0;
  function reset() {
    previous = undefined;
  }
  function begin(now: number, detail: boolean) {
    const elapsed = previous === undefined ? Infinity : now - previous;
    if (elapsed > 100 || numbered !== detail) limit = detail ? 3 : 8;
    else if (elapsed > 22) limit = Math.max(1, Math.floor(limit / 2));
    else if (elapsed <= 18)
      limit = Math.min(detail ? 5 : 14, limit + (detail ? 1 : 2));
    previous = now;
    numbered = detail;
    return limit;
  }
  return { begin, reset };
}
