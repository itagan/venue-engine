import { VenueError } from "@itagan/venue-model/viewer";
import { bounds, contains, type Point, type Solid } from "./solid";

const SQRT2 = Math.SQRT2;
const DIRS: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

function polylineLength(pts: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  return total;
}

function solidBounds(s: Solid) {
  if (s.radius !== undefined) {
    const r = s.radius;
    return {
      minX: s.center.x - r,
      maxX: s.center.x + r,
      minY: s.center.z - r,
      maxY: s.center.z + r,
    };
  }
  return bounds(s.polygon);
}

function shapeContains(s: Solid, p: Point): boolean {
  if (s.radius !== undefined) {
    return Math.hypot(p.x - s.center.x, p.z - s.center.z) <= s.radius + 1e-9;
  }
  return contains(s.polygon, p, s.holes);
}

export interface FloorGrid {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  step: number;
  minWeight: number;
  blocked: Uint8Array;
  weight: Float32Array;
}

export function buildFloorGrid(
  obstacles: readonly Solid[],
  corridors: readonly Solid[],
  points: readonly Point[],
  step: number,
  radius: number,
  corridorWeight: number,
  maxCells: number,
): FloorGrid {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  const expand = (x: number, z: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  for (const p of points) expand(p.x, p.z);
  for (const s of obstacles) {
    const b = solidBounds(s);
    expand(b.minX - radius, b.minY - radius);
    expand(b.maxX + radius, b.maxY + radius);
  }
  for (const s of corridors) {
    const b = solidBounds(s);
    expand(b.minX, b.minY);
    expand(b.maxX, b.maxY);
  }
  const pad = Math.max(step * 4, radius * 2 + step * 2);
  minX -= pad;
  minZ -= pad;
  maxX += pad;
  maxZ += pad;

  const width = maxX - minX,
    depth = maxZ - minZ;
  if (!Number.isFinite(width) || !Number.isFinite(depth))
    throw new VenueError("INVALID_ARGUMENT", "寻路网格范围无效");
  const count = (span: number, spacing: number) =>
    Math.max(1, Math.ceil(span / spacing));
  const fits = (spacing: number) =>
    count(width, spacing) * count(depth, spacing) <= maxCells;
  let actualStep = step;
  if (!fits(step)) {
    // Rounding rows and columns independently can exceed an area estimate,
    // particularly for long corridors. Keep a feasible upper bound throughout.
    let low = step,
      high = Math.max(width, depth);
    for (let i = 0; i < 52; i++) {
      const mid = low + (high - low) / 2;
      if (mid === low || mid === high) break;
      if (fits(mid)) high = mid;
      else low = mid;
    }
    actualStep = high;
  }
  const cols = count(width, actualStep),
    rows = count(depth, actualStep);
  const blocked = new Uint8Array(cols * rows);
  const weight = new Float32Array(cols * rows);
  weight.fill(1);

  const cellBounds = (s: Solid, inflate: number) => {
    const b = solidBounds(s);
    const c0 = Math.max(0, Math.floor((b.minX - inflate - minX) / actualStep));
    const c1 = Math.min(
      cols - 1,
      Math.floor((b.maxX + inflate - minX) / actualStep),
    );
    const r0 = Math.max(0, Math.floor((b.minY - inflate - minZ) / actualStep));
    const r1 = Math.min(
      rows - 1,
      Math.floor((b.maxY + inflate - minZ) / actualStep),
    );
    return { c0, c1, r0, r1 };
  };

  for (const s of corridors) {
    const { c0, c1, r0, r1 } = cellBounds(s, 0);
    for (let r = r0; r <= r1; r++) {
      const z = minZ + (r + 0.5) * actualStep;
      for (let c = c0; c <= c1; c++) {
        const x = minX + (c + 0.5) * actualStep;
        if (shapeContains(s, { x, z })) {
          const idx = r * cols + c;
          if (corridorWeight < weight[idx]) weight[idx] = corridorWeight;
        }
      }
    }
  }

  for (const s of obstacles) {
    const { c0, c1, r0, r1 } = cellBounds(s, radius);
    for (let r = r0; r <= r1; r++) {
      const z = minZ + (r + 0.5) * actualStep;
      for (let c = c0; c <= c1; c++) {
        const x = minX + (c + 0.5) * actualStep;
        if (radius === 0) {
          if (shapeContains(s, { x, z })) blocked[r * cols + c] = 1;
        } else {
          // Sample cell center and 4 offsets within agent radius for conservative inflation
          if (
            shapeContains(s, { x, z }) ||
            shapeContains(s, { x: x - radius, z }) ||
            shapeContains(s, { x: x + radius, z }) ||
            shapeContains(s, { x, z: z - radius }) ||
            shapeContains(s, { x, z: z + radius })
          ) {
            blocked[r * cols + c] = 1;
          }
        }
      }
    }
  }

  return {
    minX,
    minZ,
    cols,
    rows,
    step: actualStep,
    minWeight: corridors.length ? Math.min(1, corridorWeight) : 1,
    blocked,
    weight,
  };
}

export function runAStar(
  grid: FloorGrid,
  from: Point,
  to: Point,
): { points: Point[]; distance: number } | undefined {
  const { cols, rows, minX, minZ, step, blocked, weight } = grid;
  const toCol = (x: number) =>
    Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / step)));
  const toRow = (z: number) =>
    Math.min(rows - 1, Math.max(0, Math.floor((z - minZ) / step)));
  const sc = toCol(from.x);
  const sr = toRow(from.z);
  const gc = toCol(to.x);
  const gr = toRow(to.z);
  const start = sr * cols + sc;
  const goal = gr * cols + gc;

  if (start === goal) {
    const pts = [
      { x: from.x, z: from.z },
      { x: to.x, z: to.z },
    ];
    return { points: pts, distance: polylineLength(pts) };
  }

  const total = cols * rows;
  const gScore = new Float64Array(total);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);
  gScore[start] = 0;

  const hScale = Math.min(1, grid.minWeight);
  // Binary min-heap of [fScore, nodeIdx]
  const heapIdx: number[] = [start];
  const heapF: number[] = [Math.hypot(gc - sc, gr - sr) * hScale];
  const swap = (i: number, j: number) => {
    const ti = heapIdx[i];
    heapIdx[i] = heapIdx[j];
    heapIdx[j] = ti;
    const tf = heapF[i];
    heapF[i] = heapF[j];
    heapF[j] = tf;
  };
  const push = (idx: number, f: number) => {
    let i = heapIdx.length;
    heapIdx.push(idx);
    heapF.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= heapF[i]) break;
      swap(i, p);
      i = p;
    }
  };
  const pop = (): number => {
    const top = heapIdx[0];
    const lastIdx = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    if (heapIdx.length) {
      heapIdx[0] = lastIdx;
      heapF[0] = lastF;
      let i = 0;
      const n = heapIdx.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && heapF[l] < heapF[best]) best = l;
        if (r < n && heapF[r] < heapF[best]) best = r;
        if (best === i) break;
        swap(i, best);
        i = best;
      }
    }
    return top;
  };

  let found = false;
  while (heapIdx.length) {
    const curr = pop();
    if (closed[curr]) continue;
    if (curr === goal) {
      found = true;
      break;
    }
    closed[curr] = 1;
    const cr = Math.floor(curr / cols);
    const cc = curr - cr * cols;
    const cg = gScore[curr];
    for (const [dc, dr, moveCost] of DIRS) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const next = nr * cols + nc;
      if (closed[next]) continue;
      if (next !== goal && blocked[next]) continue;
      // Avoid cutting diagonally through blocked orthogonal corners
      if (dc !== 0 && dr !== 0) {
        if (blocked[cr * cols + nc] || blocked[nr * cols + cc]) continue;
      }
      const w = (weight[curr] + weight[next]) * 0.5;
      const tentative = cg + moveCost * w;
      if (tentative < gScore[next]) {
        gScore[next] = tentative;
        cameFrom[next] = curr;
        const h = Math.hypot(gc - nc, gr - nr) * hScale;
        push(next, tentative + h);
      }
    }
  }

  if (!found) return undefined;

  // Reconstruct cell centers and strip collinear waypoints
  const raw: { c: number; r: number }[] = [];
  let node = goal;
  while (node !== -1) {
    const r = Math.floor(node / cols);
    const c = node - r * cols;
    raw.push({ c, r });
    if (node === start) break;
    node = cameFrom[node];
  }
  raw.reverse();

  const simplified: Point[] = [{ x: from.x, z: from.z }];
  for (let i = 1; i < raw.length - 1; i++) {
    const prev = raw[i - 1];
    const curr = raw[i];
    const next = raw[i + 1];
    if (
      curr.c - prev.c !== next.c - curr.c ||
      curr.r - prev.r !== next.r - curr.r
    ) {
      simplified.push({
        x: minX + (curr.c + 0.5) * step,
        z: minZ + (curr.r + 0.5) * step,
      });
    }
  }
  simplified.push({ x: to.x, z: to.z });
  return { points: simplified, distance: polylineLength(simplified) };
}
