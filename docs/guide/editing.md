# 二维场馆设计器开发指南

SDK 提供三种层级的二维编辑入口，按宿主对历史记录和业务状态的掌控程度选择：

| 入口 | 模块 | 历史与确认态归属 | 适用场景 |
|---|---|---|---|
| `VenueEditor` | `@itagan/venue-engine/editor` | SDK 内部持有（`Plan`） | 单人离线场馆设计器、快速原型、导入导出 `Plan` |
| `mountObjectEditor` | `@itagan/venue-engine/objects` | **宿主完全掌控**（受控意图） | 多端协作、会场编排、服务端修订裁决、与 3D 协同 |
| `createEditor` / `createScene` | `@itagan/venue-engine/core`、`./editor` | 纯无界面状态机（Node 可用） | 自定义渲染宿主、服务端批量脚本、单元测试 |

## 方案 A：离线设计器（`VenueEditor`）

`VenueEditor` 开箱自带画布交互、工具切换、属性编辑与撤销/重做栈。

<<< ../../examples/docs/edit.ts

### 关键生命周期与导出

- 构造后必须等待 `await editor.ready` 再调用导出或销毁方法。
- `editor.exportPlan()` 返回参数化源图 `Plan`（供再次编辑保存）。
- `editor.exportDocument()` 返回投影后的 `VenueDocument`（供查看器或发布快照使用）。
- `editor.undo()` / `editor.redo()` 操作内置历史栈。
- 卸载时调用 `editor.destroy()`。

## 方案 B：受控对象编辑器（`mountObjectEditor`）

在会议会场等业务草稿由宿主统一管理的场景中，使用 `mountObjectEditor`。编辑器只负责绘制、手势拖动、旋转、框选和吸附预览；手势结束时通过 `commit(intent)` 抛出增量意图，绝不直接篡改 `snapshot.document`。

```ts
import { mountObjectEditor } from "@itagan/venue-engine/objects";

const editor = await mountObjectEditor(host, {
  document: doc,
  geometryRevision: 1,
  draftId: "draft-1",
  revision: 1,
  selection: [],
  locked: ["stage-1"],
}, {
  enabled: () => true,
  snap: () => true,
  select: (ids) => hostStore.setSelection(ids),
  commit: (intent) => {
    // intent: { draftId, revision, ids, dx, dz, degrees }
    hostStore.applyIntent(intent);
  },
  onProject: () => {},
  onRender: (durationMs, dragging) => {},
});
```

### 重要性能约定：`geometryRevision`

- 当只有 `selection` 或 `locked` 变化时，保持 `geometryRevision` 不变，`update(next)` 会**跳过几何重投影**，只刷新高亮与锁定样式。
- 一旦几何、标签或展示比例发生任何变化，必须递增 `geometryRevision`；同文档同修订必须保证几何内容完全一致。
- 传入新快照会立即中止当前未完成的手势拖动。

### 只读预览层与冲突标记投影

- **`setPreviewShapes(items: readonly ObjectPreviewShape[])`**：在实体层之上、选中手柄层之下绘制只读不可拾取的米制幽灵轮廓（`rect` / `circle` / `polygon`，支持 `floorId` / `fill` / `stroke` / `dash`）；传 `[]` 清空，不修改 `snapshot` 与撤销历史。注意：与当前楼层不匹配的 `shape.floorId` 会被**静默跳过**（不抛错）。
- **`setMarkers(items)` / `patchMarkers(changes)` / `projectMarkers()` + `options.markers`**：维护独立 ID 空间的标记存储，文档更新时自动清理失效的 `entity` / `seat` 锚点，不进入命令历史。注意：`point.floorId` 必须存在于 `doc.floors` 中，否则抛出 `VenueError("INVALID_ARGUMENT")`。
- **`onViewChange`**：初始化挂载完成后，仅在 `(floorId, scale, x, y)` 实际变化时触发（平移、缩放、`fit`、切楼层），适合直接调用 `editor.projectMarkers()` 同步外部 DOM 浮标，无需再借用 `onRender`。
- **`ProjectedMarker` 坐标与字体**：`x` / `y` 为标签盒**中心点**坐标（CSS 像素，DOM 定位需配合 `transform: translate(-50%, -50%)`）；可通过 `options.markers.font` 指定与宿主 CSS 一致的测量字体（默认 `"600 12px system-ui, sans-serif"`）。

### 细粒度视口控制原语

`mountObjectEditor` 返回句柄现提供与 `createPixiViewer` 对称的底层视口原语（导出类型 `ObjectEditorViewportState`、`FocusEntityOptions`、`ViewerBounds`）：

