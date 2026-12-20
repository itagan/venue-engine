# 模块划分与依赖关系

仓库采用 npm workspaces 管理，内部按职责拆分为 9 个子包，对外收敛为三个可安装的 ESM 包：`@itagan/venue-engine`（主包，多入口）、`@itagan/venue-seating`（轻量会场排座封装包）和 `@itagan/venue-three`（独立三维适配包）。所有入口均设置 `"sideEffects": false`，支持按需导入与 Tree-Shaking。

## 内部子包（`packages/*`）

| 子包目录 | 内部包名 | 核心职责 | 允许依赖 |
|---|---|---|---|
| `packages/venue-geometry` | `@itagan/venue-geometry` | 旋转变换、椭圆/路径采样、均匀网格空间索引、视口裁剪、小地图投影、标尺与测距 | 无（零依赖） |
| `packages/venue-placement` | `@itagan/venue-placement` | 参数化排块生成、弧形/扇形/椭圆/看台布局、拆排与合排、编号与稳定 `seatId` | `@itagan/venue-geometry` |
| `packages/venue-model` | `@itagan/venue-model` | `Plan` / `VenueDocument` 类型、`toVenueDocument`、校验解析、`SeatStateStore`、无界面 `createViewer`、站区重叠检测 | `@itagan/venue-geometry`、`@itagan/venue-placement`（仅文档投影层） |
| `packages/venue-interaction` | `@itagan/venue-interaction` | 无渲染手势状态机（平移/双指缩放）、对象拖动/旋转/吸附预览、辅助线与制图工具 | `@itagan/venue-geometry` |
| `packages/venue-core` | `@itagan/venue-core` | 无画布编辑器状态机（`createEditor`）、差量快照历史（`history.ts`）、校验与冲突检查 | `@itagan/venue-model`、`@itagan/venue-interaction` |
| `packages/venue-renderer` | `@itagan/venue-renderer` | PixiJS 渲染器：只读查看器（`viewer.ts`）、受控对象编辑器（`objects.ts`）、离线设计器（`sdk.ts`）、总览/详情分块缓存、WebGL 分片上传 | `pixi.js`（可选 peer）、`@itagan/venue-model`、`@itagan/venue-geometry`、`@itagan/venue-interaction` |
| `packages/venue-engine` | `@itagan/venue-engine` | 对外聚合主包：新增 `scene`、`seating`、`assembly`、`session`、`checkpoints`、`drawing`、`components`、`rules`、`runs`、`pair-matching`、`worker`、`solid` | 以上各内部子包 |
| `packages/venue-three` | `@itagan/venue-three` | 对外独立三维适配包：`createThreeVenue`、`createThreeEditor`、`createTransformHandles` | `@itagan/venue-engine`（peer）、`three`（peer） |
| `packages/venue-seating` | `@itagan/venue-seating` | 轻量会场排座封装包：宿主命名预设工厂（`createRowBlock`、`createRoundTable`、`createRectTable`、`createStandingZone`、`createStage`）与排座 API 重导出 | `@itagan/venue-engine`（peer） |

## 对外导出入口与构建边界

`packages/venue-engine/vite.config.ts` 内置了 `check-entry-boundaries` 插件，在每次构建时强制校验依赖图，防止跨层污染：

