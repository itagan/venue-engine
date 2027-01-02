# 命令系统、撤销重做及历史记录

SDK 存在两套面向不同模型的历史机制：

1. **场景会话命令系统（`createSceneSession`）**：面向已展开的 `VenueDocument` / `SceneSnapshot`，支持二维/三维共用同一份绝对世界位姿命令、结构增改删、组合森林替换和组件级编辑。
2. **离线 `Plan` 历史栈（`packages/venue-core/src/history.ts`）**：供 `createEditor` 与 `VenueEditor` 内部使用，保存 `Plan` 完整栈顶与前后缀差量。

## 场景会话与命令（`./scene`）

```ts
import { createSceneSession, sceneSnapshot } from "@itagan/venue-engine/scene";

const session = createSceneSession(sceneSnapshot(doc, 1), {
  locked: (id) => lockedIds.has(id),
  lockedPart: (entityId, partId) => lockedParts.has(`${entityId}:${partId}`),
  validate: (nextDoc) => extensions.validate(nextDoc),
  historyLimit: 80, // 默认 80 步
});
```

### `SceneCommand` 结构

同一个修订支持原子提交以下四类操作中的任意组合：

```ts
interface SceneCommand {
  documentId: string;               // 必须与当前快照 document.id 一致
  baseRevision: number;             // 必须等于当前快照 geometryRevision
  edits?: readonly PoseEdit[];      // 实体绝对世界位姿（座位与轮廓随实体移动）
  objects?: readonly ObjectEdit[];  // 自定义无座对象 add / replace / remove
  components?: readonly ComponentEdit[]; // 单席位姿或桌面子件局部尺寸/位置
  groups?: VenueDocument["groups"]; // 一次替换同楼层组合森林，传 [] 解组
}
```

各子命令字段：

- **`PoseEdit`**：`{ entityId, position: { x, y, z }, rotation }`（世界米制坐标与顺时针角度）。
- **`ObjectEdit`**：`{ op: "add" | "replace", entity }` 或 `{ op: "remove", entityId }`。**禁止**直接删除仍持有席位的实体，避免产生悬空分配。
- **`ComponentEdit`**：
  - 座位：`{ kind: "seat", seatId, position, rotation }`
  - 桌面子件：`{ kind: "part", entityId, partId, x, z, width?, depth?, height? }`（沿母桌局部轴，禁止越界）

### 预览、提交、撤销与重做

```ts
const draftDoc = session.preview(cmd);         // 只生成新文档用于临时预览，不改修订
const accepted = session.commit(cmd);          // 校验通过后递增 geometryRevision 并入栈
const undone = session.undo(accepted.geometryRevision); // 重验锁定与规则，生成新修订
const redone = session.redo(undone.geometryRevision);   // 新的 commit 会清空重做分支
```

关键约束：

1. **提交和有效的历史操作生成新修订号**：`undo` 与 `redo` 不会把 `geometryRevision` 倒退回旧数值，而是递增生成新的单调修订，避免前端缓存或并发端误判为旧包。
2. **撤销/重做与目标图层锁定校验**：若实体在提交后被锁定，或结构编辑（`add` / `replace` 及 `undo` / `redo` 还原）试图写入/移入 `locked: true` 的图层，整笔命令将抛出 `VenueError("ENTITY_LOCKED", ..., { entityId, layerId })` 并拒绝执行。
3. **内存隔离**：历史栈只保留被修改对象的引用，未改变的实体与座位数组共享引用；但历史仅存于会话内存，页面刷新后需依靠 [持久化检查点](./persistence) 恢复确认态。

## `Plan` 历史栈、事务与结构共享

在 `VenueEditor` / `createEditor` 中，编辑源 `Plan` 历史采用**完整栈顶 + 前后缀差量**保存，并支持显式事务与块级引用对账：

- **步数与内存上限**：每个历史栈最多 **80 步**，预算为 16 × 1024² 个 UTF-16 码元（实际堆占用取决于运行时），至少保留最新一步，淘汰最旧记录时不破坏恢复链。
- **显式事务 `beginTransaction(label?)`**：支持多次 `preview(fn)` 零快照实时预览、单步 `commit()` 折叠入栈（返回冻结的 `EditorChangeSet`，无改动返回 `undefined`）以及无损 `cancel()`；活跃事务期间禁止并发调用 `beginTransaction` / `edit` / `commit` / `undo` / `redo`（抛 `VenueError("CONFLICT")`），调用 `open()` 会立即使旧事务失效。
- **撤销/重做引用复用（`reconcilePlanBlocks`）**：`undo` / `redo` / `cancel` 还原后对未改动分块复用既有 `Block` 引用，减少未变化区块的几何重算和重绘。

## 异常与错误处理

| 场景 | 行为 |
|---|---|
| `baseRevision` 不匹配 | 抛出 `VenueError("REVISION_MISMATCH")`（含 `baseRevision`/`currentRevision` 上下文），不改变会话状态 |
| `documentId` 不匹配或命令为空 | 抛出 `INVALID_ARGUMENT`，检查是否跨文档复用命令 |
| 命中 `locked`、`lockedPart` 或目标锁定图层 | 抛出 `ENTITY_LOCKED`、`PART_LOCKED` 或 `SEAT_LOCKED`（含 `entityId`/`layerId`/`partId`），整笔命令拒绝 |
| `objects` 尝试删除含席位的实体 | 抛出 `INVALID_ARGUMENT`，保护引用完整性 |
| `policy.validate` 返回非空错误数组 | 抛出 `INVALID_ARGUMENT`，错误消息包含校验结果 |
| `components` 中 `part` 超出母桌范围 | 抛出 `VenueError("INVALID_ARGUMENT")`，拒绝执行 |

## 交叉引用

- [自定义对象与组件开发指南](./custom-objects)
- [组合、嵌套、吸附与碰撞检测指南](./assembly)
- [持久化、版本迁移及并发修订指南](./persistence)
- [二维三维协同开发指南](./sync-2d-3d)

## 写入边界与历史状态（0.50 开发中）

场景会话和 Three 编辑器均提供 `view`、`hasUndo` 和 `hasRedo`。传给只读面板时可只传 `session.view`。需要跟随提交时，宿主重新读取并传入新视图。历史标志仅表示栈中有记录，执行时仍需通过当前修订、锁定和策略检查。

- ObjectEdit 的 add 和 replace 仅接收带 extension 的 object、stage 或合法 x-* 对象。不能用它写入 rows、table 等布局实体。
- 删除、整件替换或新增都会检查受影响对象前后的命名组件，包括被删掉、改名或恢复的组件。锁定组件所在对象不能整件替换。没有稳定 ID 的组件只能锁定所属实体。
- 修改组合时检查变动组合及其后代。锁定图层内的成员即使嵌套在其他组合内，也受保护。若需允许只改组名，须注意改名也属于组合变更。
- preview、commit、undo、redo 在投影阶段共用检查。失败时保留当前版本和历史。应用应在保存前用最新身份和权限重验。工具栏过滤、图层隐藏、选区和历史标志都不能授予写权限。
