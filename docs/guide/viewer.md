# 二维选座查看器开发指南

根据宿主需要选择入口。

- **带交互的业务场景**可从 `@itagan/venue-engine/profiles` 导入 `createSceneViewer`，组合预设、标记和手势。参见[接入示例](./quick-integration)与[交互状态机](./state-machines)。

- **无界面查询索引**：`createViewer(doc)`（从 `@itagan/venue-engine` 或 `@itagan/venue-engine/scene` 导入），零渲染依赖，可在 Node.js 中运行。
- **PixiJS 高性能查看器**：`createPixiViewer(doc, options?)`（从 `@itagan/venue-engine/viewer` 导入），内置均匀网格索引、总览/详情 LOD 分块缓存、WebGL 分片上传、上下文丢失恢复与触控手势。

## 局部座距 {#seat-pitch}

```ts
const viewer = createPixiViewer(doc, {
  lod: {
    seatLabelPolicy: "settle",
    detailLabelMinScale: 1.65,
    seatLabelPitch: { showPx: 32, hidePx: 28 },
  },
});
```

省略 `seatLabelPitch` 时沿用倍率策略。启用后，同一实体同一排内的连续列按相邻座位中心的直线距离计算，两侧都有邻座时取较短的一侧。距离按屏幕 CSS 像素换算，不乘 DPR。示例中首次达到 32 像素才显示，回落到 28 像素以下才隐藏。两个阈值须为有限正数，隐藏值不得大于显示值，省略时等于显示值。

用 `rowIndex` 和 `columnIndex` 表达行列，并在过道后第一席设置 `aisleBefore`。缺少可靠邻座时回退到倍率判断。概览、`never` 和运动隐藏规则仍生效。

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
| `renderBackend` | `RenderBackendPreference` | `"auto"` | 渲染后端偏好与降级链；`"auto"` 等价 `["webgl", "canvas"]`，也可传 `"webgl"` / `"webgpu"` / `"canvas"` 或优先级数组 |
| `onRenderBackendChange` | `(info: RenderBackendInfo) => void` | — | 渲染后端初始化完成或发生自动降级时回调实际命中的后端、失败来源与原因 |
| `maxResolution` | `number` | `compact`: `1`；普通: `2` | 渲染分辨率 DPR 上限，有效范围 `1`–`4`（同样适用于 `profiles` / `objects` / `editor`） |
| `textureWarningBytes` | `number` | `compact`: 20 MiB；普通: 56 MiB | 跨过估算纹理预算阈值时触发 `onTexturePressure`（仅告警，不强制限额） |
| `onTexturePressure` | `(bytes: number) => void` | — | 跨过阈值时通知一次；在 `createSceneViewer` 的 `performance` / `meeting` 预设下默认先执行 `trimCaches()` 再调用此回调 |
| `autoTrimOnPressure` | `boolean` | `performance` / `meeting`: `true`；`default`: `false` | 是否在 `onTexturePressure` 前自动调用 `viewer.trimCaches()`；设为 `false` 可完全手动接管裁剪策略 |
| `showRoom` / `showFeatures` | `boolean` | `true` | 是否原生绘制不可拾取的 `doc.room` 边界层与 `doc.features` 空间要素层（位于 `grid` 之上、`venue` 之下） |
| `overlayLabelMode` | `"canvas" \| "external" \| "none"` | `"canvas"` | 控制 `SeatOverlay.label` 渲染方式：`"canvas"` 在画布内按 `lod.overlayLabelMinScale` 绘制 Pixi 文本并支持 `projectLabels()` 投影；`"external"` 跳过 Pixi `Text` 节点创建（仅画圆环/角标），由 `projectLabels()` 输出给宿主 HTML 胶囊，避免重影；`"none"` 同时禁用画布与 `projectLabels()` 的座位覆盖层文本 |
| `marquee` | `ViewerMarqueeOptions` | 默认关闭 | 可选矩形框选模式（`enabled`、`modifier: "shift" \| "none"`、`minDistance`、选框颜色/描边），也可通过 `viewer.setMarquee()` 动态切换 |
| `onMarqueeSelect` | `(seatIds: string[], event: PointerEvent) => void` | — | 有效框选松手后回调当前楼层选框内可拾取的座位 ID 列表，且自动抑制尾随 `click` 误触单点拾取 |
| `onPaint` | `(entityId: string, seatCount: number) => void` | — | 详情分块重绘回调，用于性能诊断 |
| `validate` / `style` / `label` | 回调 | — | 可直接传入 `createExtensions(...)` 的对应属性 |

::: warning 启发式 `compact` 判断提醒
`renderProfile: "auto"` 使用触控能力做启发式判断，带触控屏的桌面笔记本也可能触发 `compact`（关闭 MSAA，绘制缓冲上限降为 CSS 1x，总览纹理长边上限降至 1024 像素）。高分屏桌面若追求锐利边缘，请显式传入 `"quality"` 或通过 `maxResolution` 放宽 DPR 上限（最高 `4`）。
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

若宿主使用外部 HTML 胶囊渲染座位姓名/标签，推荐启用 `overlayLabelMode: "external"`（彻底跳过画布内 Pixi `Text` 创建，避免重影）并搭配 `projectLabels()` 的避让与缩放分级原语：

```ts
const viewer = createSceneViewer(doc, {
  overlayLabelMode: "external",
});

// 配合 onViewportChange 使用：低缩放保留 feature/entity 标签不被座位挤占 limit
const labels = viewer.projectLabels({
  limit: 60,
  avoidOverlap: true,
  gap: 4,
  minSeatLabelScale: 0.85,
  // 可选：精确匹配宿主 HTML 胶囊尺寸
  // measure: (item) => ({ width: item.text.length * 12 + 16, height: 22 }),
});
```

`limit` 默认 120。有限值向下取整，结果小于等于 0 时返回空数组。NaN 和正负无穷使用默认值。避让只对分桶索引设上限，碰撞检测仍使用实测尺寸。默认按座位、要素、实体顺序处理，达到上限后停止。

### 优先标签与保留区域