| 导入路径 | 运行环境 | 禁止引入的依赖 | 典型用途 |
|---|---|---|---|
| `@itagan/venue-engine` | Node / 浏览器 | `pixi.js`、`venue-renderer`、`venue-core/editor` | `Plan` 读取、投影、基础校验、状态差量、无界面索引 |
| `@itagan/venue-engine/core` | Node / 浏览器 | `pixi.js`、`venue-renderer` | 无画布编辑状态机、撤销重做、冲突校验 |
| `@itagan/venue-engine/geometry` | Node / 浏览器 | `pixi.js`、`venue-placement`、`venue-core`、`venue-model/document` | 空间索引、包围盒、坐标换算、小地图投影 |
| `@itagan/venue-engine/layout` | Node / 浏览器 | `pixi.js`、`venue-model`、`venue-core` | 排块、扇形、看台、拆合排 |
| `@itagan/venue-engine/interaction` | Node / 浏览器 | `pixi.js`、`venue-placement`、`venue-core` | 手势与制图算法 |
| `@itagan/venue-engine/scene` | Node / 浏览器（IndexedDB 可选） | `pixi.js`、`venue-placement`、`venue-core`、`venue-model/document` | 不可变快照、命令会话、组合碰撞、插件、序列化、状态流 |
| `@itagan/venue-engine/seating` | Node / 浏览器 / Worker | `pixi.js`、`venue-placement`、`venue-core`、`venue-model/document` | 排座求解、连座滑窗、诊断、查座、Worker 客户端 |
| `@itagan/venue-engine/viewer` | 浏览器（需 `pixi.js`） | `venue-placement`、`venue-core`、`venue-model/document` | 高性能二维只读选座查看器 |
| `@itagan/venue-engine/objects` | 浏览器（需 `pixi.js`） | `venue-placement`、`venue-core`、`venue-model/document` | 无状态受控对象编辑器 |
| `@itagan/venue-engine/editor` | 浏览器（需 `pixi.js`） | — | 自带撤销栈的离线场馆设计器 |
| `@itagan/venue-engine/space` | Node / 浏览器 | 仅允许 `venue-geometry` 与 `solid.ts` | 纯几何原语、`SpatialPolicy` 策略辅助函数与 2D/2.5D `checkSightlines` |
| `@itagan/venue-seating` | Node / 浏览器 / Worker | 无 Pixi/Three 依赖 | 会场排座预设工厂（宿主显式命名）与排座求解重导出 |
| `@itagan/venue-three` | 浏览器（需 `three`） | 不反向打包主包运行时 | 三维查看、编辑、变换手柄 |


## 构建时与编译期强校验规则

1. **禁止引入业务与框架代码**：任何 SDK 模块若导入 `/apps/`、`/@ep/scenarios/`（宿主业务包路径）或 `vue`、`react`、`element-plus`、`vant`，构建直接报错。
2. **禁止反向依赖渲染库**：除 `./viewer`、`./objects` 和 `./editor` 外，其余所有入口均不得间接加载 `pixi.js` 或 `venue-renderer`。
3. **源码级边界与分层编译**：`tests/package-boundaries.mjs` 校验 `@itagan/venue-*` 依赖白名单、相对路径越界、外部渲染库与循环依赖；`packages/tsconfig.refs.json` 通过 `tsc -b` 提供编译期 project references 约束。
4. **体积与性能预算**：`tests/budgets.mjs`（对照 `reviews/budgets.json`）在 `npm test` 中校验各入口 gzip 体积（+10%）及 CPU 校准性能比值（3×）。
5. **禁止类型泄露**：主包与三维包均通过 `rollup-plugin-dts` 或 `tsc` 输出独立 `.d.ts`，确保消费端无需内部 workspace 提升。

## 单符号按需加载体积参考

基于 `reviews/sdk-0.3.md` 与 `reviews/sdk-architecture.md`（Node v22.22.1，macOS arm64，Vite 消费样本，gzip 字节，`pixi.js` 为 external）：

| 单符号样本 | gzip 体积 | 说明 |
|---|---:|---|
| `seatId` | 126 B | 纯布局工具 |
| `pointDistance` | 144 B | 纯几何工具 |
| `createViewer` | 1,729 B | 无界面查看器（0.3 采样；0.1 为 1,196 B） |
| `toVenueDocument` | 4,879 B | 文档投影（0.1 采样） |
| `createPixiViewer` | 13,177 B | 二维渲染查看器（不含外部 `pixi.js`） |
| `mountObjectEditor` | 14,043 B | 受控编辑器（0.1 采样，不含外部 `pixi.js`） |
| `VenueEditor` | 30,210 B | 离线设计器（0.1 采样，不含外部 `pixi.js`） |

> 若单入口 gzip 体积在后续迭代中增长超过 10% 且超过 1 KiB，或引入新的 `peerDependencies`，需在当轮评审中单独复核。

## 交叉引用

- [SDK 整体架构设计](./architecture)
- [完整公共 API 参考手册](./api)
- [高性能调优与 GPU 资源管理指南](./performance)
