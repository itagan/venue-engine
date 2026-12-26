# SDK 迭代路线图

当前版本为 `0.31.0-alpha.0`。核心架构已完成主包与 `@itagan/venue-seating` / `@itagan/venue-three` 物理边界切清、通用空间策略与视线/净距检查下沉、Viewer 默认从 WebGL 回退到 Canvas 2D（WebGPU 需显式启用）、运行时相机控制与视口度量，以及面向移动端的低倍率热区与宿主外框适屏支持。

- **核心设计原则**　`@itagan/venue-engine` 负责几何、空间策略、文档与命令会话、布局原语、渲染与交互状态机。领域预设与排座便利层由 `@itagan/venue-seating` 或宿主应用承载。业务规则和售卖逻辑由宿主决定。

本轮范围见 [0.30.0 迭代计划](../plan-0.30-iteration)。重点是座位身份与增量投影一致性、实例配置隔离、双宿主迁移和分场景性能验收。

## 一、已落地能力矩阵（0.24 ~ 0.30 RC）

| 版本 | 核心里程碑 |
|---|---|
| **0.30.0** | [实例档位与编辑命令迁移](./migration)、版本化直排、跨会话投影校验、视觉流重入保护、座号字形复用、Worker 池响应隔离 |
| **0.28.0** | 排号条邻区避让、标签 `priorityOrder` 与底图校准 `calibrateUnderlayScale` |
| **0.27.0** | `ViewerOptions.minHitRadiusPx` 低倍率全景最小命中热区、`FitOptions.bounds` 宿主自绘外框参与适屏、`viewer.fit(FitOptions \| Event)` 与 `mountObjectEditor.fit` 事件守卫、`ObjectEditorOptions.clearSelectionOnEscape` 空闲 `Esc` 清空选区 |
| **0.26.0** | 多渲染后端 `renderBackend: "auto"` 自动降级与 `getRenderBackend()`、`SeatOverlay.icon` 与 `OverlayIconCache`、`setCameraOptions` / `getCameraOptions`、`getViewportMetrics` 视口溢出度量、`projectRowRail` 排号条投影、`toSpatialVolumes` / `checkClearance` 实体中文名兜底 |
| **0.24.0** | 14 个公开入口 API 契约冻结（`tests/api-surface.mjs`）、`createSeatStateSync` / `createSceneSync` / `focusBounds`、2D/3D 模块拆分与 SemVer 兼容矩阵 |

## 二、多场景支撑度

| 场景 | 当前已具备的底层能力 | 后续演进方向（0.28+） |
|---|---|---|
| **娱乐演出（设计器 + H5 选座购票）** | 高密度分块渲染与 WebGL 分片上传、`contiguousRun` 连座滑窗、`patchSeatStates` 增量态/透明度、`SeatOverlay.icon`、低倍率 `minHitRadiusPx`、排号条投影与视口溢出度量 | 跨分区命中回归、库存增量同步与重连 |
| **会务会场（搭建编辑 + 智能排座）** | `createSceneSession` 不可变命令与乐观锁、`createAssemblyIndex` 吸附/对齐/避让/堆叠、`solveAllocation` / `solveWithDiagnostics`、2D/3D 双向选择与 `clearSelectionOnEscape` | `Plan`/`Block` 与 `VenueDocument`/`VenueEntity` 统一草稿桥接进一步收口 |
| **通用空间（宴会 / 影院 / 体育馆 / 展位 / 工位）** | `extension` + `outline`（最多 512 顶点凹多边形）、`SpatialPolicy`（`occupiesSpace` / `reserveFootprint` / `protected` / `stackable` / `pickable` / `blocksSight`）、3D 拉伸与变换手柄、`layers` / `underlay` | 底图参考层（`underlay`）交互校准工具、更多行业模板示例 |

## 交叉引用

- [架构指南](./architecture)
- [模块划分与依赖关系](./modules)
- [空间策略与视线检查](./space)
- [破坏性变更及迁移说明](./migration)
- [完整公共 API 参考手册](./api)
- [版本变更记录](../changelog)