- `focusBounds(bounds, options?)`：复用 `computeFocusFrame` 将世界米制包围盒居中缩放至视口内。
- `focusEntity(entityId, options?)`：按当前楼层实体包围盒聚焦；实体不存在或不在当前楼层时抛出 `VenueError("UNKNOWN_ENTITY", ...)`。
- `scale(factor)`：绕视口中心缩放，遵循 `[0.005, 10]` 上下限；非法值（`<= 0` 或非有限数）静默忽略。
- `getViewport()` / `setViewport(state)`：读写当前相机 `{ scale, center: { x, z } }`（世界米制，返回独立副本），供宿主自行实现视口快照保存/恢复。

上述写操作均会先校验实例活性（已销毁抛 `DISPOSED`）、取消进行中的拖拽/键盘微调，并触发重绘与 `onViewChange`（`projectMarkers()` 同步读取最新相机）。容器 `ResizeObserver` 仅在当前处于适屏态（相对 `baseScale` 误差 `< 5%`）时自动 `fit()`，避免窗口细微抖动冲掉宿主刚恢复的视口。

## 方案 C：无画布编辑核心（`createEditor`）

```ts
import { createEditor, validate } from "@itagan/venue-engine/core";

const core = createEditor(plan);
const issues = validate(core.plan.value);
```

`createEditor` 不依赖 DOM 或 PixiJS，适合在 Node 单元测试中验证拆排、合排、编号冲突和历史栈恢复。搭配 `./editor` 导出的 `createScene(core)`（含 `moveCenter(x, y)`）可构建自定义外壳与鸟瞰小地图。

### 编辑事务与结构化变更集

`createEditor`（`./core`）与 `VenueEditor`（`./editor`）支持显式编辑事务与结构化变更集，适合高频拖动预览、属性滑块联动与局部增量响应：

```ts
import { createEditor } from "@itagan/venue-engine/core";

const core = createEditor(plan);
core.on("change", (change) => {
  // change?: EditorChangeSet -> { kind, source, areaIds, blockIds, label? }
  // kind: "pose" | "style" | "geometry" | "structure" | "area" | "meta" | "reset"
  // source: "commit" | "preview" | "cancel" | "undo" | "redo" | "open"
  console.log(change?.kind, change?.source, change?.blockIds);
});

const tx = core.beginTransaction("adjust-position");
tx.preview(() => {
  core.area.value.blocks[0].x += 12;
});
// 提交后折叠为单条历史记录；若无改动则返回 undefined；调用 tx.cancel() 无损回滚
const committed = tx.commit();
```

- **事务互斥约束**：同一时刻只允许存在一笔活跃事务；活跃期间重复调用 `beginTransaction`、`edit`、`commit`、`undo` 或 `redo` 会抛出 `VenueError("CONFLICT")`；调用 `open(nextPlan)` 会立即使旧事务失效（`tx.active === false`）。
- **引用复用与零序列化缓存**：`undo` / `redo` / `cancel` 通过 `reconcilePlanBlocks` 对未改动分块复用原 `Block` 引用，配合 `createGeometryCache` O(1) 标量/引用比对避免 5k/10k 场馆撤销重建雪崩；纯函数 `diffPlanChanges` 与 `reconcilePlanBlocks` 均从 `./core` 与 `./editor` 导出。

## 席位布局与拆合排（`./layout`）

常用排块生成与改排函数（来自 `@itagan/venue-engine/layout`）：

- `block(kind, name, x, y, band, opts?)`：创建直排、弧形、扇形、椭圆排块、舞台、站区或文本对象。
- `seats(block)`：根据排块参数计算座位列表。
- `splitRows(block, at)`：拆分排块并保留已有 `seatId`。
- `mergeGrids(a, b)` / `mergeCurved(a, b)`：合并直排或弧形排块。
- `placeFan` / `buildStands`：生成扇形与体育馆看台。

> 改排前务必保留源图，并在投影后调用 `diffVenueDocuments(before, after, { protectedSeatIds })` 检查 `diff.conflicts` 是否存在被售票或分配引用的席位。

## 交叉引用

- [命令系统、撤销重做及历史记录](./commands)
- [自定义对象与组件开发指南](./custom-objects)
- [逐入口 API 声明：./editor](/reference/editor)、[./objects](/reference/objects)、[./core](/reference/core)、[./layout](/reference/layout)

### 共享编辑输入

从 `@itagan/venue-engine/interaction` 导入纯函数。宿主先检查弹窗、焦点与业务权限，再调用 `resolveEditorShortcut(event)` 解析 cancel、save、selectAll、duplicate、delete、undo 或 redo。输入法合成和已经处理的事件不会产生命令。活跃拖动中的撤销、重做用于取消预览，松手不提交。无手势时由宿主处理历史。

`nudgeDelta(key, fast, ticks, fastStep)` 按按下时的原位计算总位移，普通步长为快速步长的十分之一。会场默认快步为 1 米，演出设计器传 10 个绘图单位。二维返回值的 y 对应会场平面 z。

