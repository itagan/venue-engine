# 二维选座查看器开发指南

二维查看器提供两种互补入口：

- **无界面查询索引**：`createViewer(doc)`（从 `@itagan/venue-engine` 或 `@itagan/venue-engine/scene` 导入），零渲染依赖，可在 Node.js 中运行。
- **PixiJS 高性能查看器**：`createPixiViewer(doc, options?)`（从 `@itagan/venue-engine/viewer` 导入），内置均匀网格索引、总览/详情 LOD 分块缓存、WebGL 分片上传、上下文丢失恢复与触控手势。

## 创建与挂载

```ts
import { createPixiViewer } from "@itagan/venue-engine/viewer";

const viewer = createPixiViewer(doc, {
  chunkSize: 128,
  renderProfile: "auto",
  textureWarningBytes: 20 * 1024 * 1024,
  onTexturePressure: (bytes) => console.warn("纹理预算告警", bytes),
  onPaint: (entityId, seatCount) => {},
});

await viewer.mount(container); // container 必须已挂载且具备非零宽高
```

### 构造参数 `options`

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `chunkSize` | `number` | 内置分块上限 | 详情视图每个分块的最大座位数（大看台常用 `128`） |
| `renderProfile` | `"auto" \| "quality" \| "compact"` | `"auto"` | `auto` 在 ≥10,000 席且支持触控或设备内存 ≤4 GB 时启用 `compact` |
| `textureWarningBytes` | `number` | `compact`: 20 MiB；普通: 56 MiB | 跨过估算纹理预算阈值时触发 `onTexturePressure`（仅告警，不强制限额） |
| `onTexturePressure` | `(bytes: number) => void` | — | 跨过阈值时通知一次 |
| `onPaint` | `(entityId: string, seatCount: number) => void` | — | 详情分块重绘回调，用于性能诊断 |
| `validate` / `style` / `label` | 回调 | — | 可直接传入 `createExtensions(...)` 的对应属性 |

::: warning 启发式 `compact` 判断提醒
`renderProfile: "auto"` 使用触控能力做启发式判断，带触控屏的桌面笔记本也可能触发 `compact`（关闭 MSAA，绘制缓冲上限降为 CSS 1x，总览纹理长边上限降至 1280 像素）。高分屏桌面若追求锐利边缘，请显式传入 `"quality"`。
:::

## 增量状态、覆盖层与调色板

不要通过重新创建查看器来更新售票状态。请使用以下增量接口：

```ts
// 1. 静态调色板（对应 styleId / colorKey）
viewer.setPalette([
  { id: "vip", color: "#d97706" },
  { id: "std", color: "#2563eb" },
]);

// 2. 全量设置 / 增量补丁（传 null 表示清除该席位补丁）
viewer.setSeatStates(initialStateMap);
viewer.patchSeatStates([
  ["seat-1", { color: "#667788", alpha: 0.45, flags: 1 }],
  ["seat-2", null],
]);

// 3. 轻量覆盖层（不改写几何文档或占用 styleId）
viewer.setSeatOverlays({
  "seat-1": { label: "已售", ringColor: "#ef4444", badgeColor: "#f59e0b" },
});
viewer.patchSeatOverlays([["seat-1", null]]);
```

若宿主维护不可变状态 Map，可先调用 `diffSeatStates(prev, next)`（来自根入口或 `./scene`）得到最小变更集再传入 `patchSeatStates`。若对接实时场次事件流，推荐配合 [VisualFeed](./show) 处理乱序与断档重拉。

## 交互事件与视口控制

| 方法 | 说明 |
|---|---|
| `onPick(fn)` | 点击席位回调，返回取消订阅函数 |
| `onPickEntity(fn)` | 点击站区、舞台、桌台等实体回调 |
| `onViewportChange(fn)` | 返回 `{ zoom, scale, center: { x, z } }`（`zoom = 100` 表示适屏） |
| `pick(event)` / `pickEntity(event)` | 使用 `{ clientX, clientY }` 主动执行命中测试 |
| `select(ids)` | 更新选中态（单独图层绘制，不重画总览矢量座位） |
| `focusSeat(id)` / `focusEntity(id, opts?)` | 切至目标所在楼层并平移/缩放居中 |
| `moveCenter(x, z)` | 将视口中心移至世界坐标（常用于小地图联动） |
| `fit()` / `scale(k)` / `panBy(dx, dy)` | 适屏、缩放与像素平移 |
| `switchFloor(floorId)` | 切换可见楼层 |

## 小地图双向坐标投影