在同一帧传入选中席位、入口和已绘制的标记，避免先截断再排序丢失重要标签。以下示例适用于提供 `projectMarkers()` 的场景查看器。外部 HTML 标签可搭配 `overlayLabelMode: "external"`。

```ts
const labels = viewer.projectLabels({
  limit: 80,
  avoidOverlap: true,
  priorityIds: [selectedSeatId, entranceId],
  priority: label => {
    if (label.role === "zone" && !showZones) return false
    return label.kind === "entity" ? 2 : label.kind === "feature" ? 1 : 0
  },
  reservedAreas: viewer.projectMarkers(),
  gap: 4,
  measure: label => ({ width: label.text.length * 12 + 16, height: 22 }),
})
```

1. 楼层、可见性、`kinds`、`minSeatLabelScale` 及文本模式先过滤候选。`priority` 返回 false 时排除该候选，包含优先 ID。需要低缩放保留选中席位时，通过回调隐藏普通座位，避免使用统一的座位缩放下限。
2. `priorityIds` 按 ID 匹配所有类别，命中者同属最高级，列表顺序不参与排序。其他候选按回调分值降序排列，非有限值按 0。同级保留原遍历顺序。不同类别共享 ID 时可只用回调按 kind 和 id 评分。
3. `reservedAreas` 的 x、y 表示相对画布左上角的中心位置，宽高均为 CSS 像素。忽略非有限坐标或尺寸及非正宽高。保留区始终优先，`avoidOverlap` 另外控制标签间避让。距离恰好达到 gap 时允许放置。跳过冲突后继续补位，结果不超过 limit。
4. 排序需要访问所有可见候选，回调应避免读取 DOM。未提供优先级选项时保留提前停止路径。每次投影只处理当前帧，标记位置变化后应重新传入保留区。

> 当 `overlayLabelMode` 为 `"canvas"`（默认）时，`lod.overlayLabelMinScale`（默认 `0.85`）控制画布内 Pixi 文本出现的最小缩放比例；切换为 `"external"` 或 `"none"` 后，`lod.overlayLabelMinScale` 不再生效。

若宿主维护不可变状态 Map，可先调用 `diffSeatStates(prev, next)`（来自根入口或 `./scene`）得到最小变更集再传入 `patchSeatStates`。若对接实时场次事件流，推荐配合 [VisualFeed](./show) 处理乱序与断档重拉。

## 交互事件与视口控制

| 方法 | 说明 |
|---|---|
| `onPick(fn)` | 点击席位回调，返回取消订阅函数 |
| `onPickEntity(fn)` | 点击站区、舞台、桌台等实体回调 |
| `onViewportChange(fn)` | 返回 `{ zoom, scale, center: { x, z } }`（`zoom = 100` 表示适屏） |
| `pick(event)` / `pickEntity(event)` | 使用 `{ clientX, clientY }` 主动执行命中测试 |
| `select(ids)` | 更新选中态（单独图层绘制，不重画总览矢量座位） |
| `focusSeat(id, opts?)` / `focusEntity(id, opts?)` | 切至目标所在楼层并平移/缩放居中（支持 `durationMs` 缓动、`easing`、`bottomInset` 避让及 `onComplete` / `onCancel` 回调） |
| `moveCenter(x, z)` | 将视口中心移至世界坐标（常用于小地图联动） |
| `fit(opts?)` / `scale(k)` / `panBy(dx, dy)` | 适屏（支持 `padding`、`bottomInset`、`durationMs`）、缩放与像素平移 |
| `setCameraOptions(next)` / `getCameraOptions()` | 渲染后动态更新 `zoom`、`touchPinch`、`wheel`、`trackpadPinch`、`pan`、`minScale`、`maxScale` |
| `getViewportMetrics(opts?)` | 返回 `scale`、`baseScale`、内容投影包围盒与 `overflowsX` / `overflowsY` / `overflows` 溢出判定 |
| `projectRowRail(opts?)` | 投影可见座位排坐标，返回 `rowLabel`、`screenX`、`screenY`、`minScreenX`、`maxScreenX`、`height`、`seatCount`、`entityIds`、`worldCenter` |
| `getRenderBackend()` | 返回当前实际运行中的渲染后端（`"webgl" \| "webgpu" \| "canvas"`） |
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
    seat: {
      shape: "circle",
      size: 15,
      // 0.51.0 开发中：可选同尺寸选中态，避免选中后座位视觉变大
      // mode: "outline"（默认外扩描边） | "fill"（同尺寸填充+旋转对勾） | "inset"（内嵌描边+旋转对勾）
      selection: { mode: "fill", fill: "#10b981", iconColor: "#ffffff" },
    },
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
    // 自定义非座位实体（舞台、桌台、站区、x-* 对象）绘制，上下文类型为 EntityRenderContext
    drawEntity({ entity, graphics }) {
      // 返回 true 表示宿主已接管该实体绘制；返回 false/void 回退默认绘制
      return false;
    },
  },
});

viewer.onHover((id, ev) => showTooltip(id, ev));
viewer.onHoverEntity((hit, ev) => highlightSection(hit, ev));
viewer.onDoubleClick((hit) => zoomTo(hit));
viewer.onContextMenu((hit) => openMenu(hit));

// 动态开关矩形框选模式（有效框选拖拽结束后自动抑制尾随 click）
viewer.setMarquee({ enabled: true, modifier: "shift" });

