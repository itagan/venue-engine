# `venue-engine@0.19.0-alpha.0` 代码质量、架构设计与计划完成度评审报告

> **评审分支**：`review/0.19-audit`（切自 `main` @ `5478b3f`）
> **评审基线**：`0.19.0-alpha.0`（三包 `@itagan/venue-engine` / `@itagan/venue-seating` / `@itagan/venue-three` 版本对齐）
> **对照文档**：`docs/plan-0.19-iteration.md`

---

## 一、0.19 迭代计划完成度核对

| 任务 | 计划目标 | 当前状态 | 核对结论与遗留缺口 |
|---|---|---|---|
| **T1（P0）** | `EditorChangeSet` + `beginTransaction()`（`preview` / `commit` / `cancel`）+ `ed.on("change", fn)` / `ed.lastChange` | **基本完成（有 1 处 P1 边界缺陷）** | 核心类型、冻结变更集、嵌套原地修改回退、`shallowPlan` 快路径均已落地，且 `EditorChangeSource` 较计划补全了 `"preview"` / `"cancel"`。**缺口**：活跃事务期间调用 `open()` 未将旧 `tx.active` 置为 `false`，且 `edit()` / `commit()` / `undo()` / `redo()` 未拦截并发活跃事务（详见问题 #1）。 |
| **T2（P0）** | `createGeometryCache` O(1) 快路径 + `undo`/`redo`/`cancel` 块级引用复用 | **基本完成（有 1 处 P1 边界缺陷）** | 5k/10k 真实场馆帧读取耗时下降 **98.2%–99.7%**，微调/撤销重建下降 **38.6%–48.3%**，远超计划目标（≥80%）。**缺口**：`CacheEntry.deps` 直接持有 `b.rowOffsets` / `b.rowWidths` 引用，若外部原地修改数组元素（如 `b.rowOffsets[0] = 5`），`Object.is` 会误判命中（详见问题 #2）。 |
| **T3（P1）** | `createScene` 延迟总览失效 + `VenueEditor` 透传 | **基本完成（有 1 处 P1 冗余失效 + 缺单测）** | 详情态下不再重复销毁概览纹理，`VenueEditor` 已透传 `beginTransaction` / `lastChange` / `on("change")`。**缺口**：在总览可见态下，`ed.on("change")` 与 `ed.on("areaChange")` 仍同步调用 `overview.invalidate()`，未统一收口至 `draw()` 按帧合并；缺少 `createScene` / `VenueEditor` 针对性单测（详见问题 #3）。 |
| **T4（P1）** | Vitest 回归、三包升版、文档与预算同步、全量门禁 | **基本完成（缺专题指南章节）** | 三包及 `package-lock.json` 已升至 `0.19.0-alpha.0`，Vitest 36 文件 / 225 用例、`budgets.json`、`CHANGELOG.md`、`docs/reference/*.md` 与全量门禁均通过。**缺口**：`docs/guide/editing.md` 尚未补充 `beginTransaction` / `EditorChangeSet` / `reconcilePlanBlocks` 使用说明（详见问题 #5）。 |

---

## 二、代码质量与架构设计评审发现

### 亮点（保持）

1. **零 `any` 类型纪律**：全仓 `packages/*/src/*.ts` 共 `26,066` 行代码，静态检查 `as any` / `: any` 为 **0 处**。
2. **包边界与分层清晰**：`package-boundaries.mjs` 与 `tsconfig.refs.json` 强制约束包依赖方向；0.19 新增的 `changeset.ts` 位于 `@itagan/venue-core`，零 DOM / Pixi / Three 依赖、100% 业务无关。
3. **浅壳对比 + 快照回退策略得当**：`commitInternal` 与 `tx.preview` 对未改动块以 `Object.is` O(1) 跳过 `seatIds`/`overrides` 深比对，同时在检测到 `"meta"` 空差异且快照变化时自动回退至 `JSON.parse(before)`，兼顾性能与原地修改正确性。

---

### 待修复问题与架构改进项（按优先级排序）

#### 问题 #1（P1 · 正确性）：活跃事务边界未与 `open` / `edit` / `undo` / `redo` 互斥
- **位置**：`packages/venue-core/src/editor.ts`（`beginTransaction`、`edit`、`commitInternal`、`history`、`open`）
- **根因**：
  1. `open(p)` 仅重置 `activeTransaction = false`，但旧 `tx` 闭包内的局部 `active` 仍为 `true`；后续若调用旧 `tx.commit()` 或 `tx.cancel()`，会把已打开的新 `Plan` 覆盖回旧快照。
  2. 在 `tx` 活跃期间，调用 `ed.edit()` / `ed.nudge()` / `ed.undo()` / `ed.redo()` 均未检查 `activeTransaction`，会把尚未提交的预览状态写入 `past`/`future` 历史栈，破坏事务原子性。
- **建议修复**：引入单调递增长整形 `txToken`（或 `activeTx` 句柄引用）：
  - `open()` 递增 `txToken` 使旧 `tx.active` 立即变为 `false`；
  - `edit()`、`commit()`、`history()`（`undo`/`redo`）在 `activeTransaction === true` 时抛出 `VenueError("CONFLICT", "已有进行中的编辑事务")`（或在 `VenueEditor.load()` 等入口先显式终止事务）。

