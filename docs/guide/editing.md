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

## 方案 C：无画布编辑核心（`createEditor`）

```ts
import { createEditor, validate, numberConflict } from "@itagan/venue-engine/core";

const core = createEditor(plan);
const issues = validate(core.snapshot());
```

`createEditor` 不依赖 DOM 或 PixiJS，适合在 Node 单元测试中验证拆排、合排、编号冲突和历史栈恢复。搭配 `./editor` 导出的 `createScene(core)`（含 `moveCenter(x, y)`）可构建自定义外壳与鸟瞰小地图。

## 席位布局与拆合排（`./layout`）

常用排块生成与改排函数（来自 `@itagan/venue-engine/layout`）：

- `block(kind, name, x, y, band, opts?)`：创建直排、弧形、扇形、椭圆排块、舞台、站区或文本对象。
- `seats(block)`：根据排块参数计算座位列表。
- `splitRows(block, at)`：拆分排块并保留已有 `seatId`。
- `mergeGrids(a, b)` / `mergeCurved(a, b)`：合并直排或弧形排块。
- `placeFan` / `buildStands`：生成扇形与体育馆看台。

> 改排前务必保留源图，并在投影后调用 `compareSeats(before, after, referencedIds)` 检查是否存在被售票或分配引用的 `orphaned` 席位。

## 交叉引用

- [命令系统、撤销重做及历史记录](./commands)
- [自定义对象与组件开发指南](./custom-objects)
- [逐入口 API 声明：./editor](/reference/editor)、[./objects](/reference/objects)、[./core](/reference/core)、[./layout](/reference/layout)