// 在 overlayLayer 下方挂载随相机变换的自定义 Pixi 内容（热力图、推荐连线等）
const customLayer = viewer.getCustomLayer();
```

### 让编辑与查看共用座椅样式

从 0.49.0 开始，`createScene(core, { renderHooks })` 和 `new VenueEditor({ data, container, renderHooks })` 可以直接复用上例中 Viewer 的 `renderHooks`。可以用 `import type { ViewerRenderHooks } from "@itagan/venue-engine/editor"` 标注同一个对象。

- 仅提供 `drawSeat` 时使用矢量绘制。座位坐标位于块的局部平面，块旋转由 SDK 处理。自定义非对称图案还须考虑座位自身的 `seat.angle`。自绘不会改变座位命中区域或保存到图纸。
- 同时提供 `drawSeatCanvas` 时，编辑器可将尺寸合适的未选中直排作为整体缓存。Viewer 可按分块缓存。只提供 Canvas 钩子时，矢量回退仍显示内置椅形。建议两条路径都实现。更改 Canvas 变换时使用 `save()` 和 `restore()`，保持图形在原座椅附近以免裁切。
- 选中座位、选中整块、复杂排、裁剪、倍率或预算超限时，编辑器回到矢量路径。`drawSelection` 只接管单席选中标记，整块编辑手柄仍由编辑器绘制。低倍率总览保留简化点位，详情模式下核对样式。
- 绘制钩子返回 true 表示接管对应绘制，返回 false 或不返回时沿用默认绘制。接管座椅后按需自行绘制号码和状态标识。排号、区名继续独立绘制。
- 选中变化、编辑及 `setTheme` 会重新评估缓存。宿主若修改钩子闭包中的样式，可调用编辑器的 `trimCaches()` 请求重画。通过 `textureBudget().rowBytes` 查看用量。设置 `cacheBudget: { rowBytes: 0 }` 可验证矢量回退。

### 其他自定义入口

- `renderHooks.drawEntity` 同样支持挂载在 `mountObjectEditor`（`./objects`）、`createScene` 与 `VenueEditor`（`./editor`），签名与查看器完全同构。
- `doc.room` 与 `doc.features` 会自动渲染在不可拾取的 `room` / `features` 原生层（位于 `grid` 之上、`venue` 之下），可通过 `theme.room` / `theme.features` 自定义颜色与虚线，并通过 `showRoom` / `showFeatures` 或 `setLayerVisible("room" | "features", visible)` 控制显隐；`mountObjectEditor` 同样支持只读展示。
- `options.label(seat)` 仍可用于自定义单个座位的默认号码显示文本。
- `mountObjectEditor` 支持可选 `labels: { canvasAriaLabel, nudgeHint }`，覆盖画布无障碍名称与键盘微调提示。

## 交叉引用

- [娱乐演出场景完整接入案例](./show)
- [高性能调优与 GPU 资源管理指南](./performance)
- [逐入口 API 声明：./viewer](/reference/viewer)

## 场景预设与虚拟标记

可选入口 `@itagan/venue-engine/profiles` 在二维查看器之上提供稀疏标记。原 `createPixiViewer`、座位覆盖层和路线 API 均保留。仅使用常规查看器的应用无需引入预设模块。

```ts
import { createSceneViewer, resolveSceneConfig } from "@itagan/venue-engine/profiles"

