import { VenueError } from "@itagan/venue-model/viewer";
import type { VenueDocument } from "@itagan/venue-model";
import { toSpatialVolumes } from "./assembly";
import { bounds, contains, type Point, type Solid } from "./solid";

export type RouteEndpoint =
  | { floorId: string; x: number; z: number }
  | { seatId: string }
  | { entityId: string };

export interface FloorConnector {
  id: string;
  fromFloorId: string;
  toFloorId: string;
  from: Point;
  to: Point;
  cost: number;
  accessible?: boolean;
  bidirectional?: boolean;
}

export interface RouteOptions {
  /** Navigation grid cell size in meters (default 0.5). */
  cellSize?: number;
  /** Pedestrian clearance radius in meters used to inflate obstacles (default 0.3). */
  agentRadius?: number;
  /** Traversal cost multiplier inside corridor features in (0, 1] (default 0.6). */
  corridorWeight?: number;
  /** Cross-floor connectors (elevators, stairs, ramps). */
  connectors?: readonly FloorConnector[];
  /** When true, only connectors marked `accessible: true` are considered. */
  accessibleOnly?: boolean;
  /** Safety cap on total grid cells per floor (default 40000). */
  maxCells?: number;
  /** Optional stroke color copied onto emitted route segments (matches RouteOverlay). */
  color?: string;
  /**
   * Optional pre-extracted per-floor layouts (see `extractRoutingLayout`), keyed by floor ID.
   * Floors present here skip the entity/feature traversal; other floors are extracted from
   * `doc`. Layouts must come from the same document. The start/goal entities are removed from
   * a cached floor's obstacles automatically, so extract caches with default (no-exclusion)
   * options. Cached `connectors` are ignored; use `options.connectors`.
   */
  layouts?:
    | ReadonlyMap<string, FloorRoutingLayout>
    | Readonly<Record<string, FloorRoutingLayout>>;
}

export interface RouteSegment {
  id: string;
  floorId: string;
  points: { x: number; z: number }[];
  distance: number;
  color?: string;
  startMarker?: boolean;
  endMarker?: boolean;
}

export interface RouteResult {
  distance: number;
  segments: RouteSegment[];
  connectorsUsed: string[];
}

interface ResolvedPoint {
  floorId: string;
  x: number;
  z: number;
  excludeEntityId?: string;
}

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

function resolveEndpoint(
  doc: VenueDocument,
  endpoint: RouteEndpoint,
  floorIds: Set<string>,
): ResolvedPoint {
  if ("seatId" in endpoint) {
    const seat = doc.seats.find((s) => s.id === endpoint.seatId);
    if (!seat)
      throw new VenueError("UNKNOWN_SEAT", "座位不存在", {
        seatId: endpoint.seatId,
      });
    return {
      floorId: seat.floorId,
      x: seat.position.x,
      z: seat.position.z,
      excludeEntityId: seat.entityId,
    };
  }
  if ("entityId" in endpoint) {
    const entity = doc.entities.find((e) => e.id === endpoint.entityId);
    if (!entity)
      throw new VenueError("UNKNOWN_ENTITY", "空间对象不存在", {
        entityId: endpoint.entityId,
      });
    return {
      floorId: entity.floorId,
      x: entity.position.x,
      z: entity.position.z,
      excludeEntityId: entity.id,
    };
  }
  if (!floorIds.has(endpoint.floorId))
    throw new VenueError("UNKNOWN_FLOOR", "楼层不存在", {
      floorId: endpoint.floorId,
    });
  if (!Number.isFinite(endpoint.x) || !Number.isFinite(endpoint.z))
    throw new VenueError("INVALID_ARGUMENT", "路径端点坐标无效");
  return { floorId: endpoint.floorId, x: endpoint.x, z: endpoint.z };
}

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

interface FloorGrid {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  step: number;
  minWeight: number;
  blocked: Uint8Array;
  weight: Float32Array;
}

