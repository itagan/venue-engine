# 通用空间对象与空间策略（`./space`）

`@itagan/venue-engine/space` 是独立、零渲染、零模型依赖的纯几何与空间策略入口，供 `createAssemblyIndex` 以及宿主自定义几何检测直接按需引入。

## 构建边界

`packages/venue-engine/vite.config.ts` 强制限制 `./space` 仅允许依赖：

- `packages/venue-geometry/src/*`
- `packages/venue-engine/src/space.ts`
- `packages/venue-engine/src/solid.ts`

不会引入 `@itagan/venue-model`、`@itagan/venue-placement`、`pixi.js` 或任何 UI 框架。

## 空间策略（`SpatialPolicy`）与接触模式（`contactMode`）

```ts
import {
  contactMode,
  isProtected,
  canStackOn,
  isPickable,
  blocksSight,
  type SpatialPolicy,
} from "@itagan/venue-engine/space";

const policy: SpatialPolicy = {
  occupiesSpace: true,     // 默认 true，与渲染/拾取解耦
  reserveFootprint: false, // true 时禁止同楼层任意实体在其上下方占用该 XZ 投影
  protected: false,        // true 时禁止其他占空间对象重叠或覆盖（碰撞 reason: "protected"）
  stackable: false,        // true 时允许非保护对象严丝合缝叠放在其正上方
  pickable: true,          // 是否参与命中拾取（默认 true）
  blocksSight: undefined,  // 缺省跟随 occupiesSpace，仅用于显式视线检测
};
```

`contactMode(a, b)` 返回值规则：

| 返回值 | 触发条件 | 碰撞检测行为 |
|---|---|---|
| `"footprint"` | 一方 `reserveFootprint: true` 或 `protected: true`，且另一方 `occupiesSpace !== false` | 忽略 Y 高度区间，仅检测 XZ 投影重叠（保护对象报 `reason: "protected"`） |
| `"volume"` | 双方均为 `occupiesSpace !== false` | 同时检测 XZ 重叠与 Y 高度区间重叠；若底面 `stackable: true` 且双方均非 `protected`，允许正上方叠加 |
| `undefined` | 其余情况 | 跳过碰撞检测 |

## 能力解耦约定

- **自定义对象**：`SceneCommand.objects` 支持 `kind: "object"` 与历史 `kind: "stage"`（均需携带 `extension`）。
- **子件编辑**：`ComponentEdit`（`kind: "part"`）与三维手柄 `createTransformHandles` 均按 `appearance.parts` 是否存在判断能力，不再限定 `kind === "table"`。
- **渲染分块**：`splitDrawShape` 按座位数量是否超过分块上限决定是否拆分，不再限定 `kind === "rows"`。
- **通用对象外观**：`kind: "object"` 支持 `appearance.symbol`（`"box" | "panel" | "zone" | "platform"`），业务名称 `name` 由宿主自由定义。

## 几何原语

`./space` 同时转导出 `packages/venue-engine/src/solid.ts` 中的纯平面几何原语：

- `rotate(p, origin, degrees)`：按顺时针角度绕 `origin` 旋转 XZ 点
- `footprint(entity)`：优先返回闭合 `outline`，否则计算旋转矩形四角
- `bounds(points)`：计算点集轴对齐包围盒（`{ minX, maxX, minY, maxY }`）
- `contains(poly, point)`：射线法判断点是否在闭合多边形内
- `intersects(a, b)`：闭合多边形相交检测（含凹多边形、共线接触与包含）
- `overlaps(a, b)`：统一处理圆-圆、圆-多边形与多边形-多边形重叠

## 交叉引用

- [组合、嵌套、吸附与碰撞检测指南](./assembly)
- [模块划分与依赖关系](./modules)
- [数据模型与坐标系](/model)

## 2D/2.5D 视线遮挡检查与通道净距

`./space` 与 `./scene` 导出纯计算函数 `checkSightlines(volumes, sightlines)` 与 `checkClearance(volumes, minGap)`，不依赖 Three.js 或 Pixi.js：

- `volumes: SpatialVolume[]`：包含 `id`、`floorId?`、`shape: Solid`（多边形或 `radius` 圆柱体）、`baseY?`、`topY?` 及 `policy?: SpatialPolicy`。
- `sightlines: Sightline[]`：显式定义的起点与终点射线 `from` / `to`（支持可选高度 `y`），可通过 `sourceId` / `targetId` 跳过起终点自身，通过 `floorId` 过滤楼层。
- 仅评估 `blocksSight(volume.policy ?? {}) === true` 的对象，返回按射线参数 `t` 排序的 `OcclusionIssue[]`。
- `checkClearance` 在体积数超过 `32` 时自动启用 `createSpatialIndex` 均匀网格索引，并通过 `volumeBounds(shape)` 正确计算多边形与圆形 `Solid`（`radius` + 空 `polygon`）的包围盒。

## 多楼层空间寻路（`./routing`）

独立子入口 `@itagan/venue-engine/routing` 基于空间体积提供无渲染依赖的寻路能力：

- `findRoute(document, from, to, options?)` 支持同楼层 A* 与跨楼层 `FloorConnector` 懒计算 Dijkstra 寻路。
- `extractRoutingLayout(document, floorId, options?)` 可一键提取单楼层的障碍物、走廊与可用跨楼层连接器（支持 `excludeEntityIds`、`excludeNonPickable`、`accessibleOnly` 过滤），便于缓存或自定义寻路构图。
- 启用走廊加权时使用可采纳启发式（`Math.min(1, corridorWeight)`），禁止单侧斜穿障碍物拐角，并支持圆形障碍物避让。
- 详细类型与导出声明见 [./routing](/reference/routing)。