const config = resolveSceneConfig("balanced", {
  markers: { limit: 30, styles: { personal: { background: "#9f1239" } } },
})
const viewer = createSceneViewer(doc, { config, grid: false })
await viewer.mount(host)
viewer.setMarkers([
  { id: "me", anchor: { kind: "seat", id: seatId }, label: "我", priority: 100, style: "personal" },
  { id: "stage", anchor: { kind: "entity", id: stageId }, label: "舞台", minScale: 0.5 },
  { id: "start", anchor: { kind: "point", floorId, x: 1, z: 2 }, label: "入口", interactive: true },
])
const off = viewer.onPickMarker(id => console.log(id))
viewer.patchMarkers([["stage", null]])
viewer.patchAppearance({ markers: { gap: 6 }, grid: true })
// 组件卸载时执行 off() 和 viewer.destroy()
```

- 合并顺序为 SDK 默认值（`auto`）、`profile`、`config`、实例选项。主题座位、相机、手势、LOD、标记样式按字段合并，可用 `resolveSceneConfig` 组合多层 JSON 配置，或通过 `createSceneProfiles().define` 注册自定义档位。回调单独传给实例。运行时 `patchAppearance` 支持主题、网格、图层和标记配置，其他选项需要重建。
- 内置 4 档业务无关规模配置：`auto`（自动渲染、关闭网格、最多 100 条）、`compact`（紧凑渲染、24 MiB 纹理告警、最多 24 条）、`balanced`（自动渲染、开启网格、24 MiB 告警、最多 100 条）、`high-density`（紧凑渲染、28 MiB 告警、开启非活跃缓存释放、最多 20 条）。
- 标记 ID 独立于座位和实体 ID。点坐标为楼层米制 XZ，实体使用中心点，座位跟随其所属楼层和图层。隐藏图层不显示，未知锚点或同批重复 ID 拒绝整批。增量值为完整替换记录，null 删除。标记不写入几何、库存或分配。
- `offset` 为相对锚点的 CSS 像素偏移，默认上方 24 px。先按当前楼层、可视范围和相机 scale 过滤，再按 priority 降序、同级插入顺序布局。优先尝试指定位置，冲突时尝试下方和更远位置，无空间则隐藏。避让只在本标记层内生效。可配置 `avoidOverlap`、`gap`、`limit`。大规模逐席色环、徽标继续用分块的 `patchSeatOverlays`。
- 默认使用画布单行文本。设 `markers.labelMode` 为 `external` 后可在 `onViewportChange` 中用 `projectMarkers()` 取得最近渲染帧的屏幕**中心点**（`x` / `y`，CSS 像素，非左上角）、尺寸和颜色，供 DOM 以相同边界定位（例如 `transform: translate(-50%, -50%)`）。可通过 `markers.font` 指定测量字体（默认 `"600 12px system-ui, sans-serif"`），以与外部 DOM 样式严格一致。使用纯文本绑定并保持容器指针穿透。仅 `interactive: true` 在点击时拦截底层选择，`onBeforePick` 仍可取消派发。

## 已校准底图

在 `createSceneViewer` 返回的实例上调用 `viewer.setUnderlayImages(new Map([[url, image]]))`。键对应 `doc.underlays[].url`，值为宿主已加载的 HTMLImageElement 或 HTMLCanvasElement。SDK 不发起下载，缺失资源会跳过，传空 Map 清空。宿主负责校验地址和图片大小。底图按楼层显示，中心取 position 的 XZ 坐标（默认原点），宽深单位为米，按顺时针角度旋转，在网格和实体下方绘制。底图不影响自动取景和拾取。文字实体优先显示 appearance.caption，缺省时使用 name。

## 分块更新和统一点选

标记以楼层和 8 米网格索引，按优先级合并可见分块。更新文字、样式、偏移或交互开关可复用排序。删除和迁移只会使涉及分块的排序失效。更新前后锚点都在当前视口外时，二维查看器保留本帧并跳过重绘。已经知道变更 ID 时直接使用 `patchMarkers`。若宿主只有两个不可变的 Map 快照，使用 `diffMarkers` 生成补丁，二者均从 profiles 或 scene 入口获取标记类型。

```ts
import { diffMarkers } from "@itagan/venue-engine/profiles"
viewer.patchMarkers(diffMarkers(previous, next))
const off = viewer.onPickTarget(hit => {
  if (hit.kind === "marker") showGuide(hit.id, hit.anchor)
  else if (hit.kind === "seat") selectSeat(hit.id)
  else selectEntity(hit.id)
})
```

补丁保留同优先级标记的插入顺序。调整顺序时可改 priority 或调用 setMarkers 全量替换。可交互标记优先，其次是座位和实体。非交互标记允许点击穿透。统一回调每次点选至多派发一个目标，站区按实体返回。旧 onPick、onPickEntity 和 onPickMarker 仍可用，同一业务操作只订阅一套回调。onBeforePick 返回 false 可取消点选。

`viewer.pickTarget(event)` 只查询，不派发，传入 clientX 和 clientY。仅查标记时使用 `viewer.pickMarker(x, y)`，传入相对视口左上角的 CSS 像素，返回标记 ID 或 undefined。命中使用最近投影帧，按标记矩形边界和展示优先级判断。补丁影响当前画面时，需等待下一帧再查询。

### 可选 `doc.features` 只读点选

默认情况下 `features` 图层不可拾取（零性能开销）。需要点击 `zone` / `obstacle` / `corridor` / `entrance` / `exit` / `boundary` 等空间要素时，可在 `createPixiViewer` / `createSceneViewer` 中开启：

```ts
const viewer = createSceneViewer(doc, {
  pickableFeatures: true,
  onBeforePick(hit) {
    // 返回 false 可同时拦截 onPick / onPickEntity / onPickFeature
    if (hit.featureRole === "obstacle") return false;
  },
});
const off = viewer.onPickFeature((featureId, role) => {
  console.log("picked feature:", featureId, role);
});
```

- 仅在 `pickableFeatures: true`、且 `features` 图层可见（未通过 `setLayerVisible("features", false)` 隐藏）、且未命中任何座位与实体时，按绘制逆序做轻量旋转矩形（OBB）点内测试；不抢占座位/实体命中。
- 对 `edgeOnly: true` 的边界框要素仅命中边缘容差带，内部镂空区域可穿透至下层要素。
- `hitTest()` 返回结构同步扩展可选 `featureId` 与 `featureRole`；`destroy()` 会自动清理监听集合。

### 统一输入

`createSceneViewer` 挂载时自动绑定画布。用 `viewer.onInteraction(type, listener)` 订阅，每次订阅返回取消函数。事件提供 type、source、画布内 CSS 像素 x/y 与可选 target。hover 每帧最多查询一次，目标变化时通知。离开或失焦时清除提示。contextMenu 仅在订阅时接管菜单。longPress 默认 500 ms，可用 input.longPressMs 修改，触发后抬起不再点选。拖动阈值沿用 gesture。参见[长按与拾取顺序](./state-machines#input)。

订阅 focus 后画布进入 Tab 顺序，宿主负责画焦点。首个方向键从视口中心开始，之后按方向移动。可用 input.focusable 过滤业务不可选对象。Enter 或空格确认，Escape 清除。视口变化会清除焦点。activate 用于观察输入来源，业务选择统一放在 onPickTarget，避免重复执行。原有 onPick 仍用于指针点座。doubleClick 沿用浏览器顺序，前两次轻点仍分别派发。input.enabled 返回 false 时禁用场景输入，镜头控制独立。

### 世界图层与自定义绘制

[世界与屏幕自绘层](./label-design)覆盖 Viewer 和编辑器。2D 查看器的世界层按 underlay、grid、room、features、venue、routes、custom、overlays 从后往前绘制，屏幕标记始终在世界层上方。venue 包含概览、细节和选中反馈，不能单独隐藏。文档内实体继续按自身图层的 zIndex 排序。grid 配置控制网格生成，layers.grid 控制该层是否展示。

```ts
const aisles = viewer.registerLayer("aisles", {
  before: "venue",
  draw(container, frame) {
    // 容器随相机变换。复用已有节点，按楼层更新内容。
    container.alpha = frame.floorId === "main" ? 1 : 0.5;
  },
});
viewer.setLayerVisible("routes", false);
aisles.invalidate();
```

可在挂载前或挂载后注册。同一插入点按注册顺序绘制，世界层默认插在 overlays 前。用 `viewer.layerOrder()` 检查顺序。世界层采用绘图单位，米制坐标需除以 metersPerUnit。通过返回的 container 持有 Pixi 子节点，draw 仅在初次绘制、视口变化、重新显示、上下文恢复或调用该图层 invalidate 时触发。业务数据变化后主动调用 invalidate。注销时调用 `aisles.dispose()`，查看器销毁时自动清理子节点，外部纹理由宿主管理。自定义图层不拦截命中。交互标记请使用 setMarkers。

场景预设的 layers 和 patchAppearance 支持控制内置辅助层的显隐。隐藏 overlays 会同步隐藏 projectLabels 中的座位覆盖标签，保留逻辑记录。局部视口按世界瓦片查询，静止期间只重绘变动瓦片。隐藏图层不会自动释放所有资源，需要移除底图资源时传入空的图片集合。

## 画布缓存预算

查看器和二维编辑器在创建时接受 `cacheBudget`。场景预设、基础配置与实例参数逐字段合并。每个实例独立限额，以下是允许的最大值，也是省略时的默认值。

| 字段 | 紧凑模式 | 质量模式和编辑器 |
| --- | --- | --- |
| overviewBytes | 1024² × 4 | 3072² × 4 |
| rowBytes | 12 MiB | 24 MiB |
| stampBytes | 2 MiB | 0 |

字节数取非负安全整数。概览至少 262144 字节，按可容纳的最大正方形整数边长向下取整。行纹理不足时回到矢量绘制，静态图章不足时回到普通重绘，两者均可设为零。降低预算可能降低概览清晰度或增加绘制耗时。

`releaseInactive` 默认关闭。打开后切换概览与细节时释放非活动缓存，查看器跳过 `prepareOverview()` 预热。可用 `trimCaches()` 主动清理，编辑器会在下次绘制重建当前需要的资源。

`textureBudget().limits` 返回生效限额，`overviewBytes`、`rowBytes`、`staticCanvasBytes` 分别报告当前 RGBA8 像素估算。查看器的 `textureWarningBytes` 仍只对概览与行纹理之和告警。这些限额不覆盖主画布、底图、文字、空间索引、驱动副本或整个应用内存。

## 影院与演出选座增强

针对电影票/演出移动端选座场景，SDK 提供了一套**零 UI 硬编码、全回调配置化**的底层能力组合：

### 1. 平滑缓动聚焦与底部浮层避让

`fit(options?)`、`focusSeat(id, options?)`、`focusSeats` 与 `focusBounds` 统一支持 `bottomInset`（避让底部选座卡片）、`durationMs`（对数缩放平滑补间）、自定义 `easing` 曲线以及 `onComplete` / `onCancel` 回调：

```ts
viewer.fit({ bottomInset: 140, padding: 16, durationMs: 240 });

