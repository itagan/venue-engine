# 通用空间对象与空间策略（`./space`）

`@itagan/venue-engine/space` 是独立、零渲染、零模型依赖的纯几何与空间策略入口，供 `createAssemblyIndex` 以及宿主自定义几何检测直接按需引入。

## 构建边界

`packages/venue-engine/vite.config.ts` 强制限制 `./space` 仅允许依赖：

- `packages/venue-geometry/src/*`
- `packages/venue-engine/src/space.ts`
- `packages/venue-engine/src/solid.ts`

不会引入 `@ep/venue-model`、`@ep/venue-placement`、`pixi.js` 或任何 UI 框架。

## 空间策略（`SpatialPolicy`）与接触模式（`contactMode`）

```ts
import { contactMode, blocksSight, type SpatialPolicy } from "@itagan/venue-engine/space";

const policyA: SpatialPolicy = {
  occupiesSpace: true,     // 默认 true，与渲染/拾取解耦
  reserveFootprint: false, // true 时禁止同楼层任意实体在其上下方占用该 XZ 投影
  blocksSight: undefined,  // 缺省跟随 occupiesSpace，仅用于显式视线检测
};
```

`contactMode(a, b)` 返回值规则：

| 返回值 | 触发条件 | 碰撞检测行为 |
|---|---|---|
| `"footprint"` | 一方 `reserveFootprint: true` 且另一方 `occupiesSpace !== false` | 忽略 Y 高度区间，仅检测 XZ 投影重叠 |
| `"volume"` | 双方均为 `occupiesSpace !== false` | 同时检测 XZ 重叠与 Y 高度区间重叠 |
| `undefined` | 其余情况 | 跳过碰撞检测 |

在 `VenueEntity` 上通过 `entity.spatial` 声明策略；`kind: "object"` 的通用对象支持 `appearance.symbol`（`"box" | "panel" | "zone" | "platform"`），不再需要借用 `"stage"`。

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
