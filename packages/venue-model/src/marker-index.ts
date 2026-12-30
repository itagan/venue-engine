import type { MarkerViewport, VenueMarker } from "./markers";

export type RecordAtPoint = VenueMarker & {
  floorId: string;
  x: number;
  y: number;
  z: number;
  sequence: number;
  slot: number;
};

export type MarkerCellTest = (
  x: number,
  z: number,
  size: number,
  minY: number,
  maxY: number,
) => boolean;
type Cell = {
  x: number;
  z: number;
  minY: number;
  maxY: number;
  items: Map<string, RecordAtPoint>;
  sorted?: RecordAtPoint[];
};
type Cursor = { list: RecordAtPoint[]; i: number };
const size = 8;
const key = (x: number, z: number) => x + "," + z;
const compare = (a: RecordAtPoint, b: RecordAtPoint) =>
  (b.priority ?? 0) - (a.priority ?? 0) || a.sequence - b.sequence;

/** Merge only the prefixes needed to fill the screen. Equal priorities retain insertion order across cells. */
function* merge(heap: Cursor[]) {
  function down(i: number) {
    const cursor = heap[i];
    while (2 * i + 1 < heap.length) {
      let child = 2 * i + 1;
      const a = heap[child],
        b = heap[child + 1];
      if (b && compare(a.list[a.i], b.list[b.i]) > 0) child++;
      const next = heap[child];
      if (compare(cursor.list[cursor.i], next.list[next.i]) <= 0) break;
      heap[i] = next;
      i = child;
    }
    heap[i] = cursor;
  }
  for (let i = Math.floor(heap.length / 2) - 1; i >= 0; i--) down(i);
  while (heap.length) {
    const first = heap[0];
    yield first.list[first.i];
    if (++first.i === first.list.length) {
      const end = heap.pop()!;
      if (!heap.length) break;
      heap[0] = end;
    }
    down(0);
  }
}

export function createMarkerIndex() {
  const floors = new Map<string, Map<string, Cell>>();
  const records = new Map<string, RecordAtPoint>();
  let sequence = 0;
  function put(id: string, item?: RecordAtPoint) {
    const old = records.get(id);
    if (old) {
      const cells = floors.get(old.floorId)!;
      const k = key(Math.floor(old.x / size), Math.floor(old.z / size));
      const cell = cells.get(k)!;
      if (
        item &&
        item.floorId === old.floorId &&
        item.x === old.x &&
        item.y === old.y &&
        item.z === old.z &&
        item.priority === old.priority
      ) {
        // Label, style and interaction changes leave both spatial and priority order intact.
        item.sequence = old.sequence;
        item.slot = old.slot;
        records.set(id, item);
        cell.items.set(id, item);
        if (cell.sorted) cell.sorted[item.slot] = item;
        return;
      }
      cell.items.delete(id);
      cell.sorted = undefined;
      if (!cell.items.size) {
        cells.delete(k);
        if (!cells.size && item?.floorId !== old.floorId)
          floors.delete(old.floorId);
      }
      records.delete(id);
    }
    if (!item) return;
    item.sequence = old?.sequence ?? sequence++;
    records.set(id, item);
    let cells = floors.get(item.floorId);
    if (!cells) floors.set(item.floorId, (cells = new Map()));
    const x = Math.floor(item.x / size),
      z = Math.floor(item.z / size),
      k = key(x, z);
    let cell = cells.get(k);
    if (!cell)
      cells.set(
        k,
        (cell = { x, z, minY: item.y, maxY: item.y, items: new Map() }),
      );
    cell.minY = Math.min(cell.minY, item.y);
    cell.maxY = Math.max(cell.maxY, item.y);
    cell.items.set(id, item);
    cell.sorted = undefined;
  }
  function query(
    v: Omit<MarkerViewport, "floorId"> & { floorId?: string },
    unit: number,
    test?: MarkerCellTest,
  ) {
    const heap: Cursor[] = [];
    function visit(cell?: Cell) {
      if (
        !cell ||
        (test &&
          !test(cell.x * size, cell.z * size, size, cell.minY, cell.maxY))
      )
        return;
      if (!cell.sorted) {
        cell.sorted = [...cell.items.values()].sort(compare);
        cell.minY = Infinity;
        cell.maxY = -Infinity;
        cell.sorted.forEach((m, i) => {
          m.slot = i;
          cell.minY = Math.min(cell.minY, m.y);
          cell.maxY = Math.max(cell.maxY, m.y);
        });
      }
      heap.push({ list: cell.sorted, i: 0 });
    }
    function collect(cells?: Map<string, Cell>) {
      if (!cells?.size) return;
      if (test) {
        cells.forEach(visit);
        return;
      }
      const factor = unit / v.scale / size;
      const left = Math.floor((-v.originX - 1e-6) * factor),
        right = Math.floor((v.width - v.originX + 1e-6) * factor);
      const top = Math.floor((-v.originY - 1e-6) * factor),
        bottom = Math.floor((v.height - v.originY + 1e-6) * factor);
      // Avoid unbounded grid walks at extreme zoom or with sparse world coordinates.
      if (
        (right - left + 1) * (bottom - top + 1) < cells.size &&
        [left, right, top, bottom].every(Number.isSafeInteger)
      ) {
        for (let x = left; x <= right; x++)
          for (let z = top; z <= bottom; z++) visit(cells.get(key(x, z)));
      } else
        for (const cell of cells.values()) {
          if (
            cell.x >= left &&
            cell.x <= right &&
            cell.z >= top &&
            cell.z <= bottom
          )
            visit(cell);
        }
    }
    if (v.floorId === undefined) floors.forEach(collect);
    else collect(floors.get(v.floorId));
    return merge(heap);
  }
  return {
    put,
    query,
    get: (id: string) => records.get(id),
    clear() {
      floors.clear();
      records.clear();
      sequence = 0;
    },
  };
}
