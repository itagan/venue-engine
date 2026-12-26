# 0.30.0-rc.2 定版评审

建议冻结功能范围，暂缓 stable。审查对象为 fd0b907，远端 main 为 e49e99c。检查时 npm 三包 latest 均为 0.28.0。RC.2 的运行时代码差异集中在二维数字渲染。

## 复现与修复验收

在 SDK 根执行 `npm run build && node reviews/sdk-0.30-rc2-check.mjs`。探针摘自路线图分支 7debde2 的 reviews/sdk-0.40-audit.mjs。在 RC.2 上两项 P0 均复现，退出码为 1。以下为合成反例，未证明应用发生过错座。

| 级别 | 复现与影响 | 下一候选验收 |
|---|---|---|
| P0 | [增量投影](../packages/venue-model/src/document.ts) 在同文档、同修订、不同编辑分支上错误复用 A。变更只涉及 B 时，A 得到 0.5 m，全量值为 1 m，错误结果通过结构校验 | 证明前后基线同源才复用，未知来源回退全量或拒绝。覆盖分叉、反序列化、撤销后分支，核对全图和未改实体复用 |
| P0 | [视觉流](../packages/venue-engine/src/session.ts) 提交 r2 时目标回调提交 r3，两次返回 applied，最终为 r2 | 拒绝嵌套 push/reset 或保证串行。失败不确认，恢复后能接收权威全量，旧场次无法覆盖 |
| P1 | [状态同步](../packages/venue-model/src/seat-state.ts) 复用值对象时漏发 flags 1 到 2，目标保留 1 | 保存独立确认值，补原地修改、删除、重试用例 |
| P1 | [覆盖同步](../packages/venue-model/src/scene-sync.ts) 抽出目标方法后 this 丢失 | 保留调用接收者，覆盖类实例及局部失败重试 |

P1 原计划归入 0.32，可提前修复。若延期，应用须使用不可变状态值和已绑定的覆盖方法。

## 已交付和发布边界

- [原计划](../docs/plan-0.30-iteration.md) A 至 D 已交付版本化直排与隐藏槽位保护、批量编辑及撤销、实例配置隔离、视觉差量和 Worker 请求校验。[RC.1 双宿主报告](sdk-0.30-rc-validation.md) 记录三项原阻断回归，包括会务 3D 同数换座。跨会话同修订是新增反例。
- RC.2 复用数字字形。Chrome 模拟 390×844、DPR 2、demo-a 开号各 5 轮，第二次放大帧间隔 P95 从 83.6 降至 18.0 ms。原 H5 基准依靠 fillText 计数会误报，联调使用临时像素断言。SDK 已有缩放像素回归。真机长稳、目标 GPU、十万席稳定帧率和万人真实争抢不作为本版承诺。
- RC.2 的 verify:release 记录为 23 组脚本、322 项 Vitest、行覆盖 52.24%。本轮补跑 test:playground 通过。常规套件未覆盖上述两项 P0。
- E 尚未闭环。两应用的依赖仍指向 .sdk-local 下的 RC.1。下一候选应把 P0 反例纳入常规回归，重新跑发布验证和 Playground。让干净环境可取得同一批包，检查锁文件和完整性，重跑 EasyEvents 编辑、库存与选座以及会务 2D/3D、锁定与试排。将 H5 基准切换为画面断言。正式版本同步三包及 peer 依赖，核对标签、迁移说明和回退路径。