// 在业务校验通过后，平滑放大并避开底部购票卡片
viewer.focusSeat(seatId, {
  minScale: 2,
  bottomInset: 140,
  durationMs: 260,
  easing: (t) => 1 - Math.pow(1 - t, 3),
});
```

### 2. 小厅防误触锁死 / 超屏解锁策略

利用 `getViewportMetrics()` 与运行时 `setCameraOptions()`，宿主可在适配完成后判断内容是否完整落入可用视口，自由决定是否锁定拖拽与手动缩放（含移动端双指捏合 `touchPinch`）：

```ts
function syncCameraLock() {
  const m = viewer.getViewportMetrics({ bottomInset: 140, padding: 16 });
  const interactive = m.overflows || m.scale > m.baseScale * 1.02;
  viewer.setCameraOptions({ pan: interactive, zoom: interactive });
}
```

### 3. 任意位置排号投影与跨后端动态图标

- **`viewer.projectRowRail(opts?)`**：返回每一可见排的 `{ rowLabel, screenX, screenY, minScreenX, maxScreenX, height, seatCount, entityIds, worldCenter, floorId }`，并支持 `filter`、`formatRowLabel` 与 `seatPitchMeters` 定制，宿主可自由在左侧、右侧或排首尾贴边渲染排号栏。
- **`SeatOverlay.icon`**：在 `setSeatOverlays` / `patchSeatOverlays` 中支持 `{ url, size, shape, offset }`（内置跨 WebGL / WebGPU / Canvas 2D 的 `OverlayIconCache` 去重纹理加载），适合渲染演员头像或联名角标；如需复杂 CSS/Lottie 动画，可继续结合 `projectMarkers()` + HTML 叠层。
- **多后端降级与 3D 边界**：`createSceneSync` / `createSeatOverlaySync` 已同步从 `@itagan/venue-engine/scene` 导出，H5 可按需懒加载 `@itagan/venue-engine/profiles`；3D 包 `@itagan/venue-three` 当前维持 Three.js WebGL 渲染。

### 概览一致性与恢复

概览纹理采用适合读回的 Canvas2D 上下文，减少局部裁剪与全量绘制之间的抗锯齿差异。渲染器仍使用所选图形后端。compact 与 high-density 的概览、行、印章上限分别为 4、12、2 MiB，可通过 cacheBudget 继续下调。它们不包含浏览器和驱动的所有分配。低内存时先 trimCaches，切回总览前可调用 prepareOverview。上下文丢失时暂停交互，恢复后核对选中态。无法恢复时由宿主重新挂载并重放完整视觉快照，持续失败时切换列表。

## 平移、缩放与长按

以下设置用于 createSceneViewer 和 createPixiViewer。高密度 H5 需要显示座号时可使用以下配置。

```ts
const options = {
  lod: {
    deferDetailDuringTransition: true,
    seatLabelPolicy: "settle",
    // 以下是 settle 默认值，可只覆盖其中一项
    hideSeatLabelsDuring: { pan: false, zoom: false, transition: false },
    detailLabelMinScale: 1.65,
  },
} as const
```

- `deferDetailDuringTransition` 默认为 true。已经显示概览时，定位、适屏动画和连续手势复用概览纹理。动画完成或手势变化停止约 100 ms 后按当前视口构建详情。放大途中纹理可能暂时模糊。需要在过渡中显示详情的应用可以设为 false。
- `seatLabelPolicy` 默认 auto，按倍率决定普通座号。settle 在平移、缩放与相机动画中保持已经绘制的座号。缩放和动画期间，新分块的座号延后至停稳后分批生成。座号始终遵守 detailLabelMinScale。never 一直隐藏普通座号。独立标记与覆盖层不受此选项控制。
- `hideSeatLabelsDuring` 可按动作覆盖 auto 或 settle 的隐藏策略，配置层按字段合并。pan 控制平移，zoom 控制倍率变化，transition 控制定位与适屏动画。设置为 false 仍受概览模式、never 和显示倍率限制。
- 原生按下或滚轮会中断定位或适屏动画。应用使用 onCancel 结束自己的动画状态。长按监听器可调用 focusSeat，松开后不会追加一次选座。
- 5,000 席以上的全景仍建议先选看台再进入分区。停稳后的详情绘制、低端设备和低倍率结束时的大视口仍可能出现慢帧。支持分帧构建，实际帧率取决于设备和内容。

## 详情恢复与座位标记

连续调用 `scale()`、`panBy()`、滚轮及手势缩放期间，Viewer 复用已有座位分块的纹理精度，最多额外保留 64 个离开可见范围的分块，仍受行纹理预算约束。最后一次输入约 100 ms 后清理并分帧调整精度。启用 `settle` 时，内置分块的普通座号与底图独立缓存。停稳后优先显示已有数字，下一帧起分批调整底图精度。只改变纹理精度时复用座号，选择、状态和主题变化仍会使相应缓存失效。运动结束后分批释放视口外分块，有座号时每帧最多清理 2 个，无座号时最多 8 个，超过 64 个的部分立即回收。单指拖动、鼠标拖动、`panBy()` 和同一渲染帧内倍率不变的双指平移会保持座号。捏合后转为单指平移时，满足显示条件的已有座号随平移恢复。新进入视口的分块仍需绘制。自定义座位或选中态绘制仍通过原钩子处理。

从概览经过动画或连续手势转到详情时，启用 `deferDetailDuringTransition` 的 compact Viewer 即使只有 6 个或更少候选分块也会分批绘制，其他模式在超过 6 块时分批绘制，冷启动优先视口中心。构建期间概览保留在底层。每批采用下文的 CPU 软预算，至少处理一项，冷启动首批只绘制距视口中心最近的一项。后续根据连续绘制帧的间隔调整批量，超过 22 ms 时减半，至多 18 ms 时逐步增加。有座号时最多 5 项，否则最多 14 项。间隔超过 100 ms 或恢复结束时重置预算。compact 与 settle 同时启用时，符合尺寸和缓存限制的内置直排可将排号绘入座位纹理，普通座号仍独立显示。单项、GPU 上传和宿主绘制钩子可能超出预算。相机的 `onComplete` 表示定位结束，完整详情可能晚几帧出现。交互命中使用当前场景几何。万席及以上 compact 场馆使用 settle 时，直接缩放从已有缓存跨入座号详情也可能分帧恢复。需要在运动中同步构建详情时可禁用该选项。

- `markers.seatPlacement` 默认 `auto`。无显式偏移的座位标记优先放在上方，冲突时在本座中心显示紧凑徽标。空间不足会按优先级隐藏。密集场馆建议使用 `compact` 直接居中。原有上下堆叠用 `stack`。外部 DOM 必须使用投影返回的中心、宽高，避免硬编码偏移量。极低倍率时紧凑徽标可能跨座。pickMarker 仅返回徽标盒命中，业务分发应使用 pickTarget 或 onPickTarget，几何命中其他座位时优先该座位。
- 普通座号对三位或六位十六进制填色自动选择深浅文字。透明叠加或特殊底图可用 `theme.seat.labelColor` 指定固定颜色。自绘座位自行控制文字。

## 中心座号恢复

停稳且达到显示倍率后，Viewer 用实际座位坐标确定首个分块，避免旋转或弧形排座的重叠包围盒选错。后续从视口中心向外补绘，提交帧时保持场馆文档的原有层顺序。已有底图需要补座号时，停稳首帧优先生成数字。后续帧可在同一批次补齐座号和纹理精度。

冷启动首帧仍只构建一个分块。后续最多每帧处理 5 个带座号的分块，已有底图的恢复也根据连续帧间隔调整批量。低于座号显示倍率时仍隐藏数字。可运行 `CENTER_ONLY=1 CENTER_ROUNDS=6 node tests/viewer-transition.mjs`，对比 2,000 席旋转排座在 1.64×、1.65× 和 1.70× 时的中心首显与视口补齐。设置 `VENUE_DIST` 可用同一个脚本跑已有 SDK 构建。设置 `CENTER_WARM_FROM=0.99` 可让已有底图用例同时跨过纹理精度档位。

## 渲染诊断

调用 `createSceneViewer(doc, { diagnostics: true })` 或在 `createPixiViewer` 顶层传入同一选项。读取 `viewer.getRenderDiagnostics()` 可取得最近一帧的只读快照，读取时无需重绘。默认关闭，首帧完成前和销毁后返回 `undefined`。

| 字段 | 用途 |
|---|---|
| `detailMode` | `overview` 使用概览图，`rowRaster` 使用行纹理，`vector` 使用矢量路径或没有座位详情，`mixed` 表示当前组合了多条路径。 |
| `seatLabels` | 当前座号策略为 `hidden`、部分座号等待绘制的 `deferred` 或 `visible`。自定义渲染钩子仍可决定实际绘制内容。 |
| `rowRasterChunks`、`vectorChunks` | 当前视口和预绘范围内已挂载的座位分块数。 |
| `paintedChunks`、`pendingChunks` | 此帧重绘过、因预算留待后续绘制的座位分块数。已经复用的分块不会记为重绘。 |
| `cpuFrameMs`、`cpuDetailMs` | 分别记录 CPU 帧处理时间和概览及详情更新的 CPU 时间。没有几何或可见范围更新时，详情时间为零。 |
| `rowTextureBytes`、`rowTextureLimitBytes` | 分别为行纹理内存估算和配置上限。结合模式可判断零占用来自概览、矢量路径、禁用行缓存或暂无行分块。 |
| `rowCacheSkippedReasons` | 各种回退原因对应的可见矢量座位分块数。仅概览时为空，复用已绘制的分块时保留其原因。 |
| `rowTextureWrites`、`rowTextureWritePixels` | 本帧新建或更新的行纹理源数量及其完整像素面积。仅复用已有行纹理时为零。 |

CPU 计时覆盖向渲染器提交命令的工作。行纹理字节是缓存占用估算。行纹理源写入量可用于比较连续缩放或状态更新的压力。它不表示实际传输字节或 GPU 上传耗时，也不包含概览、图标与字体纹理。


用相邻 `requestAnimationFrame` 时间戳计算帧间隔，分别记录中位数、P95、P99 和超过 50 ms 的次数。回调读到的快照可能来自上一帧。动画结束后分别记录首次观测到 `seatLabels === "visible"`、`pendingChunks === 0` 和 `onSettle`，轮询可能晚于事件。中心座号是否已绘出应另用截图或绘制时同步读回核对，避免读回阻塞计时。

### 详情绘制与缓存排查

`createSceneViewer` 和 `createPixiViewer` 均可设置 `lod.chunkPaintBudgetMs`。通常默认 4 ms。文档达到 10000 席、使用 compact 和显式 `seatLabelPolicy: "settle"` 时从 2 ms 开始，直排默认每段至多 13 席。连续两次详情绘制起点间隔都在 14～18 ms 内时，软预算升至 3.5 ms。间隔离开该范围、切出详情或开始新一轮恢复时回到 2 ms。显式传入的正数预算和 `chunkSize` 分别优先。它限制渐进恢复时每帧用于构建详情的 CPU 时间，至少允许一个分块开始绘制。已经开始的绘制不会被打断，GPU 上传和整帧耗时可能更长。首帧仍优先恢复中心区域，后续帧仍受动态分块上限约束。

compact + settle 将视口边缘的分块查询步长缩至 48 CSS 像素，仍为文字保留外边距。由概览动画进入详情时，默认数字样式可在动画期间准备共享字形，减少首次显示时的集中开销。自定义字体、文字格式化及自绘座位不执行这一步。评估时同时采样运动与恢复阶段的 `cpuFrameMs`，并检查连续横移时的纹理写入。

先看 `detailMode`。如果处于详情模式而 `rowTextureBytes` 为零，按 `rowCacheSkippedReasons` 的计数定位原因。未出现的键视为零，单个分块只记录一个原因。

| 原因 | 含义 |
|---|---|
| `disabled`、`budget` | 行纹理预算为零，或剩余空间不足 |
| `scale`、`dimensions` | 纹理密度或画布尺寸超限 |
| `geometry`、`labels` | 未分块的几何或需矢量绘制的排号、区块文字 |
| `selection`、`custom` | 选中态或自定义绘制需要矢量路径 |
| `canvas`、`vector` | 浏览器缺少所需绘制能力，或继续复用已有矢量节点 |

从 `/profiles` 可以直接导入 `ProjectedRowRailItem`、`ProjectRowRailOptions`、`ViewerRenderDiagnostics`、`RowCacheSkipReason` 和 `ViewerLodOptions`。诊断默认关闭，使用 `diagnostics: true` 开启。

### 围绕当前视口中心调整到指定倍率

挂载完成并等待定位动画结束后，用绝对倍率计算相对缩放系数。连续调用时保留同一个查看器和当前中心，无需在两次调整之间执行 `fit()`。

```ts
const targetScale = 1.4;
const current = viewer.getViewportMetrics().scale;
viewer.scale(targetScale / current);
const actualScale = viewer.getViewportMetrics().scale;
```

`focusSeat` 的 `minScale` 是下限。传入 `targetScale` 或 `maxScale` 会被忽略。开启 `diagnostics: true` 后，同一 Viewer 对这两类误参合计最多提示一次。`viewer.scale(k)` 立即调整相机，受相机上下限约束。以 `actualScale` 核实结果，避免使用四舍五入的 `zoom` 百分比计算。相机变化后座号可能仍在分帧恢复，检查像素时应在渲染后的 `onViewportChange` 回调内读取，并核对中心命中和待绘分块。

## 画布内自动排号与外部排号条

```ts
const viewer = createSceneViewer(doc, {
  lod: { showRowLabels: true, seatLabelPolicy: "settle" },
  theme: { rowLabelColor: "#536c70" },
});

