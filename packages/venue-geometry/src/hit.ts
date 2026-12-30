import type { PointXY } from "./index";
export function createSeatLookup() {
  const cells = new WeakMap<object, Map<string, number[]>>();
  const cell = (value: number) => Math.floor(value / 32);
  return function seatAt<T extends PointXY & { angle?: number }>(
    o: { list: T[] },
    q: PointXY,
    half = 9,
    circle = false,
    preferNearest = false,
  ) {
    if (!Number.isFinite(half) || half <= 0) return;
    const radius = circle ? half : half * Math.SQRT2;
    let best = Infinity,
      bestDistance = Infinity;
    const consider = (n: number) => {
      const s = o.list[n];
      const x = q.x - s.x,
        y = q.y - s.y;
      const distance = x * x + y * y;
      if (
        preferNearest
          ? distance > bestDistance || (distance === bestDistance && n >= best)
          : n >= best
      )
        return;
      if (circle) {
        if (!(distance < half * half)) return;
      } else if (!s.angle) {
        if (!(Math.abs(x) < half && Math.abs(y) < half)) return;
      } else {
        const a = (s.angle * Math.PI) / 180;
        const c = Math.cos(a),
          t = Math.sin(a);
        if (!(Math.abs(x * c + y * t) < half && Math.abs(y * c - x * t) < half))
          return;
      }
      best = n;
      bestDistance = distance;
      // Linear scans visit insertion order. A grid may visit a later seat first.
      return !preferNearest;
    };
    // A large symbol spans too many cells. At extreme coordinates even
    // incrementing a cell index can stop advancing due to number precision.
    if (
      o.list.length < 500 ||
      radius > 256 ||
      Math.max(Math.abs(q.x), Math.abs(q.y)) > Number.MAX_SAFE_INTEGER
    ) {
      for (let i = 0; i < o.list.length; i++) {
        if (consider(i)) break;
      }
      return o.list[best];
    }
    // A projection can replace its immutable seat list without changing owner.
    let index = cells.get(o.list);
    if (!index) {
      index = new Map();
      for (const [i, s] of o.list.entries()) {
        const k = cell(s.x) + ":" + cell(s.y);
        const bucket = index.get(k);
        if (bucket) bucket.push(i);
        else index.set(k, [i]);
      }
      cells.set(o.list, index);
    }
    for (let i = cell(q.x - radius); i <= cell(q.x + radius); i++)
      for (let j = cell(q.y - radius); j <= cell(q.y + radius); j++)
        for (const n of index.get(i + ":" + j) ?? []) consider(n);
    return o.list[best];
  };
}
