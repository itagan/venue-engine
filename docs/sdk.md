# SDK 接入契约

| 要确认的约定 | 查阅位置 |
|---|---|
| 宿主与引擎各自维护哪些状态 | [架构与职责](./guide/architecture) |
| 可保存的源图、米制坐标、稳定 ID | [数据模型](./model) |
| 编辑、投影、视觉同步与回放 | [数据流与修订](./guide/data-flow) |
| 断档、失败、重试和销毁 | [状态机与恢复](./guide/state-machines) |
| 原始 TypeScript 声明与导入路径 | [公开 API](./guide/api) |
| 历史图纸、旧接口与回退 | [迁移说明](./guide/migration) |

接入时先选择编辑源，再决定画布和同步方式。一个场馆可以挂载多个视图，每个视图有独立的输入、资源和销毁周期。[从最小示例开始](./guide/getting-started)
