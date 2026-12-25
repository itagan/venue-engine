# SDK 整体架构设计

`@itagan/venue-engine` 是面向演出选座与会议会场编排的通用空间引擎。核心设计目标是在不绑定任何 UI 框架（Vue / React）和后端业务域的前提下，为二维设计器、二维选座查看器、智能排座求解器和三维适配器提供一致的空间快照与交互契约。

::: info 当前版本与核验说明
历史评审报告（`reviews/sdk-0.3.md` 至 `reviews/sdk-0.8.md`）记录了 **0.2.0-local.0 至 0.8.0-local.0** 七轮本地重构与验收结果。当前工作区 `packages/venue-engine/package.json`、`packages/venue-seating/package.json` 与 `packages/venue-three/package.json` 版本为 **0.22.0-alpha.0**（alpha 预发布版），`./space` 入口已由 `src/space.ts` 与 `src/solid.ts` 实现，独立寻路子入口 `./routing` 由 `src/routing.ts` 实现，排座求解器已物理独立至 `@itagan/venue-seating`。本文档以当前仓库真实源码和类型声明为准。
:::

## 分层与职责边界

判断一个字段或逻辑应该放在 SDK 还是宿主业务层，可以先问两个问题：更换场次后是否仍然成立？换成另一套票务或会务系统后，字段是否仍具有相同含义？

| 数据 / 能力 | 所在层 | 生命周期与所有者 |
|---|---|---|
| 场地宽深、轮廓、过道、无障碍、陪同属性 | `VenueDocument`（几何文档） | 跨场次复用，由 SDK 校验与投影 |
| 排块参数、座号规则、隐藏槽位、样式组 | `Plan`（编辑源） | 仅存在于演出参数化设计器，单向投影为 `VenueDocument` |
| 颜色、透明度、角标、临时标记 | `SeatVisualState` / `SeatOverlay` | 场次/活动视图状态，宿主映射后经补丁注入 |
| 人员 ID、候选席位、成本、限额、邻接图 | `AllocationRequest` | 单次排座请求，宿主构造并复验 |
| 票档价格、库存、锁座、支付、实名、部门级别、权限 | 宿主应用与服务端 | 绝不进入共享空间文档，宿主按白名单投影 |

## 数据流与依赖方向

```text
演出宿主 → Plan ── toVenueDocument() ──┐
会务宿主 → 宿主米制场地适配器 ─────────┴→ VenueDocument（schemaVersion: 1）
                                          ├→ 无界面查询 / 几何计算（. / ./geometry）
                                          ├→ SceneSnapshot（含 geometryRevision）
                                          │    ├→ 二维查看器（./viewer）
                                          │    ├→ 受控编辑器（./objects）
                                          │    ├→ 组合、碰撞与避让（./scene）
                                          │    └→ 三维查看 / 编辑 / 手柄（@itagan/venue-three）
宿主名单 + 规则 + 候选 → @itagan/venue-seating → AllocationPreview → 宿主复验与提交
场次增量状态 → 宿主映射 → VisualFeed ─────────→ Pixi 查看器或自建状态桥接器
```

- **纯数据与算法层**：根入口 `.`、`./geometry`、`./layout`、`./interaction`、`./core`、`./scene`、`./space`、`./routing` 与独立包 `@itagan/venue-seating` 均可在 Node.js 22 中无浏览器运行，不引入 DOM、PixiJS 或 Three.js。
- **二维渲染层**：`./profiles`（通用规模档位、声明式实体注册表与虚拟标记）、`./viewer`（只读查看）、`./objects`（受控无状态编辑）、`./editor`（自带撤销栈的离线设计器）依赖可选 peer `pixi.js >=8.14.0 <9`。
- **三维适配层**：独立包 `@itagan/venue-three` 依赖同版本 `@itagan/venue-engine` 与 `three ^0.186.1`。相机、WebGL 上下文、渲染循环和降级 UI 归宿主持有。

## 核心架构决策

