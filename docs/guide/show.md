# 娱乐演出场景完整接入案例

本案例演示如何将 `@itagan/venue-engine` 接入演出选座业务（对应仓库临时联调应用 `easy-events` 的验证模式）：

- 使用 `createPixiViewer` 加载只读 `VenueDocument` 并支持自动紧凑档位（`renderProfile: "auto"`）
- 使用 `createVisualFeed` 按场次 `scope` 处理实时库存状态增量与跳号重拉
- 使用 `contiguousRun` 推荐不跨过道、不跨禁用席的连座
- 监听 WebGL 上下文丢失并在超时后平滑降级至列表选座

## 可运行完整示例（`examples/docs/show.ts`）

<<< ../../examples/docs/show.ts

## 实时库存状态流（`VisualFeed`）契约

`createVisualFeed(scope, viewer)` 用于严格管理单场次、单几何版本的状态推送：

- **`scope` 构造**：必须同时包含 `documentId`、`geometryRevision` 和 `showId`（如 `"venue1/rev3/show-2026"`）。切换场次或几何修订时新建状态流，或调用 `reset(nextScope)`。为每次进入生成唯一作用域，避免上次会话的在途响应写入。
- **首包**：调用 `feed.push(batch, true)` 传入全量快照。
- **增量包**：`feed.push(batch)` 要求 `batch.revision === feed.revision + 1`。
- **返回值处理**：
  - `"applied"`：已正常应用补丁。
  - `"stale"`：迟到或重复包，直接忽略。
  - `"resync"`：需要权威全量快照。宿主可在创建时传入 `{ onResync(scope, lastRevision, minimumRevision) { /* 异步补拉 */ } }`，同一轮断档只会通知一次。
- **恢复门槛**：`feed.requiredSnapshotRevision` 是当前可接受全量的最低修订，已同步时为 `undefined`。补拉期间的新增量可能抬高门槛。收到响应后先确认作用域，再调用 `feed.push(batch, true)`。若仍返回 `"resync"`，或补拉失败，由宿主决定重试和退避。投递目标抛错时仍向调用方报告原错误，并保留最低恢复修订。

> **权限边界**：`VisualFeed` 仅驱动视觉颜色与状态显示，绝不授予售票、锁座或下单权限。锁座并发冲突（如 HTTP 409）与孤座规则仍由服务端裁决。

## `easy-events` 临时工作树验证范围与限制

在 0.2 至 0.8 七轮本地联调中，演出应用仅在相邻 `.sdk-local/easy-events` 临时工作树（`test/sdk-local-02` 分支）中验证：

- **已验证能力**：
  - 105 看台相邻双座推荐与孤座冲突模拟（409 后自动移除失效席并重算总价）。
  - H5 360 / 390 / 430 像素端到端测试；10 万席单次挂载约 78.1 ms，百席补丁约 1 ms，20 次挂载销毁无残留画布。
  - WebGL 失败或 2.5 秒未恢复时降级为纯列表选座并保留购物车。
  - PC 导出场景叠加音控台自定义对象及组合、序列化、版本拒绝与撤销重做。
- **模拟范围与既有基线问题**：
  - 未触发真实交易、支付或生产库存写入。
  - 临时工作树仍保留原仓库两项既有失败检查：`test:docs`（旧 README 指向已移除的 `packages/venue-core/src/editor.ts`）和 `test:data`（PC `App.vue` 直接访问 `localStorage`）。

## 交叉引用

- [二维选座查看器开发指南](./viewer)
- [高性能调优与 GPU 资源管理指南](./performance)
- [会议会场及智能排座完整接入案例](./meeting-case)