// 挂载后，在视口变化时重新读取。宿主决定排号条的布局与样式。
const left = viewer.projectRowRail({ anchor: "viewport-left" });
const right = viewer.projectRowRail({ anchor: "viewport-right" });
const custom = viewer.projectRowRail({ anchor: { screenX: 36 } });
viewer.patchAppearance({ theme: { rowLabelColor: "#c3d4df" } });
```

- `lod.showRowLabels` 是创建时配置。默认沿用区块显隐和拼接去重规则。设为 false 仅隐藏自动排号，保留显式自定义文字、座号、无障碍信息、命中与外部投影。仅需外部排号条时可关闭画布内排号。
- `theme.rowLabelColor` 默认为 `#536c70`，对矢量和行纹理都生效。座位数字颜色单独使用 `theme.seat.labelColor`。
- `projectRowRail()` 默认 `row-center`。另三种锚点在同一排中选择中心位于视口内、横坐标最接近目标的座位。左右边缘为 0 和画布宽度，自定义 `screenX` 是相对画布左侧的 CSS 像素，无需乘 DPR。距离相同取输入顺序靠前的座位。无可见中心的排不返回，非有限自定义坐标抛出 INVALID_ARGUMENT。
- `screenX` 和 `screenY` 表示选定锚点，按锚点 Y 排序。`worldCenter`、横向范围和席数仍对应过滤后的整排。同名排默认合并，使用 `entityId`、`filter` 或 `formatRowLabel` 自定义分组。平移缩放后应重新投影，宿主仍可将排号条固定在任意 CSS 位置。