1. **单向投影而非双向反推**：`toVenueDocument(plan)` 是单向投影，不能从扁平座位数组反推扇区参数、桌位模板或编辑历史。编辑源仍由各宿主保存。`Plan` 内部使用绘图单位（由 `metersPerUnit` 控制换算比例），而 `VenueDocument` 及 `rebuildEntityFromParametric`（含 `rows` 的 `extra` 与各参数化生成器）统一在世界米制坐标系下工作。
2. **静态几何与动态状态分离**：售出、锁定、已分配等高频变更通过 `SeatStateStore` 与 `patchSeatStates` 增量下发，不改写 `VenueDocument` 或触发几何重投影。
3. **修订与身份解耦**：显示名称、座号和实例下标不参与身份判断；跨视图、跨端协作一律以 `documentId`、`geometryRevision` 和稳定 `seatId` / `entityId` 为准。
4. **可组合插件与零硬编码 UI**：通过 `createExtensions()` 按实例注入校验、样式、标签和多边形绘制工具，宿主负责逆序释放。
5. **独立求解与预览隔离**：`@itagan/venue-seating` 只返回 `AllocationPreview` 预览解；权限、原子写入和跨用户并发锁永远由宿主服务端裁决。

## 已知耦合与架构边界

- `VenueEntity.kind` 内置 `"object" | "rows" | "table" | "standing" | "stage" | "text" | "boundary"`，并支持以 `x-` 为前缀的命名空间自定义类型（如 `x-pillar`，需携带 `extension` 元数据且宽深大于 0）。
- 多边形实体支持可选 `holes?: Position3[][]` 内孔洞，覆盖校验、几何命中、会话变换、Pixi `.cut()`、Overview `evenodd`、拾取穿透、Three.js `Shape.holes` 挤出以及 `./space` / `./assembly` 的孔洞感知碰撞、净距与视线检测。
- `@itagan/venue-seating` 提供 `createSolverRegistry` 支持按优先级与条件路由可插拔求解后端，所有返回结果均强制经 `validatePreview` 复验。
- 部分渲染分支仍依赖“矩形”“舞台”等中文存储值，修改界面文案时必须保留原存储值。
- 目前**不支持**：非 `x-` 前缀的任意实体类型注册、任意着色器注入、通用业务规则脚本、跨设备实时协同（CRDT/OT）或内置后端事务存储。

## 每轮迭代文档同步与验收规范

从 0.9 起，每轮 SDK 迭代在合并前必须同步更新以下内容，并通过自动化验证：

- SDK 源码与类型声明（`packages/*`）
- 公共 API 参考手册（`docs/guide/api.md` 及 `docs/reference/*.md`）
- 专题使用教程（`docs/guide/*.md`）
- 可执行示例代码（`examples/docs/*.ts`）
- 架构设计文档（本页及 [模块划分与依赖关系](./modules)）
- 版本变更记录（仓库根 `CHANGELOG.md` 与 [CHANGELOG](/changelog)）
- 重构及验证报告（保留 `reviews/` 历史报告并新增当轮报告）
- 性能测试数据（`reviews/sdk-*-metrics.json`）

每轮完成后执行：

```bash
npm run docs:sync      # 构建并校验/同步 docs/reference/*.md
npm run docs:check     # 构建文档、校验示例 TypeScript 类型并在浏览器运行示例
npm run verify         # 类型检查（含 project references）、单测、边界、预算、离线打包
npm run test:viewer-e2e # 浏览器 WebGL 实测（holes、hover、overview、burst、定制 API）
```

## 相关文档

- [模块划分与依赖关系](./modules)
- [数据模型与坐标系](/model)
- [二维三维协同开发指南](./sync-2d-3d)
- [破坏性变更及迁移说明](./migration)

### 渲染调度与恢复

演出编辑器、对象编辑器和 2D 查看器使用同一按需帧队列。每个实例最多挂起一帧，绘制中产生的更新进入下一帧，销毁后不接受新请求。查看器的 viewer-camera 管理缩放限制、适配和容器尺寸变化，viewer-pipeline 管理可见性、WebGL 丢失和恢复。恢复后首帧绘制成功才通知 onContextRestored。绘制失败经 onRenderError 交给宿主处理，避免失败时持续重试。