搭配 `@itagan/venue-engine/geometry` 的 `documentBounds` 与 `createMinimapProjection`，可将 SVG 鸟瞰图与主画布无缝联动：

```ts
import { documentBounds, createMinimapProjection } from "@itagan/venue-engine/geometry";

const box = documentBounds(doc.entities.map((e) => ({
  x: e.position.x, z: e.position.z, width: e.width, depth: e.depth, rotation: e.rotation,
})));
const mini = createMinimapProjection(box, 160, 120);
const world = mini.toWorld(clickX, clickY);
viewer.moveCenter(world.x, world.z);
```

## 性能调优、缓存与 WebGL 上下文恢复

- `prepareOverview()`：在视口和数据稳定后的空闲时间（如防抖 + `requestIdleCallback`）预热总览纹理，避免用户从详情切回总览时出现冷回切尖峰。
- `trimCaches()`：主动释放当前不可见的缓存（例如在后台页签或总览态清理详情分块）。
- `textureBudget()`：返回 `{ compact, status, draws, losses, restores, peakBytes, warningBytes, canvasBytes, staticCanvasBytes, overviewBytes, rowBytes }`。
- **上下文丢失与恢复**：监听 `onContextLost`、`onContextRestored`、`onRenderError`。丢失期间查看器暂停绘制并取消手势，但仍接受 `select` 与状态补丁；重建后按最新状态自动恢复缓存。若在规定超时（例如 H5 示例的 2.5 秒）内未恢复，宿主应降级至纯列表选座并保留用户已选席位。

## 生命周期与清理

1. 挂载失败（如容器无效或 WebGL 创建异常）时，必须在 `catch` 分支调用 `viewer.destroy()`。
2. 卸载组件时先调用所有 `onPick` / `onViewportChange` 等返回的取消订阅函数，再调用 `viewer.destroy()`。
3. 若传入了 `createExtensions(...)`，必须在所有二维/三维使用者销毁后再调用 `extensions.dispose()`。

## 通用定制能力（主题、文案、绘制钩子与交互）

`createPixiViewer` 在保持默认高性能快路径不变的前提下，开放了向后兼容的双层定制能力：

```ts
const viewer = createPixiViewer(doc, {
  theme: {
    background: "#0f172a",
    gridColor: "#1e293b",
    fontFamily: "Inter, system-ui, sans-serif",
    selectionStroke: "#38bdf8",
    seat: { shape: "circle", size: 15 },
  },
  labels: {
    canvasAriaLabel: "Arena Seat Map",
    companion: "C",
    emptyBlock: "-",
    standingCapacity: (name, cap) => `${name} (${cap})`,
  },
  lod: {
    overviewMinSeats: 2000,
    overviewMaxScale: 0.42,
    detailLabelMinScale: 1.65,
    rasterMaxScale: 4,
  },
  camera: {
    minScale: 0.2,
    maxScale: 6,
    wheel: false,          // 禁用滚轮缩放，不劫持外层页面滚动
    trackpadPinch: true,
    pan: true,
  },
  gesture: { mouseTapSlop: 4, touchTapSlop: 8 },
  onBeforePick: (hit) => canSelect(hit), // 返回 false 阻止默认 onPick/onPickEntity
  renderHooks: {
    // 面向万席级 rowRaster 快路径的 Canvas2D 自定义座位绘制（选中座位仍走矢量 drawSelection）
    drawSeatCanvas({ seat, color, ctx }) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(seat.x, seat.y, 7, 0, Math.PI * 2);
      ctx.fill();
      return true;
    },
    // 或使用矢量钩子：返回 true 表示宿主已接管绘制，跳过默认形状
    drawSeat({ seat, color, graphics }) {
      graphics.circle(seat.x, seat.y, 7).fill(color);
      return true;
    },
  },
});

viewer.onHover((id, ev) => showTooltip(id, ev));
viewer.onHoverEntity((hit, ev) => highlightSection(hit, ev));
viewer.onDoubleClick((hit) => zoomTo(hit));
viewer.onContextMenu((hit) => openMenu(hit));

// 在 overlayLayer 下方挂载随相机变换的自定义 Pixi 内容（热力图、推荐连线等）
const customLayer = viewer.getCustomLayer();
```

- `options.label(seat)` 仍可用于自定义单个座位的默认号码显示文本。
- `mountObjectEditor` 支持可选 `labels: { canvasAriaLabel, nudgeHint }`，覆盖画布无障碍名称与键盘微调提示。

## 交叉引用

- [娱乐演出场景完整接入案例](./show)
- [高性能调优与 GPU 资源管理指南](./performance)
- [逐入口 API 声明：./viewer](/reference/viewer)