### 排号能力的入口差异

| 入口 | 自动排号开关 | 排号颜色 | 外部排号投影 | 释放 |
| --- | --- | --- | --- | --- |
| createSceneViewer | 创建时 lod.showRowLabels | theme.rowLabelColor，可用 patchAppearance 更新 | projectRowRail | destroy |
| createPixiViewer | 创建时 lod.showRowLabels | theme.rowLabelColor，可用 setTheme 更新 | projectRowRail | destroy |
| VenueEditor | 创建时 lod.showRowLabels | theme.rowLabelColor，可用 setTheme 更新 | 无 | destroy |
| mountObjectEditor | 无独立开关 | 创建时 theme.rowLabelColor | 无 | destroy |
| mountThreeVenue | 不绘制二维排号 | 不适用 | 无 | dispose |

编辑器预览与正式图层使用相同的开关。切换到三维时由宿主隐藏二维排号条，返回二维后按当前视口重新投影。

默认排号首次查询时按楼层与可选实体建立索引，只保留最近一次选择。平移和缩放时重新计算屏幕锚点和相邻实体净空。传入 `filter` 或 `formatRowLabel` 时每次重新分组，以读取回调中的最新状态。

调用 `viewer.projectRowRail({ anchor: "viewport-left", minGapPx: 4 })`。传入非负有限值后，按屏幕 Y 从上到下保留与前一个胶囊至少相隔指定距离的排号，跳过完全离屏和重叠的项。单位为 CSS px，`0` 表示只禁止重叠。保留项的锚点、尺寸与世界坐标沿用原投影，同一 Y 坐标按原投影顺序决定先后。省略 `minGapPx` 时继续返回全部投影。左右分栏可分别调用。

