# 持久化、版本迁移及并发修订指南

SDK 提供纯 JSON 快照序列化（`serializeScene` / `restoreScene`）、基于 IndexedDB 的本地乐观锁双修订检查点（`openSceneCheckpoints`）、结构化文档与席位引用差异检查（`diffVenueDocuments`）以及修订冲突核对预览（`reviewSceneCommand`）。

> **职责边界**：SDK 不内置远程后端数据库或跨设备实时同步。生产环境的鉴权、幂等回执、跨用户分布式锁和原子事务必须由宿主服务端实现。

## 一、快照序列化与恢复

```ts
import { serializeScene, restoreScene } from "@itagan/venue-engine/scene";

const json = serializeScene(session.snapshot);
// 输出信封：{ format: "venue-scene", version: 1, document, geometryRevision }

const restored = restoreScene(json, {
  documentId: session.snapshot.document.id,
  minimumRevision: session.snapshot.geometryRevision,
});
```

- **持久化范围**：包含确认态 `VenueDocument`（含楼层、实体、席位、`extension`、`room`、`features`、`groups`）与 `geometryRevision`。
- **不包含**：临时选中态、票务/分配动态状态（`SeatVisualState`）、内存撤销重做栈。
- **恢复校验**：校验 `format === "venue-scene"`、`version === 1`、引用完整性与楼层合法性；若 `documentId` 不匹配或 `geometryRevision < minimumRevision` 则抛 `VenueError`。

## 二、IndexedDB 本地检查点（`openSceneCheckpoints`）

以下代码摘自 `examples/docs/storage.ts`：

<<< ../../examples/docs/storage.ts

### 事务语义

- 每个 `documentId` 保存 **`current`** 和 **`previous`** 两个已确认修订。
- `save(snapshot, expectedRevision)` 在**单个 IndexedDB 事务**内完成“读取 → 比较 `expected` → 写入”。
  - 新建文档传 `null`；若文档已存在则冲突拒绝。
  - 更新文档传期望的当前修订；两个标签页/连接并发写入时，只有一个能成功，另一个抛错。
- `load(id, "current" | "previous")` 读取当前或上一个确认版本。
- 完成后调用 `store.close()` 释放数据库连接。

## 三、席位引用差异检查（`diffVenueDocuments`）

在发布新几何修订或执行改排前，传入当前业务仍引用的席位 ID（例如已售门票、已锁定订单、已分配参会者）：

```ts
import { diffVenueDocuments } from "@itagan/venue-engine/scene";

const diff = diffVenueDocuments(previousSnapshot, nextSnapshot, {
  referencedSeatIds,
});
if (diff.seats.orphaned.length > 0) {
  throw new Error(`以下已引用席位被删除，须先迁移: ${diff.seats.orphaned.join(", ")}`);
}
// diff.seats = { added, removed, moved, updated, retained, orphaned }
```

## 四、并发修订冲突核对（`reviewSceneCommand`）

当本地命令因 `baseRevision` 落后而被服务端拒绝时，宿主应拉取最新快照，并调用 `reviewSceneCommand` 生成**新的预览**供用户确认：

```ts
import { reviewSceneCommand } from "@itagan/venue-engine/scene";

try {
  const { command: rebased, preview } = reviewSceneCommand(
    beforeSnapshot,
    latestSnapshot,
    pendingCommand,
    { locked: (id) => latestLocked.has(id), validate: extensions.validate },
  );
  // 展示 preview 给用户确认；确认后再提交 rebased（绝不自动提交）
} catch (err) {
  // 若受影响实体或其席位已被修改，或包含结构变更，则拒绝重提，要求用户重新编辑
}
```

校验原则（保守策略）：

- 校验 `documentId`、基线、房间、楼层、组合分组、受影响对象及其所属席位。
- 结构变更（`objects` / `groups`）直接拒绝自动重提，需重新编辑。
- 对依赖项的比较偏保守，顺序或序列化差异也可能要求用户重新选择。
- `reviewSceneCommand` **永不自动提交**；生产提交前必须以最新权限和空间规则重验。

## 交叉引用

- [数据模型与坐标系](/model)（六维版本号说明）
- [命令系统、撤销重做及历史记录](./commands)
- [破坏性变更及迁移说明](./migration)
