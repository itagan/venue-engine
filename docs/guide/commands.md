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

1. **所有操作均生成新修订号**：`undo` 与 `redo` 不会把 `geometryRevision` 倒退回旧数值，而是递增生成新的单调修订，避免前端缓存或并发端误判为旧包。
2. **撤销/重做同样受策略约束**：若实体在提交后被他人锁定，或宿主校验失败，`undo` / `redo` 会拒绝执行。
3. **内存隔离**：历史栈只保留被修改对象的引用，未改变的实体与座位数组共享引用；但历史仅存于会话内存，页面刷新后需依靠 [持久化检查点](./persistence) 恢复确认态。

## `Plan` 历史栈的差量策略（`history.ts`）

在 `VenueEditor` / `createEditor` 中，编辑源 `Plan` 历史采用**完整栈顶 + 前后缀差量**保存：

- **步数上限**：默认最多 **80 步**。
- **内存上限**：字符串总载荷约 **32 MiB（UTF-16）**，至少保留最新一步。
- **安全淘汰**：淘汰最旧记录时不会破坏其余恢复链。
- **已知开销**：每次编辑前后仍存在 JSON 序列化开销，超大场馆高频拖动应确保拖动合并为单次提交。

## 异常与错误处理

| 场景 | 行为 |
|---|---|
| `documentId` 或 `baseRevision` 不匹配 | 抛出校验错误，不改变会话状态 |
| 命中 `locked` 或 `lockedPart` | 整笔命令拒绝，不部分写入 |
| `objects` 尝试删除含席位的实体 | 拒绝执行，保护引用完整性 |
| `validate` 返回非空错误数组 | 抛出包含校验信息的错误 |
| `components` 中 `part` 超出母桌范围 | 拒绝执行 |

## 交叉引用

- [自定义对象与组件开发指南](./custom-objects)
- [组合、嵌套、吸附与碰撞检测指南](./assembly)
- [持久化、版本迁移及并发修订指南](./persistence)
- [二维三维协同开发指南](./sync-2d-3d)
