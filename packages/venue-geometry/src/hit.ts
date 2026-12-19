import type { Point } from "./index";
export function createSeatLookup() {
  const cells = new WeakMap<object, Map<string, number[]>>();
  function seatAt<T extends Point>(o: { list: T[] }, q: Point) {
    const match = (s: (typeof o.list)[number]) =>
      Math.abs(s.x - q.x) < 9 && Math.abs(s.y - q.y) < 9;
    if (o.list.length < 500) return o.list.find(match);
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
      let i = Math.floor((q.x - 9) / 32);
      i <= Math.floor((q.x + 9) / 32);
      i++
    )
      for (
        let j = Math.floor((q.y - 9) / 32);
        j <= Math.floor((q.y + 9) / 32);
        j++
      )
        for (const n of index.get(i + ":" + j) ?? [])
          if (n < best && match(o.list[n])) best = n;
    return o.list[best];
  }
  return seatAt;
}