#### 问题 #2（P1 · 正确性）：`editor-geometry-cache.ts` 对 `rowOffsets` / `rowWidths` 原地修改存在误命中
- **位置**：`packages/venue-core/src/editor-geometry-cache.ts`（`extractDeps`、`sameDeps`）
- **根因**：`CacheEntry.deps` 存储的是 `b.rowOffsets` 与 `b.rowWidths` 的数组引用；若调用方原地修改 `b.rowOffsets[0] += 1`，`Object.is(pd[25], next[25])` 为 `true`，导致缓存跳过重算。
- **建议修复**：缓存命中写入时对这两个短数组保存 `.slice()` 副本（`rowOffsetsSnapshot` / `rowWidthsSnapshot`），与 `ellipse` 四个标量字段一样在 `sameDeps` 中按值比较；对大字典 `seatIds` / `overrides` 继续保持 O(1) 引用比较（与 `editor.ts` 不可变替换约定一致）。

#### 问题 #3（P1 · 性能与一致性）：`createScene` 在总览可见态仍同步重复失效纹理
- **位置**：`packages/venue-renderer/src/index.ts`（`ed.on("change")`、`ed.on("areaChange")`、`draw()`）
- **根因**：`draw()` 内已有 `if (overviewDirty) { overviewVersion++; overview.invalidate(); overviewDirty = false; }`，但 `ed.on("change")` 与 `ed.on("areaChange")` 在 `overview.sprite.visible === true` 时仍同步调用 `overview.invalidate()`。在总览缩放态下连续执行多次 `tx.preview()` 或批量提交时，单帧内会重复触发多次同步纹理销毁。
- **建议修复**：`ed.on("change")` 与 `ed.on("areaChange")` 统一只置 `overviewDirty = true` 并调用 `redraw()`，将 `overview.invalidate()` 唯一收口在 `draw()` 的 `useOverview` 分支中按帧合并执行，并补充单测覆盖该行为。

#### 问题 #4（P2 · 性能闭环）：`venue-interaction` 交互拖拽结束仍走 `commit(before)` 慢路径
- **位置**：`packages/venue-interaction/src/editor.ts`（`down`、`end`、`cancel`）
- **现状**：交互层手势仍使用 `before = ed.snapshot()` 与 `ed.commit(d.before)`，未传入 `beforeShallow` 也未复用 `beginTransaction()`。在 10k 席位场馆中，每次拖拽松手仍会触发一次完整 `JSON.parse(before)`（约 `1.5–3 ms`），且拖拽期间不会向外部发出 `"preview"` 变更集。
- **建议修复**：在不破坏 `InteractionHost` 接口的前提下，允许 `InteractionHost` 可选提供 `beginTransaction?: (label?: string) => EditorTransaction`（或 `commit` 内部记录最近一次 `snapshot()` 对应的 `shallowPlan` 缓存），让交互拖拽自动走零解析提交快路径。

#### 问题 #5（P2 · 文档与模块体量治理）
1. **专题指南缺口**：`docs/guide/editing.md` 尚未补充 0.19 新增的 `beginTransaction`、`EditorChangeSet`、`lastChange` 与 `reconcilePlanBlocks` 用法示例及适用场景说明。
2. **大文件体量监控**：0.19 后 `packages/venue-core/src/editor.ts` 增长至 **966 行**（全仓第一大文件，其余超过 750 行的文件为 `venue-renderer/src/objects.ts` 943 行、`venue-interaction/src/editor.ts` 816 行、`venue-renderer/src/viewer.ts` 773 行）。后续若继续扩展编辑器能力，建议将事务与历史对账编排抽离为独立子模块（如 `editor-history.ts`）以保持 `editor.ts` 在 800 行以内。

---

## 三、修复落地状态（当前 `review/0.19-audit` 分支已完成）

- **#1（P1）已修复**：`packages/venue-core/src/editor.ts` 新增单调 `txToken` 与 `assertNoActiveTransaction`，`open()` 立即使旧 `tx.active` 失效，活跃事务期间 `edit` / `commit` / `undo` / `redo` 统一抛 `VenueError("CONFLICT")`，已补充回归单测。
- **#2（P1）已修复**：`packages/venue-core/src/editor-geometry-cache.ts` 对 `rowOffsets` / `rowWidths` 存 `.slice()` 快照并按值比对，已补充原地数组修改回归单测。
- **#3（P1）已修复**：`packages/venue-renderer/src/index.ts` 中 `ed.on("change")` 与 `ed.on("areaChange")` 统一仅标记 `overviewDirty = true` + `redraw()`，`overview.invalidate()` 唯一收口在 `draw()` 的 `useOverview` 分支按帧合并。
- **#4（P2）已修复**：`packages/venue-core/src/editor.ts` 拆分 `serializeState()` 与 `snapshot()`，记录最近一次 `snapshot()` 对应的 `shallowPlan` 缓存，零接口改动加速 `createInteraction` 拖拽提交，已补充回归单测。
- **#5（P2）已补齐文档**：`docs/guide/editing.md` 已补充 0.19 编辑事务与结构化变更集章节（`editor.ts` 模块拆解留作下轮重构项）。