### 订阅渲染收敛

可在 `createSceneViewer` 和 `createPixiViewer` 实例上调用 `viewer.onSettle(listener)`，返回取消订阅的函数。订阅可在挂载前注册。Viewer 成功提交空闲的一帧且没有待执行的重绘时通知一次。动画替换、手势停稳和分帧补绘都沿用 Viewer 的现有调度。订阅本身不触发重绘，销毁时清理订阅。

事件表明 CPU 侧当前帧已完成提交。GPU 实际显示、像素读回和尚未加载的异步资源可由宿主单独观察。当前帧若仍处在概览级别，只要该级别的绘制已经完成，也会通知。需要帧数据时，可按原有方式启用诊断并在回调中读取 `getRenderDiagnostics()`。事件在诊断关闭时也可用。

### 查询范围内的座位

调用 `viewer.querySeatIdsInBounds(bounds, options?)`。范围使用现有 `ViewerBounds` 的 `minX`、`minZ`、`maxX`、`maxZ`，单位为世界米制，包含边缘，也允许传入反向角点。默认查询当前楼层与可拾取座位，可用 `floorId` 指定楼层，或使用 `pickableOnly: false` 包含当前投影里不可拾取的座位。隐藏图层不会加入查询。结果为投影遍历顺序的座位 ID，查询和框选共用预筛。未挂载时即可查询，销毁后返回空数组。无效坐标与未知楼层分别报告 `INVALID_ARGUMENT` 和 `UNKNOWN_FLOOR`。

文档的楼层、类别、分组及结构过滤继续使用根入口的 `querySeats(document, filter)` 与 `querySeatIds(document, filter)`。这两个函数可在没有 Viewer 的环境使用。

### 自定义图层的坐标和线宽

SDK 为世界层 `registerLayer` 的 `draw(layer, frame)` 提供 `frame.metersPerUnit`、`frame.toDraw(xMeters, zMeters)` 和 `frame.worldStrokeWidth(cssPixels)`。坐标换算结果可以直接交给图层容器。线宽按当前相机倍率换算，画布分辨率由渲染器独立处理。图层仍由宿主决定绘制内容，Viewer 管理图层容器的生命周期。

### 查询局部座距

可通过 `createSceneViewer` 或 `createPixiViewer` 实例调用 `viewer.getSeatPitchMeters(seatId)`。结果是座位与同一区块、同行相邻列之间较短的水平距离，单位为米。过道、缺列和重复列号会断开相邻关系。孤座、未知 ID 和已销毁的查看器返回 `undefined`。可以在挂载前查询，也可以查询文档中的其他楼层。查看器基于创建时的几何快照，几何更换后查询新实例。

该查询与 `lod.seatLabelPitch` 使用同一套规则。未启用座距显隐时，查询按区块延迟计算并缓存。宿主可将它作为点击放大的输入，再结合自己的可读性和交互策略决定倍率。横向座距和纵向排距是独立量，`projectRowRail({ seatPitchMeters })` 仍由宿主按排号条布局传入排距基准。

如需整场统计，可从 `@itagan/venue-engine` 导入纯函数 `getSeatPitchStats(document, { floorId, entityId })`。两个过滤条件均可省略。结果为 `{ min, median, sampleCount }`，距离单位为米，无样本时返回 `undefined`。按实体和排（依次取 `rowIndex`、`autoRow`、`rowLabel`）统计相邻列座位中心在 XZ 平面上的距离，排除重复列、缺列、过道及无效距离。按样本加权，建议文档更新时计算一次，避免逐帧排序。

### 紧凑模式标题清晰度

`profile: "compact"` 默认把画布限制在 1×。DPR 2 或 3 的设备可显式传 `maxResolution: 2`，实际分辨率受设备 DPR 限制。相同 CSS 尺寸从 1× 升到 2×，画布像素数变为四倍。可用 1 到 4 的数值设置上限。

独立 `title` 在适配宽度前测量。宽不超过 160、高不超过 28 绘图单位的标题，低倍率下 compact 从 3× 起，其他模式从 2× 起。按相机倍率与实际画布分辨率的乘积分档升到 4、6、8、12×。宽超过 80 时最高 6×，超出 160×28 保留 2×。运动中复用已有分档，停稳后更新可见文字。以 80×28、12× 为例，采样区域约 32 万像素，实际纹理还会受字体和对齐影响。独立文字不计入行缓存 `rowBytes`，请另行关注同时可见的标题数量。

### 座号恢复诊断

compact 内置独立座号在中心优先恢复时按每批约 80 席控制新增工作量。已有缓存不计入，首块即使超过预算也会完整处理。自定义绘制或显式大块可能增加峰值。开启 `diagnostics` 后，结合 `paintedSeats`、`paintedChunks`、`pendingChunks`、`rowTextureWrites`、`cpuFrameMs` 和 `rowTextureBytes` 判断瓶颈。更小的块可能从矢量回退转为使用行缓存，降低重复绘制的 CPU 峰值，同时可能增加纹理占用或恢复帧数。纹理字节数只估算 SDK 缓存，最终帧时和 GPU 内存需在目标设备测量。

## 自绘桌名与文字清晰度

宿主通过世界坐标图层绘制桌名时，可设置 `theme: { showTableLabels: false }` 关闭内置桌名。默认保留桌名，桌形和座号独立显示。紧凑模式的短桌名沿用标题精度策略。长文本仍受可用宽度和纹理预算限制。

紧凑模式下符合缓存条件的标准直排会减少上下透明留白。复杂排标和备注保留原有留白。数字预热时机保持不变。需要调整排标距离时使用 `theme.text.rowLabel.offset`。
