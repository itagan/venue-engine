# 查座、搜索与空间定位指南

查座模块 `createLookup` 位于 `@itagan/venue-seating`，无需引入编辑器或任何渲染库；空间索引与视口定位由 `@itagan/venue-engine/geometry` 与各查看器提供。

## 一、文本查座索引（`createLookup`）

```ts
import { createLookup } from "@itagan/venue-seating";

import type { VenueDocument } from "@itagan/venue-engine/scene";

declare const doc: VenueDocument;
const index = createLookup(doc.seats, (seat) => [
  seat.seatLabel,
  seat.rowLabel,
  seat.id,
]);

// 精确匹配（自动 NFKC 归一化，如全角 "０１" 与半角 "01" 等价，忽略大小写）
const exactHits = index.exact("０１");

// 综合检索：精确优先 → 前缀次之 → 包含匹配兜底
const searchHits = index.search("A排");
```

### 语义与复杂度

| 方法 | 匹配规则 | 典型复杂度 |
|---|---|---|
| `exact(text)` | NFKC 归一化后精确匹配 | 平均 O(1) + 结果数 |
| `search(text)` | 按“精确 → 前缀 → 包含”分层返回 | 前缀有序表二分；低频包含扫描缓存文本 |

- **同名 / 重号处理**：两个方法始终返回**数组**，不会静默丢弃重号席位。若 `hits.length > 1`，宿主 UI 应展示楼层/区域/桌号列表供用户选择。
- **权限隔离**：运营端可索引姓名与工号；面向参会者的公开端**仅应传入授权结果和必要楼层字段**，避免把全员名单下发到前端。

## 二、结合二维/三维视图完成跨楼层空间定位

选定唯一 `seatId` 后，通过无界面查看器、Pixi 查看器或三维适配器完成切层、聚焦与高亮：

```ts
// 无界面查询：获取世界坐标
const query = createViewer(doc);
const pos = query.focusSeat(seatId); // 自动切到目标楼层并返回 { x, y, z }

// 二维 Pixi 查看器：切层 + 居中缩放 + 高亮
viewer2d.focusSeat(seatId);
viewer2d.select([seatId]);

// 三维适配器：返回目标 Vector3 供宿主相机 lookAt / 过渡动画
const targetVec3 = viewer3d.focus(seatId);
```

## 三、几何空间索引（`createSpatialIndex`）

当宿主需要自行实现大规模场馆的框选、视口裁剪或碰撞预筛时，可直接使用 `@itagan/venue-engine/geometry` 提供的零依赖均匀网格索引：

```ts
import { createSpatialIndex } from "@itagan/venue-engine/geometry";

const spatial = createSpatialIndex(
  entities.map((e) => ({
    bounds: {
      minX: e.position.x - e.width / 2,
      minY: e.position.z - e.depth / 2,
      maxX: e.position.x + e.width / 2,
      maxY: e.position.z + e.depth / 2,
    },
    value: e,
  })),
  10, // 可选网格单元大小（米）
);

const inView = spatial.queryRect({ minX: -20, minY: -20, maxX: 20, maxY: 20 });
const atPoint = spatial.queryPoint(3.5, 4.2);
```

特性与边界：

- 实体数 `<= 32` 时自动退化为直接数组扫描，零网格内存开销。
- 自动拒绝非有限坐标（`NaN` / `Infinity`），裁剪到索引覆盖范围，空交集提前返回。
- 超大查询矩形自动切换为顺序扫描，防止遍历海量空桶。
- 查询结果保留原始插入顺序（`order`），保证绘制与命中层序一致。

## 四、结构化座位筛选与文档变更影响报告

根入口 `@itagan/venue-engine` 与 `./scene` 提供两类无界面纯函数，便于在改图、筛选和发布前核对受影响座位：

### 1. `querySeats` / `querySeatIds`

```ts
import { querySeats, querySeatIds } from "@itagan/venue-engine/scene";

const accessibleIds = querySeatIds(doc, {
  floorId: "floor-1",
  visibleOnly: true, // 自动跳过隐藏图层（layers[].visible === false）上的实体座位
  accessible: true,
});
```

`SeatQueryFilter` 支持按 `floorId`、`entityIds`、`layerIds`、`bandIds`、`rowLabels`、`accessible`、`companion`、`visibleOnly` 与自定义 `predicate` 组合筛选，保持文档原始席位顺序。

### 2. `diffVenueDocuments`

```ts
import { diffVenueDocuments } from "@itagan/venue-engine/scene";

const impact = diffVenueDocuments(beforeDoc, afterDoc, {
  protectedSeatIds: soldSeatIds,
  protectedEntityIds: lockedEntityIds,
});
if (impact.conflicts.length > 0) {
  // 精准定位被删除或被破坏的受保护座位/实体，供宿主拦截或二次确认
}
```

`diffVenueDocuments`（在 0.20 中完全替代旧 `compareSeats`）区分座位 `added` / `removed` / `moved` / `relabelled` / `attributeChanged` 与实体增删改，并支持位置/旋转容差与受保护对象冲突报告。

## 交叉引用

- [智能排座算法与规则配置指南](./seating)
- [二维选座查看器开发指南](./viewer)
- [逐入口 API 声明：./geometry](/reference/geometry)、[./scene](/reference/scene)、[@itagan/venue-seating](/reference/presets)
