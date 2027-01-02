import { VenueError } from "@itagan/venue-model/viewer";
import type { VenueDocumentView } from "@itagan/venue-model";
import { toSpatialVolumes } from "./assembly";
import { buildFloorGrid, runAStar, type FloorGrid } from "./routing-grid";
import type { Point, Solid } from "./solid";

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

function resolveEndpoint(
  doc: VenueDocumentView,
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

// Tracks which entity produced each obstacle solid in an extracted layout so
// endpoint exclusion runs by exact entity ID without touching doc.features.
const layoutObstacleIds = new WeakMap<
  FloorRoutingLayout,
  readonly (string | undefined)[]
>();

function eligibleConnector(
  c: FloorConnector,
  floorIds: Set<string>,
  accessibleOnly?: boolean,
) {
  return (
    (!accessibleOnly || c.accessible) &&
    c.cost >= 0 &&
    [c.cost, c.from?.x, c.from?.z, c.to?.x, c.to?.z].every(Number.isFinite) &&
    floorIds.has(c.fromFloorId) &&
    floorIds.has(c.toFloorId)
  );
}

/**
 * Extract obstacles, corridors, and eligible connectors attached to a floor
 * from a `VenueDocument`. Useful for caching or custom pathfinding pipelines.
 */
export function extractRoutingLayout(
  doc: VenueDocumentView,
  floorId: string,
  options: RoutingLayoutOptions = {},
): FloorRoutingLayout {
  const floorIds = new Set(doc.floors.map((f) => f.id));
  if (!floorIds.has(floorId)) {
    throw new VenueError("UNKNOWN_FLOOR", "未知楼层");
  }
  const obstacles: Solid[] = [];
  const obstacleIds: (string | undefined)[] = [];
  const corridors: Solid[] = [];
  const exclude = options.excludeEntityIds;
  const entities = options.excludeNonPickable
    ? doc.entities.filter((e) => e.spatial?.pickable !== false)
    : doc.entities;
  for (const v of toSpatialVolumes(entities, { floorId })) {
    if (exclude?.has(v.id)) continue;
    if (!v.policy?.occupiesSpace) continue;
    obstacles.push(v.shape);
    obstacleIds.push(v.id);
  }
  for (const f of doc.features ?? []) {
    if (f.floorId !== floorId) continue;
    if (f.role !== "obstacle" && f.role !== "corridor") continue;
    const v = toSpatialVolumes([
      { ...f, kind: "object", height: f.height ?? 1 },
    ])[0];
    if (!v) continue;
    if (f.role === "obstacle") {
      obstacles.push(v.shape);
      obstacleIds.push(undefined);
    } else {
      corridors.push(v.shape);
    }
  }
  const connectors = (options.connectors ?? []).filter((c) => {
    if (!eligibleConnector(c, floorIds, options.accessibleOnly)) return false;
    return (
      c.fromFloorId === floorId ||
      (c.bidirectional !== false && c.toFloorId === floorId)
    );
  });
  const layout: FloorRoutingLayout = { obstacles, corridors, connectors };
  layoutObstacleIds.set(layout, obstacleIds);
  return layout;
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
  doc: VenueDocumentView,
  layout: FloorRoutingLayout,
  floorId: string,
  ids: ReadonlySet<string>,
): FloorRoutingLayout {
  if (!ids.size) return layout;
  const tagged = layoutObstacleIds.get(layout);
  if (tagged && tagged.length === layout.obstacles.length) {
    const obstacles = layout.obstacles.filter(
      (_, i) => tagged[i] === undefined || !ids.has(tagged[i]!),
    );
    return obstacles.length === layout.obstacles.length
      ? layout
      : { ...layout, obstacles };
  }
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

/**
 * Compute an obstacle-avoiding 2D or multi-floor route over a `VenueDocument`.
 * Returns `undefined` when no navigable path exists.
 */
export function findRoute(
  doc: VenueDocumentView,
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
  const connectors = (options.connectors ?? []).filter((c) =>
    eligibleConnector(c, floorIds, options.accessibleOnly),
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

  const gridsByFloor = new Map<string, FloorGrid>();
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
    const relax = (edge: Edge) => {
      const nd = best + edge.cost;
      if (nd < dist[edge.to]) {
        dist[edge.to] = nd;
        prevNode[edge.to] = u;
        prevEdge[edge.to] = edge;
      }
    };
    for (const edge of adj[u]) relax(edge);
    const fromPort = ports[u];
    const floor = fromPort.floorId;
    const peers = portsByFloor.get(floor)!;
    let grid = gridsByFloor.get(floor);
    for (const peer of peers) {
      // A settled port never improves, so each unordered pair runs A* at most once.
      const v = peer.id;
      if (visited[v] || dist[v] <= best) continue;
      // Edge costs are geometric lengths even when corridors influence A*.
      // Keep near ties to preserve the existing floating-point tie break.
      const upper = Math.min(dist[v], dist[1]);
      if (
        best + Math.hypot(fromPort.x - peer.x, fromPort.z - peer.z) >
        upper + 1e-10 * Math.max(1, upper)
      )
        continue;
      if (!grid) {
        const layout = layoutOf(floor);
        grid = buildFloorGrid(
          layout.obstacles,
          layout.corridors,
          peers,
          cellSize,
          agentRadius,
          corridorWeight,
          maxCells,
        );
        gridsByFloor.set(floor, grid);
      }
      // Keep the original search orientation for equal-cost paths.
      const path =
        u < v ? runAStar(grid, fromPort, peer) : runAStar(grid, peer, fromPort);
      if (!path || best + path.distance >= dist[v]) continue;
      if (u > v) path.points.reverse();
      relax({ to: v, cost: path.distance, path });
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
