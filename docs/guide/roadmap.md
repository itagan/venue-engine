# SDK 迭代路线图

当前版本为 `0.46.0`。核心架构已完成主包与 `@itagan/venue-seating` / `@itagan/venue-three` 物理边界切清、通用空间策略与视线/净距检查下沉、Viewer 默认从 WebGL 回退到 Canvas 2D（WebGPU 需显式启用）、运行时相机控制与视口度量，以及面向移动端的低倍率热区与宿主外框适屏支持。

- **核心设计原则**　`@itagan/venue-engine` 负责几何、空间策略、文档与命令会话、布局原语、渲染与交互状态机。领域预设与排座便利层由 `@itagan/venue-seating` 或宿主应用承载。业务规则和售卖逻辑由宿主决定。

本版迁移以 [升级与回退](./migration) 为准。10 万席为实验档，移动真机与原生 GPU 性能、真实后端旅程仍需专项验收。

## 0.43 至 0.45 开发批次

| 版本 | 开发范围 | SDK 验收重点 |
|---|---|---|
| **0.43** | 视觉状态输入成本、排号投影和局部座距。评估低分辨率模式下标题文字的清晰度 | 颜色差量和全量逐席一致，覆盖状态字段和删除。排号避让保留锚点。按座位验证混合密度、过道和缺列。标题对照截图、纹理占用及恢复帧 |
| **0.44** | 视觉同步确认边界和二维三维交接，评估可取消的渲染收敛通知 | 覆盖初始化失败、重试、旧目标释放、过期订阅和连续交互。用独立帧计数对照收敛，区分 CPU 工作队列与屏幕呈现 |
| **0.45** | 空间查询和自定义图层、设施扩展复审，收敛重复 API | 对照全量几何结果和不同规模数据，检查 14 个入口的返回值、错误、资源所有权与包体，验证二维三维扩展边界 |

SDK 提供几何事实、视觉同步、布局和渲染机制。售票库存协议、人员政策、线上监控上报和业务界面编排由宿主负责。每批执行 SDK 自动化、浏览器、打包和性能对照。涉及关键数据契约或实际渲染器切换的改动，再用应用层做针对性联调。

## 一、已落地能力矩阵（0.24 ~ 0.39.0）

| 版本 | 核心里程碑 |
|---|---|
| **0.39.0** | 旧图读取、原始输入恢复、视觉流重拉、平移保留座号与分帧恢复 |
| **0.38** | 两个应用隔离副本、逐席对照与包外构建 |
| **0.37** | Worker 有界排队、组合修订、竞争分组求解 |
| **0.36** | 三维资源所有权、延迟楼层样式与换座验证 |
| **0.35** | 概览局部重绘一致性、紧凑缓存预算与恢复 |
| **0.34** | 受控投影、隐藏槽位身份索引与批量替换 |
| **0.33** | 14 个入口显式契约、同名导出与声明差异检查 |
| **0.32** | 三通道视觉同步、失败修复与跨渲染器回放 |
| **0.31** | 编辑基准、保存令牌与历史回滚 |
| **0.30.0** | [实例档位与编辑命令迁移](./migration)、版本化直排、跨会话投影校验、视觉流重入保护、座号字形复用、Worker 池响应隔离 |
| **0.28.0** | 排号条邻区避让、标签 `priorityOrder` 与底图校准 `calibrateUnderlayScale` |
| **0.27.0** | `ViewerOptions.minHitRadiusPx` 低倍率全景最小命中热区、`FitOptions.bounds` 宿主自绘外框参与适屏、`viewer.fit(FitOptions \| Event)` 与 `mountObjectEditor.fit` 事件守卫、`ObjectEditorOptions.clearSelectionOnEscape` 空闲 `Esc` 清空选区 |
| **0.26.0** | 多渲染后端 `renderBackend: "auto"` 自动降级与 `getRenderBackend()`、`SeatOverlay.icon` 与 `OverlayIconCache`、`setCameraOptions` / `getCameraOptions`、`getViewportMetrics` 视口溢出度量、`projectRowRail` 排号条投影、`toSpatialVolumes` / `checkClearance` 实体中文名兜底 |
| **0.24.0** | 14 个公开入口 API 契约冻结（`tests/api-surface.mjs`）、`createSeatStateSync` / `createSceneSync` / `focusBounds`、2D/3D 模块拆分与 SemVer 兼容矩阵 |

## 0.40 扩展交付

开发线按文档与编辑、配置与接入、渲染与规模、运行时恢复、排座与统一交付五个批次推进。[查看扩展计划](../plan-0.40-expanded)。

## 二、多场景支撑度

| 场景 | 当前已具备的底层能力 | 后续演进方向 |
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
