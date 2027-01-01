# 娱乐演出场景完整接入案例

影院、剧院与演唱会场馆的排座和选座是 SDK 的重点打磨方向之一。空间建模还原场馆区域与席位关系，二维渲染负责浏览与交互，库存和下单权限由宿主确认；如需三维展示，使用共享空间文档接入 Three.js 入口。

本案例演示如何将 `@itagan/venue-engine` 接入演出选座业务：

- 使用 `createPixiViewer` 加载只读 `VenueDocument` 并自动选择渲染档位（`renderProfile: "auto"`）
- 使用 `createVisualFeed` 按场次 `scope` 接收全量状态，断档恢复见下文
- 使用 `contiguousRun` 在过滤后的候选中查找连续席位

## 开源参考应用：Easy Events

Easy Events 是基于 Venue Engine 的开源座位设计与选座参考应用，包含 PC 设计器和 H5 观众端。

- [GitHub 开源仓库](https://github.com/itagan/easy-events)
- [PC 座位设计器（GitHub Pages）](https://itagan.github.io/easy-events/)
- [H5 观众选座（GitHub Pages）](https://itagan.github.io/easy-events/h5/)

在线部署为纯前端 Mock 演示，数据保存在本地，不提供真实后端或跨设备数据同步。生产业务仍需宿主自行实现与校验。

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

## 从示例扩展到真实场次

示例只有一排六席，手工指定一个不可售 ID 和一条过道。正式接入时先在原始布局上记录行、列、过道和物理禁用，再与场次库存、票档及权限求交集。过滤后仍使用原始列号判断相邻，禁止把跨越禁用席的两个位置拼成连座。

| 场景 | 期望行为 |
|---|---|
| 所有席位物理禁用，库存仍显示可售 | 推荐为空，无法通过点击、列表或整组报价加购 |
| 库存更新后已选席位失效 | 标记冲突，允许移除，确认前重新校验 |
| 视图恢复超时 | 宿主可切换到列表，复用同一份选择和可售判断 |
| 切换场次后收到旧请求 | 丢弃过期响应，按新作用域建立全量基线 |

[模拟消息跳号与补拉](./state-machines#feed) · [查看几何和视觉更新路径](./data-flow)

## 交叉引用

- [二维选座查看器开发指南](./viewer)
- [高性能调优与 GPU 资源管理指南](./performance)
- [会议会场及智能排座完整接入案例](./meeting-case)
