# CHANGELOG 版本变更记录

所有历史迭代详情与原始性能采样 JSON 均保留在仓库 `reviews/` 目录中。`0.11.0-alpha.0` 为首个计划发布至 npm 的预发布版本（dist-tag `alpha`）；此前的 `*-local.0` 均为本地验证版本，未发布。完整的逐项变更见仓库根目录 `CHANGELOG.md` 的 `[Unreleased]` 小节。

## [0.11.0-alpha.0] — 首个 npm 预发布

- 发布前审查：CI 与发布流程改用 `npm ci`（按锁文件可复现安装）并启用 npm 缓存；CI 对同一分支的重复触发自动取消旧任务；`reviews/budgets.json` 基线版本与 `package.json` 对齐。
- 仅 `@itagan/venue-engine` 发布到 npm；`@itagan/venue-three` 与 `@itagan/venue-seating` 仍为 `private`，随仓库源码使用。
- 后续重构计划见 [路线图](/guide/roadmap)。

## [0.9.0-local.0] — 已合入主线（分支 `feat/sdk-spatial-decouple`）

- `packages/venue-engine/package.json` 与 `packages/venue-three/package.json` 升至 `0.9.0-local.0`。
- **I1 空间策略与能力解耦**：在 `./space` 与 `SpatialPolicy` 新增 `protected`、`stackable`、`pickable` 与辅助函数 `isProtected`、`canStackOn`、`isPickable`；移除 `session.ts`、`handles.ts`、`chunks.ts` 对 `kind` 的硬编码限制。
- **I2 破坏性重构**：`layout`（`"linear" | "arc" | "fan" | "ellipse"`）、`tableShape`（`"circle" | "rect"`）、`StadiumOptions.shape`（`"circle" | "ellipse" | "racetrack"`）及渲染器 `objectType`（`"platform" | "zone" | "panel"`）全部英文化；移除底层 SDK 硬编码中文默认业务名；`session.ts` 自定义对象校验仅按 `extension` + `outline` 能力判断。
- **I3 视线遮挡检查**：在 `./space`（并由 `./scene` 重导出）新增 2D/2.5D `checkSightlines(volumes, sightlines)`（支持多边形/圆柱体、高程区间与 `blocksSight`），附单元测试 `tests/sightlines.mjs`。
- **I4 轻量排座封装包**：新增 `packages/venue-seating`（`@itagan/venue-seating`），提供由宿主命名的预设工厂并重导出排座求解与检索 API，不依赖 Pixi/Three。
- **P1 空间几何下沉与体素桥接**：`separation` 下沉至 `solid.ts`，`./space` 与 `./scene` 新增 `checkClearance`、`toSpatialVolumes`、`checkEntitySightlines`；`objects.ts` 接入 `kind === "object"` 与 `pickable: false`；`@itagan/venue-seating` 新增米制 `VenueEntity` 预设构造器。
- **P2 通用文档模型演进**：`VenueDocument` 支持 `schemaVersion: 1 | 2`、`layers`、`underlays`、`VenueEntity.layerId` 与 `migrateVenueDocument`；`render.ts` 支持 `kind === "object"` 绘制；`project.ts` 尊重图层显隐与 `zIndex`；`viewer.ts` 新增 `isSelectableArea` 解耦硬编码 `standing`。
- **P3 结构化错误码**：新增 `VenueError extends RangeError` 与 `isVenueError(err, code?)`，覆盖核心校验、会话锁定、修订不匹配与资源释放异常。
- **P4 多场景最小集成示例**：新增仅消费公开 ESM 入口的 `examples/performance-ticketing/`（演出选座购票）与 `examples/exhibition-booths/`（非座位展位图）并接入单元测试。
- 完成 0.2–0.8 七轮迭代的正式 VitePress 开发文档体系梳理。

## [0.8.0-local.0] — 第七轮迭代（`reviews/sdk-0.8.md`）

- **移动端与 GPU 恢复**：`textureBudget()` 增加绘制次数、丢失/恢复计数与分项字节估算；新增 `textureWarningBytes`、`onTexturePressure`、`onContextLost`、`onContextRestored`。
- **总览回切优化**：复用席位投影坐标与受限离屏背景画布；紧凑模式详情预绘边距由 192 缩至 96 px；详情期间最多合并 2,048 个总览变更。
- **长驻留压力测试**：模拟移动 10 万席连续运行 60 分钟（215,680 帧），P95 18.4 ms，纹理估算峰值 22.25 MiB。
- **碰撞与本地检查点**：支持 `roomMargin`（`center` / `northwest-floor`）、`seatRadius` + `seatClearance`、`continuous: true` 扫掠检测；新增 `openSceneCheckpoints()`（IndexedDB 单事务双修订乐观锁）。
- **排座与诊断**：新增 `adjacentRun(ids)`、多人连座窗口下界匹配（`runs.ts`）、`diagnoseAllocation`、`solveWithDiagnostics`。
- **3D 手柄与修订核对**：`createTransformHandles` 支持固定枢轴与批量共轴旋转；新增 `reviewSceneCommand`。

