import {
  BoxGeometry,
  DoubleSide,
  GridHelper,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  type Camera,
} from "three";

export interface RoomShellDimensions {
  width: number;
  depth: number;
  height?: number;
}

export interface RoomShellOptions {
  floorColor?: string;
  gridColor?: string;
  gridCenterColor?: string;
  wallColor?: string;
  wallOpacity?: number;
  showGrid?: boolean;
  /** Automatically hide walls on the near side facing the camera. */
  hideNearWall?: boolean;
}

/**
 * Create a lightweight metric room shell (floor plane, optional adaptive grid,
 * and 4 side walls with camera-facing near-wall culling).
 */
export function createRoomShell(
  room: RoomShellDimensions,
  options: RoomShellOptions = {},
) {
  const width = Math.max(0.5, room.width);
  const depth = Math.max(0.5, room.depth);
  const height = Math.max(1, room.height ?? 4);
  const group = new Group();
  group.name = "venue-room-shell";

  const floorGeo = new PlaneGeometry(width, depth);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new MeshStandardMaterial({
    color: options.floorColor ?? "#f1f5f9",
    roughness: 0.92,
    metalness: 0.02,
    side: DoubleSide,
  });
  const floor = new Mesh(floorGeo, floorMat);
  floor.position.set(width / 2, -0.01, depth / 2);
  group.add(floor);

  let grid: GridHelper | undefined;
  if (options.showGrid !== false) {
    const span = Math.max(width, depth);
    const divisions = Math.max(4, Math.min(100, Math.round(span / 2)));
    grid = new GridHelper(
      span,
      divisions,
      options.gridCenterColor ?? "#cbd5e1",
      options.gridColor ?? "#e2e8f0",
    );
    grid.position.set(width / 2, 0, depth / 2);
    group.add(grid);
  }

  const wallThickness = 0.08;
  const wallMat = new MeshStandardMaterial({
    color: options.wallColor ?? "#dde5f0",
    transparent: (options.wallOpacity ?? 0.85) < 1,
    opacity: options.wallOpacity ?? 0.85,
    roughness: 0.9,
  });

  const northGeo = new BoxGeometry(width, height, wallThickness);
  const eastGeo = new BoxGeometry(wallThickness, height, depth);

  const north = new Mesh(northGeo, wallMat);
  north.position.set(width / 2, height / 2, -wallThickness / 2);
  const south = new Mesh(northGeo, wallMat);
  south.position.set(width / 2, height / 2, depth + wallThickness / 2);
  const west = new Mesh(eastGeo, wallMat);
  west.position.set(-wallThickness / 2, height / 2, depth / 2);
  const east = new Mesh(eastGeo, wallMat);
  east.position.set(width + wallThickness / 2, height / 2, depth / 2);

  group.add(north, south, west, east);

  let hideNearWall = options.hideNearWall ?? true;
  const cx = width / 2;
  const cz = depth / 2;

  function update(camera: Camera) {
    if (!hideNearWall) {
      north.visible = true;
      south.visible = true;
      west.visible = true;
      east.visible = true;
      return;
    }
    const px = camera.position.x - cx;
    const pz = camera.position.z - cz;
    north.visible = pz >= 0;
    south.visible = pz < 0;
    west.visible = px >= 0;
    east.visible = px < 0;
  }

  function setHideNearWall(enabled: boolean) {
    hideNearWall = !!enabled;
  }

  function dispose() {
    floorGeo.dispose();
    floorMat.dispose();
    northGeo.dispose();
    eastGeo.dispose();
    wallMat.dispose();
    if (grid) {
      grid.geometry.dispose();
      const mat = grid.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    }
    group.clear();
  }

  return { group, update, setHideNearWall, dispose };
}
