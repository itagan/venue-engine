import type { Point } from "./index";
export function createSeatLookup() {
  const cells = new WeakMap<object, Map<string, number[]>>();
  function seatAt<T extends Point & { angle?: number }>(
    o: { list: T[] },
    q: Point,
    half = 9,
    circle = false,
  ) {
    if (!Number.isFinite(half) || half <= 0) return;
    const radius = circle ? half : half * Math.SQRT2;
    const match = (s: T) => {
      const x = q.x - s.x,
        y = q.y - s.y;
      if (circle) return x * x + y * y < half * half;
      if (!s.angle) return Math.abs(x) < half && Math.abs(y) < half;
      const a = (s.angle * Math.PI) / 180,
        c = Math.cos(a),
        t = Math.sin(a);
      return Math.abs(x * c + y * t) < half && Math.abs(y * c - x * t) < half;
    };
    // Extremely large custom symbols are cheaper to scan than to enumerate cells.
    if (o.list.length < 500 || radius > 256) return o.list.find(match);
    let index = cells.get(o);
    if (!index) {
      index = new Map();
      for (const [i, s] of o.list.entries()) {
        const k = Math.floor(s.x / 32) + ":" + Math.floor(s.y / 32);
        if (!index.has(k)) index.set(k, []);
        index.get(k)!.push(i);
      }
      cells.set(o, index);
    }
    let best = Infinity;
    for (
      let i = Math.floor((q.x - radius) / 32);
      i <= Math.floor((q.x + radius) / 32);
      i++
    )
      for (
        let j = Math.floor((q.y - radius) / 32);
        j <= Math.floor((q.y + radius) / 32);
        j++
      )
        for (const n of index.get(i + ":" + j) ?? [])
          if (n < best && match(o.list[n])) best = n;
    return o.list[best];
  }
  return seatAt;
}