## [0.7.0-local.0] — 第六轮迭代（`reviews/sdk-0.7.md`）

- 紧凑模式总览纹理长边上限由 1536 降至 1280 px（理论占用 9 → 6.25 MiB）；新增 `trimCaches()` 与 `textureBudget()`；页面隐藏时暂停紧凑模式绘制并释放缓存。
- 紧凑模式纯排座引入 4 px 脏区筛选网格与按脏块读回上传，10 万席首屏由 ~670 ms 降至 ~114–116 ms，总览增量色阶差 ≤ 1。
- 碰撞索引支持实体/组合/多选、旋转桌面子件逐件检测、等直径圆桌精确检测、独立 `obstacle`/`corridor` 与 `avoid()` 有限方格避让。
- 新增 `serializeScene` / `restoreScene`；新增互斥双座整数拍卖算法（`pair-matching.ts`）。
- `createTransformHandles` 支持 `entities` / `seats` / `parts` 多目标与多选共同中心旋转。

## [0.6.0-local.0] — 第五轮迭代（`reviews/sdk-0.6.md`）

- 查看器新增 `renderProfile: "auto" | "quality" | "compact"`；支持曲排与旋转看台行栅格缓存，总览统一使用世界坐标方形标记消除裁剪色差。
- 新增组合森林 `VenueGroup` 与 `createAssemblyIndex`（网格吸附、边缘/中心对齐、凹多边形/旋转矩形碰撞、`rejectCollisions`）。
- 求解器增加二人块下界剪枝。
- `@itagan/venue-three` 新增 `createTransformHandles`（X/Y/Z 平移、水平旋转、步进吸附、取消与提交）。

## [0.5.0-local.0] — 第四轮迭代（`reviews/sdk-0.5.md`）

- 总览新增 WebGL 2 `texSubImage2D` 128×128 分片上传（像素上传减少 99.3%–99.5%）；新增直排行栅格缓存（`row-raster.ts`）。
- 5 万 / 10 万席桌面直排持续平移及批量改色 P95 均低于 20 ms（17.6–18.8 ms）。
- `SceneCommand` 支持 `objects`（`add`/`replace`/`remove`）与结构历史。
- 排座规则新增 `adjacent` / `nonadjacent`（需显式 `neighbors`）及并查集分治。
- `createThreeEditor.beginDrag(ray, "component")` 支持单席与带稳定 `id` 桌面子件局部编辑。

## [0.4.0-local.0] — 第三轮迭代（`reviews/sdk-0.4.md`）

- 总览选中席位改为独立图层绘制，不再重画整座看台矢量座位；新增同帧合并与按矩形裁剪。
- `/scene` 新增多边形绘制扩展工具（`ObjectTool`，上限 512 顶点，支持凹形，拒绝重复/退化/自交）。
- 排座规则新增桌组配额 `limits`；提供本机参考服务 `examples/solver/server.mjs` 与 `createRemoteSolver`。
- `@itagan/venue-three` 新增 `createThreeEditor`、异形轮廓拉伸与可选射线遮挡过滤 `occlusion`。

## [0.3.0-local.0] — 第二轮迭代（`reviews/sdk-0.3.md`）

- `/scene` 新增 `createSceneSession`、`createVisualFeed` 与扩展注册表强化。
- `/viewer` 引入可见分块绘制、标签/样式扩展与 `onPaint` 诊断。
- `/core` `Plan` 历史改为完整栈顶 + 前后缀差量（80 步与字符串预算上限）。
- `/seating` 新增 `priority` 优先名单、桌组 `together` / `apart` 约束、`createWorkerSolver`、`solveWorkerJob`。
- `@itagan/venue-three` 支持默认座椅/圆桌、外部实例化资产与屏幕可见标签投影。

## [0.2.0-local.0] — 第一轮迭代（`reviews/sdk-next.md`）

- 修复旋转站区重叠检测（按楼层网格初筛 + 世界轮廓/圆边距离复判），输出 `seatIds`。
- 统一 `parseVenueDocument` 错误结构、修正 `color`/`alpha` 覆盖与空间查询裁剪。
- 新增 `@itagan/venue-engine/scene`、`@itagan/venue-engine/seating`、`@itagan/venue-three` 三大模块。
- 受控编辑器在仅修改选择/锁定时跳过几何重投影。

## [0.1.0-alpha.0 ~ 0.1.0-alpha.2]

- 拆出独立 `@itagan/venue-engine` 仓库，建立 VitePress 文档站与 Playground。
- 新增 `./core` 纯入口、小地图投影辅助函数、`diffSeatStates` 与 `viewer.moveCenter`。