拖动开始后按住 Shift 约束主轴，相同距离优先水平。调用 `constrainDrag(dx, dy, lock)` 后只在返回的 axis 上吸附，避免垂直方向漂移。objectGesture 返回的采样函数接受第三个可选参数 lockAxis。框选和旋转保留原有规则。演出设计器的防碰撞检查仍在放置时执行。

## 扩展指针工具

`VenueEditor`、`createScene` 和 `mountObjectEditor` 共用 `toolkit`。内置工具由原有编辑器命令或宿主的 `tools()` 选择。扩展工具通过独立 ID 临时接管主键手势。建议用业务前缀避免与内置名称混淆。

```ts
const remove = editor.toolkit.register("room.probe", {
  end({ x, z }) {
    console.log(x, z)
    editor.toolkit.sync()
  },
})
editor.toolkit.activate("room.probe")
// 页面不再需要该工具时调用 remove()
```

进入时触发 `enter`。一次手势从 `start` 开始，经过零或多次 `move`，以 `end` 或 `cancel` 结束。坐标为楼层平面上的米，另含指针 ID、类型与修饰键。宿主在 `end` 校验权限、提交命令并管理历史。取消时应移除自己的预览。失焦、丢失捕获或手势中按 Esc、撤销、重做会取消预览。切换时调用 `leave`，注销或销毁时调用 `dispose`。

`toolkit.current` 和画布的 `data-venue-tool` 表示当前工具，`toolkit.busy` 仅表示扩展手势正在进行。`toolkit.cancel()` 保留当前工具，`toolkit.sync()` 取消并返回内置工具。演出编辑器选择工具自动同步，会务宿主在切换绘制、测距等模式时调用同步方法。

## 创建与边界外观（0.50 开发中）

```ts
import { createEditor, createScene } from "@itagan/venue-engine/editor";

const editor = createEditor(plan, {
  blockDefaults: { rows: { rows: 4, cols: 10 }, stage: { w: 180, h: 48 } },
});
const scene = createScene(editor, {
  theme: {
    boundaryStyle: (id, objectType, entityColor) =>
      objectType === "guide"
        ? { strokeColor: entityColor, strokeWidth: 2.6, strokeAlpha: 0.96 }
        : undefined,
  },
});
```

VenueEditor 也接收 blockDefaults。make 生成独立草稿，仍由 SDK 分配身份和位置。行列必须是正整数，单块交互生成上限 15,000 席。其他类型支持正有限宽高，单位为 Plan 绘图单位。非法配置在创建对应类型时抛出 INVALID_ARGUMENT。拖动定尺寸及显式工具参数仍可覆盖初值。add 校验整图身份和输入后执行避让，拒绝重复 ID。

从 0.51.0 开发版起，上例只为引导区改描边，保留原来的填充和名称颜色。`color` 继续同时决定填充、名称与默认描边色，`strokeColor` 单独覆盖描边色，`strokeAlpha` 范围 0 到 1，缺省或越界回退到 1。外环和孔洞使用同一描边。概览与细节都应用此配置。迁移旧叠加层时，比较价位填充、描边、禁用席主题刷新和缩放效果，再移除重复绘制。

boundaryStyle 只接收标量。返回 undefined 保留原矢量样式和概览省略行为。返回样式时概览也显示该边界。颜色默认取原样式色，填充透明度为 0 到 1，描边宽度为 0 到 24 绘图单位，0 可关闭对应部分。越界分别回退到 0.07 和 2。上限由概览贴图单侧 12 单位留白决定。边界实体与 features 的 role 样式独立。回调应保持纯函数，外部样式变化后通过 setTheme 或 Viewer 的 patchAppearance 刷新。切换时移除相应的自绘边框，避免叠加。该配置不改变命中与持久化。

## 调整吸附和参考区手柄（0.50 开发中）

`new VenueEditor` 与 `createScene(ed, options)` 读取同一份 `options.snapping`。独立交互适配器使用 `createInteraction(ed, port)` 的 `port.snapping`。初始化时读取，各项须为非负有限数。

| 参数 | 默认 | 作用 |
| --- | --- | --- |
| alignPx | 6 | 屏幕对齐与等距辅助，0 关闭 |
| joinPx | 14 | 行排拼接的屏幕半径，0 关闭 |
| joinMaxUnits | 48 | 拼接半径的 Plan 绘图单位上限 |
| joinStartPx | 3 | 移动距离严格大于此值才尝试拼接 |

实际拼接半径为 `Math.min(joinMaxUnits, joinPx / scale)`。屏幕距离用 CSS 像素。Alt 跳过吸附，Shift 轴锁不触发拼接。拼接起点不影响单席拖动、避让或点击判定。要关闭拼接并保留对齐，可传 `{ snapping: { joinPx: 0 } }`。VenueEditor 也可设置 `maxResolution`，默认 2，范围 1 至 4，与 createScene 一致。

