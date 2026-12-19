/** 平面矩形位姿（米或绘图单位通用；旋转为平面顺时针角度）。 */
export interface BoundsInput {
  x: number;
  z: number;
  width: number;
  depth: number;
  rotation?: number;
}

/** 轴对齐包围盒（最小/最大坐标及宽高）。 */
export interface BoxBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
}

/** 带边距的世界视口框（左上角坐标及宽高）。 */
export interface WorldBox {
  x: number;
  z: number;
  width: number;
  depth: number;
}

/** 鸟瞰小地图双向坐标投影。 */
export interface MinimapProjection {
  width: number;
  height: number;
  toWorld(mapX: number, mapY: number): { x: number; z: number };
  toMap(worldX: number, worldZ: number): { x: number; y: number };
}

/** 计算单个旋转矩形在 XZ 平面上的轴对齐包围盒。 */
export function entityBounds(item: BoundsInput): BoxBounds {
  const w = Math.max(0, Number.isFinite(item.width) ? item.width : 0);
  const d = Math.max(0, Number.isFinite(item.depth) ? item.depth : 0);
  const rad = ((item.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const bw = w * cos + d * sin;
  const bd = w * sin + d * cos;
  return {
    minX: item.x - bw / 2,
    maxX: item.x + bw / 2,
    minZ: item.z - bd / 2,
    maxZ: item.z + bd / 2,
    width: bw,
    depth: bd,
  };
}

/**
 * 联合多个对象计算带边距的世界包围盒，适合驱动 SVG 鸟瞰图 / 宏观总览 viewBox。
 */
export function documentBounds(
  items: Iterable<BoundsInput>,
  paddingRatio = 0.08,
  fallback: WorldBox = { x: 0, z: 0, width: 10, depth: 10 },
): WorldBox {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const item of items) {
    const b = entityBounds(item);
    if (b.minX < minX) minX = b.minX;
    if (b.minZ < minZ) minZ = b.minZ;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxZ > maxZ) maxZ = b.maxZ;
  }
  if (!Number.isFinite(minX)) return { ...fallback };
  const spanX = Math.max(maxX - minX, 1);
  const spanZ = Math.max(maxZ - minZ, 1);
  const padX = spanX * paddingRatio;
  const padZ = spanZ * paddingRatio;
  return {
    x: minX - padX,
    z: minZ - padZ,
    width: spanX + padX * 2,
    depth: spanZ + padZ * 2,
  };
}

/**
 * 根据世界包围盒与目标最大尺寸，生成保持长宽比的鸟瞰图双向投影。
 */
export function createMinimapProjection(
  worldBox: WorldBox,
  maxWidth: number,
  maxHeight: number,
  minWidth = 64,
  minHeight = 40,
): MinimapProjection {
  const worldW = Math.max(1e-6, worldBox.width);
  const worldD = Math.max(1e-6, worldBox.depth);
  const scale = Math.min(maxWidth / worldW, maxHeight / worldD);
  const width = Math.max(minWidth, Math.round(worldW * scale));
  const height = Math.max(minHeight, Math.round(worldD * scale));
  return {
    width,
    height,
    toWorld(mapX: number, mapY: number) {
      const rx = Math.max(0, Math.min(1, mapX / width));
      const rz = Math.max(0, Math.min(1, mapY / height));
      return {
        x: worldBox.x + rx * worldW,
        z: worldBox.z + rz * worldD,
      };
    },
    toMap(worldX: number, worldZ: number) {
      return {
        x: ((worldX - worldBox.x) / worldW) * width,
        y: ((worldZ - worldBox.z) / worldD) * height,
      };
    },
  };
}