function buildFloorGrid(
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

  let actualStep = step;
  let cols = Math.max(1, Math.ceil((maxX - minX) / actualStep));
  let rows = Math.max(1, Math.ceil((maxZ - minZ) / actualStep));
  if (cols * rows > maxCells) {
    const factor = Math.sqrt((cols * rows) / maxCells);
    actualStep = step * factor;
    cols = Math.max(1, Math.ceil((maxX - minX) / actualStep));
    rows = Math.max(1, Math.ceil((maxZ - minZ) / actualStep));
  }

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

function runAStar(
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

/**
 * Compute an obstacle-avoiding 2D or multi-floor route over a `VenueDocument`.
 * Returns `undefined` when no navigable path exists.
 */
export interface RoutingLayoutOptions {
  /** Entity IDs to exclude from obstacle extraction. */
  excludeEntityIds?: ReadonlySet<string>;
  /** When true, entities with `spatial.pickable === false` are excluded from obstacles. */
  excludeNonPickable?: boolean;
  /** Optional cross-floor connectors to filter for the requested floor. */
  connectors?: readonly FloorConnector[];
  /** When true, only connectors marked `accessible: true` are returned. */
  accessibleOnly?: boolean;
}

export interface FloorRoutingLayout {
  obstacles: Solid[];
  corridors: Solid[];
  connectors: FloorConnector[];
}

/**
 * Extract obstacles, corridors, and eligible connectors attached to a floor
 * from a `VenueDocument`. Useful for caching or custom pathfinding pipelines.
 */
export function extractRoutingLayout(
  doc: VenueDocument,
  floorId: string,
  options: RoutingLayoutOptions = {},
): FloorRoutingLayout {
  const floorIds = new Set(doc.floors.map((f) => f.id));
  if (!floorIds.has(floorId)) {
    throw new VenueError("UNKNOWN_FLOOR", "未知楼层");
  }
  const obstacles: Solid[] = [];
  const corridors: Solid[] = [];
  const exclude = options.excludeEntityIds;
  const entities = options.excludeNonPickable
    ? doc.entities.filter((e) => e.spatial?.pickable !== false)
    : doc.entities;
  for (const v of toSpatialVolumes(entities, { floorId })) {
    if (exclude?.has(v.id)) continue;
    if (!v.policy?.occupiesSpace) continue;
    obstacles.push(v.shape);
  }
  for (const f of doc.features ?? []) {
    if (f.floorId !== floorId) continue;
    if (f.role !== "obstacle" && f.role !== "corridor") continue;
    const v = toSpatialVolumes([
      { ...f, kind: "object", height: f.height ?? 1 },
    ])[0];
    if (!v) continue;
    if (f.role === "obstacle") obstacles.push(v.shape);
    else corridors.push(v.shape);
  }
  const connectors = (options.connectors ?? []).filter((c) => {
    if (options.accessibleOnly && !c.accessible) return false;
    if (!Number.isFinite(c.cost) || c.cost < 0) return false;
    if (!floorIds.has(c.fromFloorId) || !floorIds.has(c.toFloorId))
      return false;
    return (
      c.fromFloorId === floorId ||
      (c.bidirectional !== false && c.toFloorId === floorId)
    );
  });
  return { obstacles, corridors, connectors };
}

function cachedLayout(
  layouts: RouteOptions["layouts"],
  floorId: string,
): FloorRoutingLayout | undefined {
  if (!layouts) return undefined;
  const layout =
    layouts instanceof Map
      ? layouts.get(floorId)
      : Object.prototype.hasOwnProperty.call(layouts, floorId)
        ? (layouts as Readonly<Record<string, FloorRoutingLayout>>)[floorId]
        : undefined;
  if (layout === undefined) return undefined;
  if (!Array.isArray(layout?.obstacles) || !Array.isArray(layout.corridors))
    throw new VenueError("INVALID_ARGUMENT", "路径布局缓存无效");
  return layout;
}

const samePoints = (a: readonly Point[], b: readonly Point[]) =>
  a.length === b.length && a.every((p, i) => p.x === b[i].x && p.z === b[i].z);

function sameSolid(a: Solid, b: Solid) {
  return (
    a.radius === b.radius &&
    a.center.x === b.center.x &&
    a.center.z === b.center.z &&
    samePoints(a.polygon, b.polygon) &&
    (a.holes?.length ?? 0) === (b.holes?.length ?? 0) &&
    (a.holes ?? []).every((h, i) => samePoints(h, b.holes![i]))
  );
}

/**
 * A cached layout is extracted without knowing the route's endpoints. Remove the
 * start/goal entities' own solids so the endpoints are never boxed in by themselves.
 */
function withoutEntities(
  doc: VenueDocument,
  layout: FloorRoutingLayout,
  floorId: string,
  ids: ReadonlySet<string>,
): FloorRoutingLayout {
  if (!ids.size) return layout;
  const owned = doc.entities.filter(
    (e) => e.floorId === floorId && ids.has(e.id),
  );
  let obstacles = layout.obstacles;
  for (const v of toSpatialVolumes(owned)) {
    if (!v.policy?.occupiesSpace) continue;
    const i = obstacles.findIndex((s) => sameSolid(s, v.shape));
    if (i < 0) continue;
    if (obstacles === layout.obstacles) obstacles = [...obstacles];
    obstacles.splice(i, 1);
  }
  return obstacles === layout.obstacles ? layout : { ...layout, obstacles };
}

export function findRoute(
  doc: VenueDocument,
  from: RouteEndpoint,
  to: RouteEndpoint,
  options: RouteOptions = {},
): RouteResult | undefined {
  const cellSize = options.cellSize ?? 0.5;
  const agentRadius = options.agentRadius ?? 0.3;
  const corridorWeight = options.corridorWeight ?? 0.6;
  const maxCells = options.maxCells ?? 40000;
  if (!Number.isFinite(cellSize) || cellSize <= 0)
    throw new VenueError("INVALID_ARGUMENT", "寻路网格尺寸无效");
  if (!Number.isFinite(agentRadius) || agentRadius < 0)
    throw new VenueError("INVALID_ARGUMENT", "行人半径无效");
  if (
    !Number.isFinite(corridorWeight) ||
    corridorWeight <= 0 ||
    corridorWeight > 1
  )
    throw new VenueError("INVALID_ARGUMENT", "走廊权重无效");
  if (!Number.isSafeInteger(maxCells) || maxCells < 16)
    throw new VenueError("INVALID_ARGUMENT", "最大网格数无效");

  const floorIds = new Set(doc.floors.map((f) => f.id));
  const start = resolveEndpoint(doc, from, floorIds);
  const goal = resolveEndpoint(doc, to, floorIds);

  const exclude = new Set<string>();
  if (start.excludeEntityId) exclude.add(start.excludeEntityId);
  if (goal.excludeEntityId) exclude.add(goal.excludeEntityId);

  // Per-floor layouts are extracted lazily so unrelated floors cost nothing.
  const layouts = new Map<string, FloorRoutingLayout>();
  const layoutOf = (floorId: string): FloorRoutingLayout => {
    let layout = layouts.get(floorId);
    if (layout) return layout;
    const cached = cachedLayout(options.layouts, floorId);
    if (cached) layout = withoutEntities(doc, cached, floorId, exclude);
    else if (floorIds.has(floorId))
      layout = extractRoutingLayout(doc, floorId, {
        excludeEntityIds: exclude,
      });
    else layout = { obstacles: [], corridors: [], connectors: [] };
    layouts.set(floorId, layout);
    return layout;
  };

  // Same floor fast path
  if (start.floorId === goal.floorId) {
    const grid = buildFloorGrid(
      layoutOf(start.floorId).obstacles,
      layoutOf(start.floorId).corridors,
      [start, goal],
      cellSize,
      agentRadius,
      corridorWeight,
      maxCells,
    );
    const res = runAStar(grid, start, goal);
    if (!res) return undefined;
    return {
      distance: res.distance,
      connectorsUsed: [],
      segments: [
        {
          id: `route:${start.floorId}:0`,
          floorId: start.floorId,
          points: res.points,
          distance: res.distance,
          ...(options.color ? { color: options.color } : {}),
          startMarker: true,
          endMarker: true,
        },
      ],
    };
  }

  // Multi-floor graph Dijkstra over start, goal, and eligible connectors
  const connectors = (options.connectors ?? []).filter(
    (c) =>
      (!options.accessibleOnly || c.accessible) &&
      Number.isFinite(c.cost) &&
      c.cost >= 0 &&
      floorIds.has(c.fromFloorId) &&
      floorIds.has(c.toFloorId),
  );
  if (!connectors.length) return undefined;

  interface Port {
    id: number;
    floorId: string;
    x: number;
    z: number;
  }
  const ports: Port[] = [
    { id: 0, floorId: start.floorId, x: start.x, z: start.z },
    { id: 1, floorId: goal.floorId, x: goal.x, z: goal.z },
  ];
  interface Edge {
    to: number;
    cost: number;
    connectorId?: string;
    path?: { points: Point[]; distance: number };
  }
  const adj: Edge[][] = [[], []];
  const portsByFloor = new Map<string, Port[]>([
    [start.floorId, [ports[0]]],
    [goal.floorId, [ports[1]]],
  ]);
  const addPort = (floorId: string, p: Point): Port => {
    const port: Port = { id: ports.length, floorId, x: p.x, z: p.z };
    ports.push(port);
    adj.push([]);
    let list = portsByFloor.get(floorId);
    if (!list) {
      list = [];
      portsByFloor.set(floorId, list);
    }
    list.push(port);
    return port;
  };
  for (const c of connectors) {
    const pFrom = addPort(c.fromFloorId, c.from);
    const pTo = addPort(c.toFloorId, c.to);
    adj[pFrom.id].push({ to: pTo.id, cost: c.cost, connectorId: c.id });
    if (c.bidirectional !== false) {
      adj[pTo.id].push({ to: pFrom.id, cost: c.cost, connectorId: c.id });
    }
  }

  // Lazy intra-floor grid cache + memoized A* edges expanded on demand by Dijkstra
  const gridsByFloor = new Map<string, FloorGrid>();
  const pathCache = new Map<
    string,
    { points: Point[]; distance: number } | undefined
  >();
  const getIntraFloorEdges = (u: Port): Edge[] => {
    const floorPorts = portsByFloor.get(u.floorId);
    if (!floorPorts || floorPorts.length < 2) return [];
    let grid = gridsByFloor.get(u.floorId);
    if (!grid) {
      grid = buildFloorGrid(
        layoutOf(u.floorId).obstacles,
        layoutOf(u.floorId).corridors,
        floorPorts,
        cellSize,
        agentRadius,
        corridorWeight,
        maxCells,
      );
      gridsByFloor.set(u.floorId, grid);
    }
    const edges: Edge[] = [];
    for (const v of floorPorts) {
      if (v.id === u.id) continue;
      const a = u.id < v.id ? u : v;
      const b = u.id < v.id ? v : u;
      const key = `${a.id}:${b.id}`;
      let res: { points: Point[]; distance: number } | undefined;
      if (pathCache.has(key)) {
        res = pathCache.get(key);
      } else {
        res = runAStar(grid, a, b);
        pathCache.set(key, res);
      }
      if (!res) continue;
      edges.push({
        to: v.id,
        cost: res.distance,
        path:
          u.id === a.id
            ? res
            : { points: [...res.points].reverse(), distance: res.distance },
      });
    }
    return edges;
  };

  // Dijkstra from node 0 to node 1
  const n = ports.length;
  const dist = new Float64Array(n);
  dist.fill(Infinity);
  const prevNode = new Int32Array(n);
  prevNode.fill(-1);
  const prevEdge: (Edge | undefined)[] = new Array(n);
  const visited = new Uint8Array(n);
  dist[0] = 0;

  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u === -1 || u === 1) break;
    visited[u] = 1;
    const expand = [...adj[u], ...getIntraFloorEdges(ports[u])];
    for (const edge of expand) {
      const nd = best + edge.cost;
      if (nd < dist[edge.to]) {
        dist[edge.to] = nd;
        prevNode[edge.to] = u;
        prevEdge[edge.to] = edge;
      }
    }
  }

  if (!Number.isFinite(dist[1])) return undefined;

  const segments: RouteSegment[] = [];
  const connectorsUsed: string[] = [];
  const chain: { from: Port; to: Port; edge: Edge }[] = [];
  let cur = 1;
  while (cur !== 0 && prevNode[cur] !== -1) {
    chain.push({
      from: ports[prevNode[cur]],
      to: ports[cur],
      edge: prevEdge[cur]!,
    });
    cur = prevNode[cur];
  }
  chain.reverse();

  let segIdx = 0;
  for (const step of chain) {
    if (step.edge.connectorId) {
      connectorsUsed.push(step.edge.connectorId);
      continue;
    }
    if (step.edge.path) {
      segments.push({
        id: `route:${step.from.floorId}:${segIdx++}`,
        floorId: step.from.floorId,
        points: step.edge.path.points,
        distance: step.edge.path.distance,
        ...(options.color ? { color: options.color } : {}),
      });
    }
  }
  if (segments.length) {
    segments[0].startMarker = true;
    segments[segments.length - 1].endMarker = true;
  }

  return { distance: dist[1], segments, connectorsUsed };
}