`createFeatureTool` 在 vertex 模式下先取 `radiusMeters`，未提供时用 `radiusPixels`（默认 10）乘指针的 `metersPerPixel`（缺省 0.025）。半径可为零，表示只取精确重合的点。resize 模式的 `minSizeMeters` 必须是正有限数，默认 0.001 米，独立约束宽和深，固定对角点。该配置只作用于当前工具，不改写已有数据。选取大于原始尺寸的下限会在下次缩放时放大对象。

## 自定义尺寸与手柄缩放

编辑器以手势开始时的尺寸为基准，对拖动增量取整。宽度 12.5 的矩形向外拖动 4 个单位后宽度为 16.5，对角点保持原位。拖回起点恢复 12.5。排块按列距、行距折算增量。

常规手柄范围仍为排块 1～150 列、1～100 行，圆桌直径 32～500，矩形宽高 24～5000。若原值超界，本次手势允许回到原值，但不能继续向外越界。例如已有 200 列可以缩到 199 列，不能增加到 201 列。单块 15,000 席限制仍然适用。扇区内外径手柄也保留超界起点，弧度调整时的列数拟合规则保持原样。独立的参考区工具仍按自身的最小尺寸配置执行。

## 扇区拟合的读写边界

`fitFanArc` 可从 core 或 layout 入口导入。第一个参数提供原弧半径、过道和座距，第二个参数是调用方的可写草稿。成功后只更新草稿的 cols 和 gap，返回 void。不要把当前块同时用作两个参数。

```ts
import { fitFanArc } from "@itagan/venue-engine/core"

const next = { ...original, fanAngle: proposedAngle }
fitFanArc(original, next)
```

拟合只写标量，所以这一步浅复制足够。若还要编辑嵌套覆盖数据，请先独立复制。座距无效时抛出 INVALID_ARGUMENT，保留调用前的 cols 和 gap。拟合不检查宿主的外部席位引用，也不会触发历史、保存或事件。核对冲突和容量后再在编辑事务中应用结果。

## 锁定已完成的几何（0.51.0 开发中）

在宿主菜单调用无画布编辑核心的命令。传入当前编辑基线可检测过期修改。

```ts
editor.execute([{ op: "lock", blockId, value: true }], editor.editBase)
editor.selectAll()
```

解锁时传入 `false`，另起一次编辑再调整几何。画布实例可用 `VenueEditor.setBlockLocked(blockId, true)` 与 `isBlockLocked(blockId)`，无画布核心提供 `isLocked(blockId)`；`setBlockLocked` 会先取消活动手势。宿主自行绑定快捷键和菜单。对象全选跳过锁定项，座位工具仍可选席。显式 `select(ids)` 保留指定对象，便于检查和解锁。画布右键菜单等交互可调用 `VenueEditor.pickTarget(event)` 返回 `{ blockId, seatId?, kind, locked } | undefined`。

`Block.locked` 随 Plan 保存，缺省解锁。边界与关联填充共同受保护，读 `shape.geometryLocked` 可判断当前实际状态。复制产生的副本默认解锁。锁定、解锁均可撤销重做。混选移动跳过锁定块并保留未锁定关联组移动，关联边界缩小在 `synchronizeFills` 前即拦截并抛出 `ENTITY_LOCKED`，拆排、合排、过道拼接与扇区角手柄均受锁约束；颜色与备注仍可调整。

### 受控块命令与只读快照（0.51.0 开发中）

- `editor.execute([{ op: "block", blockId, value }])`：受控更新块属性并执行校验与深复制（传 `null` 清除可选字段：`name`、`section`、`color`、`band`、`objectType`、`tableShape`、`w`、`h`、`height`、`capacity`、`fontSize`、`rowBands`、`path`、`polygon`、`holes`）。
- `editor.execute([{ op: "rows", blockId, value }])`：支持 `curve`、`fanAngle`（`(0, 360)`）、`layout`（`linear` / `arc` / `fan` / `ellipse`）、`letters`、`rowMode`（`letter` / `letter-no-io` / `number` / `none`）及 `numbering`（`continuous` / `odd` / `even` / `skip` / `serial` / `center-parity` / `split-center`）校验。
- `editor.getBlock(blockId)`：返回克隆并深冻结的 `ReadView<Block> | undefined`，避免持有内部可变引用。

命令、草稿和事务以修改前的锁为准。锁定几何遭修改时整批拒绝并报 `ENTITY_LOCKED`，包括单席偏移、移除、改楼层高度或全局比例。避免直接写入实时 Plan。此锁用于防误操作，权限、并发及保存校验仍由宿主负责。
