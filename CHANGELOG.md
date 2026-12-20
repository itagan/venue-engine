# CHANGELOG

本文档记录 `@itagan/venue-engine` 与 `@itagan/venue-three` 各轮迭代的核心变更。历史评审与验证报告保留在 `reviews/` 目录中，原始性能采样见 `reviews/sdk-*-metrics.json`。当前所有 `*-local.0` 版本均为本地验证版本，尚未发布至 npm。

## [0.9.0-local.0] — 进行中（本地工作区）

- 升级 `packages/venue-engine/package.json` 与 `packages/venue-three/package.json` 至 `0.9.0-local.0`。
- 新增 `packages/venue-engine/src/solid.ts`（纯几何与碰撞原语），并在构建与文档校验配置中预置 `./space` 入口（`packages/venue-engine/src/space.ts` 尚未创建）。
- 系统梳理 0.2 至 0.8 七轮迭代的正式 VitePress 开发文档（见 `docs/`）。

## [0.8.0-local.0] — 第七轮迭代（[`reviews/sdk-0.8.md`](reviews/sdk-0.8.md)）

- 新增纹理预算告警与上下文丢失/恢复回调：`textureWarningBytes`、`onTexturePressure`、`onContextLost`、`onContextRestored`、`textureBudget()` 分项估算。
- 优化总览回切（投影坐标复用、受限离屏背景画布、紧凑模式详情预绘边距 192 → 96 px、详情期间总览合并上限 2,048）。
- 10 万席模拟移动 60 分钟连续压力测试（215,680 帧），P95 18.4 ms，纹理估算峰值 22.25 MiB。
- 碰撞索引新增 `roomMargin`（`center`/`northwest-floor`）、`seatRadius`/`seatClearance`、`continuous: true` 扫掠检测。
- 新增 `openSceneCheckpoints()`（IndexedDB 单事务双修订乐观锁）。
- 新增 `adjacentRun(ids)`、多人连座窗口下界匹配（`runs.ts`）、`diagnoseAllocation`、`solveWithDiagnostics`。
- `createTransformHandles` 支持固定枢轴与批量共轴旋转；新增 `reviewSceneCommand`。

## [0.7.0-local.0] — 第六轮迭代（[`reviews/sdk-0.7.md`](reviews/sdk-0.7.md)）

- 紧凑模式总览纹理长边上限降至 1280 px（理论占用 9 → 6.25 MiB）；新增 `trimCaches()`、`textureBudget()`。
- 紧凑模式纯排座增加 4 px 脏区筛选网格与按脏块读回上传，10 万席首屏由 ~670 ms 降至 ~114–116 ms。
- 碰撞索引支持多选、旋转桌面子件、等直径圆桌、`obstacle`/`corridor` 与 `avoid()` 有限方格避让。
- 新增 `serializeScene` / `restoreScene`；新增互斥双座整数拍卖算法（`pair-matching.ts`）。
- `createTransformHandles` 支持 `entities`/`seats`/`parts` 多目标编辑。

## [0.6.0-local.0] — 第五轮迭代（[`reviews/sdk-0.6.md`](reviews/sdk-0.6.md)）

- 新增 `renderProfile: "auto" | "quality" | "compact"` 与曲排/旋转看台行栅格缓存。
- 新增组合森林 `VenueGroup` 与 `createAssemblyIndex`（网格吸附、边缘/中心对齐、凹多边形碰撞、`rejectCollisions`）。
- 求解器增加二人块下界剪枝。
- `@itagan/venue-three` 新增 `createTransformHandles`。

## [0.5.0-local.0] — 第四轮迭代（[`reviews/sdk-0.5.md`](reviews/sdk-0.5.md)）

- 总览新增 WebGL 2 `texSubImage2D` 128×128 分片上传（像素上传减少 99.3%–99.5%）；新增直排行栅格缓存（`row-raster.ts`）。
- 5 万 / 10 万席桌面直排持续平移与批量改色 P95 低于 20 ms（17.6–18.8 ms）。
- `SceneCommand` 支持 `objects`（`add`/`replace`/`remove`）与结构历史。
- 排座规则新增 `adjacent` / `nonadjacent`（显式 `neighbors`）与并查集分治。
- `createThreeEditor.beginDrag(ray, "component")` 支持单席与带稳定 `id` 桌面子件局部编辑。

## [0.4.0-local.0] — 第三轮迭代（[`reviews/sdk-0.4.md`](reviews/sdk-0.4.md)）

- 总览选中态独立图层绘制；同帧合并按矩形裁剪。
- `/scene` 新增多边形绘制扩展工具（`ObjectTool`，上限 512 顶点）。
- 排座新增桌组配额 `limits`；提供本机参考服务 `examples/solver/server.mjs` 与 `createRemoteSolver`。
- `@itagan/venue-three` 新增 `createThreeEditor`、异形拉伸与可选遮挡过滤 `occlusion`。

## [0.3.0-local.0] — 第二轮迭代（[`reviews/sdk-0.3.md`](reviews/sdk-0.3.md)）

- `/scene` 新增 `createSceneSession`、`createVisualFeed`。
- `/viewer` 引入可见分块绘制、标签/样式扩展与 `onPaint`。
- `/core` `Plan` 历史改为完整栈顶 + 前后缀差量（80 步与约 32 MiB UTF-16 预算）。
- `/seating` 新增 `priority`、`together`/`apart`、`createWorkerSolver`、`solveWorkerJob`。
- `@itagan/venue-three` 支持默认座椅/圆桌、外部实例化资产与屏幕标签投影。

## [0.2.0-local.0] — 第一轮迭代（[`reviews/sdk-next.md`](reviews/sdk-next.md)）

- 修复旋转站区重叠检测；统一 `parseVenueDocument` 错误结构；修正 `color`/`alpha` 覆盖与空间查询裁剪。
- 新增 `@itagan/venue-engine/scene`、`@itagan/venue-engine/seating`、`@itagan/venue-three`。
- 受控编辑器在仅修改选择/锁定时跳过几何重投影。

## [0.1.0-alpha.0 ~ 0.1.0-alpha.2]

- 拆出独立 `@itagan/venue-engine` 仓库，建立 VitePress 文档站与 Playground。
- 新增 `./core` 纯入口、小地图投影、`diffSeatStates` 与 `viewer.moveCenter`。
