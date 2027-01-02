# Venue Engine SDK

**构建真实空间，连接数字场馆。**

> [!IMPORTANT]
> 项目目前处于 **0.x 高速迭代与持续优化阶段，API 尚未达到稳定版本**。公开入口、接口签名、配置、默认行为和数据契约仍可能演进，包括向后不兼容的调整。建议锁定已验证的精确 SDK 版本，同时对齐使用的 Engine、Seating 和 Three 包；升级前查阅版本记录与迁移说明并在测试环境复验、保留原始场馆数据和锁文件。 详见[升级与回退](docs/guide/migration.md)。

Venue Engine 是面向数字场馆的开源空间引擎，提供物理与虚拟空间元素建模、分层渲染、2D / 3D 可视化与交互能力，重点面向影院、演出场馆的选座，以及会务会场的布局、智能排座和分座，并适用于展会、展馆及多功能活动场地等非座位空间搭建与展示。

- 空间模型：房间、楼层、区域、舞台、桌椅、通道、自定义对象与标注。
- 分层呈现：实体图层、二维世界层与屏幕层、标注及动态业务状态；基于共享米制文档适配二维与三维视图。
- 编辑、交互与计算：布局设计、空间查询、定位、约束排座与查座。

SDK 提供带 TypeScript 声明的 ESM 包。只做几何计算、排座或查座时，可以直接在 Node.js 中运行，无需加载 PixiJS、Three.js 或 UI 框架。详见[定位与能力](docs/guide/overview.md)及[当前能力与验收边界](docs/guide/roadmap.md)。

**npm 正式版 0.50.0** · [官网 / 在线文档](https://itagan.github.io/venue-engine/) · [English](https://itagan.github.io/venue-engine/en/) · [Playground](https://itagan.github.io/venue-engine/playground/) · [API 参考](docs/guide/api.md) · [更新记录](CHANGELOG.md) · [升级与回退](docs/guide/migration.md)

## 开源参考应用：Easy Events

Easy Events 是基于 Venue Engine 的开源座位设计与选座参考应用，包含 PC 设计器和 H5 观众端。

- [GitHub 开源仓库](https://github.com/itagan/easy-events)
- [PC 座位设计器（GitHub Pages）](https://itagan.github.io/easy-events/)
- [H5 观众选座（GitHub Pages）](https://itagan.github.io/easy-events/h5/)

在线部署为纯前端 Mock 演示，数据保存在本地，不提供真实后端或跨设备数据同步。生产业务仍需宿主自行实现与校验。

## 开源参考应用：智能会场排座平台

智能会场排座平台使用 Venue Engine 搭建会场、按规则试排座位，并为参会者提供现场查座和路线引导。

[智能会场排座平台开源仓库](https://github.com/itagan/smart-seating-platform) · [PC 会场管理](https://itagan.github.io/smart-seating-platform/) · [H5 现场查座](https://itagan.github.io/smart-seating-platform/h5/)。两个静态演示各自使用模拟数据。

## 选择安装方式

推荐使用 Node.js 22。按需要安装下列组合。排座包和三维包都要求主包版本完全匹配，升级时请一次更新项目用到的所有 SDK 包。

| 目标 | 安装命令 |
| --- | --- |
| 建模、查询、几何计算与寻路 | `npm i -E @itagan/venue-engine@0.50.0` |
| 二维查看与编辑 | `npm i -E @itagan/venue-engine@0.50.0 'pixi.js@>=8.14.0 <9'` |
| 排座求解、连座与查座 | `npm i -E @itagan/venue-engine@0.50.0 @itagan/venue-seating@0.50.0` |
| 三维查看与编辑 | `npm i -E @itagan/venue-engine@0.50.0 @itagan/venue-three@0.50.0 'three@^0.186.1'` |

## 从一排六席开始

只安装主包即可运行。将以下代码保存为 `hall.mjs`，执行 `node hall.mjs`，可以看到座位数、首席 ID 和以米为单位的位置。

```js
import { createViewer, toVenueDocument } from "@itagan/venue-engine";
import { block } from "@itagan/venue-engine/layout";

const rows = block("rows", "A", 10, 20, "main", { rows: 1, cols: 6 });
const plan = {
  version: 1,
  id: "demo",
  name: "示例厅",
  metersPerUnit: 0.03,
  bands: [{ id: "main", name: "标准席", color: "#21877e" }],
  areas: [{ id: "floor", name: "首层", elevation: 0, blocks: [rows] }],
};

export const doc = toVenueDocument(plan);
const query = createViewer(doc);
try {
  const seatId = doc.seats[0].id;
  console.log(doc.seats.length, seatId, query.focusSeat(seatId));
} finally {
  query.destroy();
}
```

`Plan` 保存可继续编辑的布局参数，`toVenueDocument` 将它投影为米制的 `VenueDocument`。每次调用 `block()` 都会生成新的内部 ID。已有业务引用座位时，请[持久化源图并保留稳定 ID](docs/guide/persistence.md)，避免每次打开页面都重新生成座位。

### 在浏览器中显示同一份数据

安装上表的二维组合，在 Vite 等支持 ESM 的项目中使用。页面中放置 `<div id="venue" style="height: 360px"></div>`，将下面的入口文件与 `hall.mjs` 放在同一目录。

```js
import { doc } from "./hall.mjs";
import { createSceneViewer } from "@itagan/venue-engine/profiles";

const viewer = createSceneViewer(doc, { profile: "auto" });
await viewer.mount(document.getElementById("venue"));
viewer.fit({ padding: 16 });
```

组件卸载或页面切换时调用 `viewer.destroy()` 释放画布与渲染资源。使用服务端渲染时，在客户端挂载阶段动态导入画布模块。参见 [Vue 和 React 接入](docs/guide/frameworks.md)及[二维查看器指南](docs/guide/viewer.md)。

## 按任务选择入口

主包提供 12 个公开入口。下表的子路径均接在 `@itagan/venue-engine` 后面，例如 `@itagan/venue-engine/layout`。

| 任务 | 入口 | 用法 |
| --- | --- | --- |
| 读图、投影与查询 | 根入口 | 用 `toVenueDocument` 转换布局，用 `createViewer` 在无画布环境查询座位 |
| 维护场景与修订 | `/scene` | [不可变快照、位姿命令、状态流和插件生命周期](docs/guide/scene.md) |
| 生成与计算布局 | `/layout`、`/geometry` | 生成排块、看台和边界填充，计算旋转、裁剪和空间索引 |
| 编辑数据与处理输入 | `/core`、`/interaction` | 无界面编辑事务、校验、框选、对齐与吸附 |
| 空间分析与导航 | `/space`、`/routing` | [检查净距、视线遮挡和跨楼层避障路径](docs/guide/space.md) |
| 二维查看 | `/profiles`、`/viewer` | 用 `createSceneViewer` 选择规模档位，或用 `createPixiViewer` 直接配置渲染 |
| 宿主管理编辑状态 | `/objects` | [受控对象编辑、预览、标记投影和视口控制](docs/guide/editing.md) |
| SDK 管理编辑状态 | `/editor` | [使用 VenueEditor 管理工具、选区与编辑历史](docs/guide/editing.md) |

二维的四个入口 `/profiles`、`/viewer`、`/objects` 和 `/editor` 使用 PixiJS。排座与三维分别从独立包导入，详见[排座与约束](docs/guide/seating.md)、[Worker 与远程求解](docs/guide/worker.md)、[Three.js 接入](docs/guide/three.md)和[二维与三维状态同步](docs/guide/sync-2d-3d.md)。

SDK 维护几何、稳定 ID 和场景修订。库存、价格、订单、人员分配结果的确认和并发保存由宿主处理。参见[架构与职责](docs/guide/architecture.md)、[数据流与修订](docs/guide/data-flow.md)和[状态恢复](docs/guide/state-machines.md)。

## 从 0.47 升级到 0.48

旧图无需批量迁移。升级前保留原始场馆数据和依赖锁文件，重点检查以下场景。

- **排号与文字**　数字排号可复用座号字形图集，短排号、区名和陪同标记会按显示密度调整采样。需要自定义内容、外部投影或世界与屏幕坐标自绘时，参见[文字与图层设计](docs/guide/label-design.md)。
- **多边形参考区**　从 `/core` 导入 `featurePolygon`，用世界坐标系中的米制 `{ x, z }` 点列定义轮廓。二维编辑支持移动、缩放与顶点拖动。启用保存前验证 `outline`、`style`、`showLabel` 和 `locked` 能完整往返。旧版二维渲染器只显示外接矩形，Three 可加载文档，暂不绘制该轮廓。
- **座距与大场馆**　根入口新增 `getSeatPitchStats`，没有有效相邻列时返回 `undefined`。Viewer 复用排号分组索引，compact 模式优化了部分小型矢量分块的绘制。建议在目标设备上复测缩放停稳、长帧和纹理占用，详见[性能与真机测试](docs/guide/performance.md)。

## 仓库开发

三个发布包位于 [packages](packages/)。内部 workspace 仅用于构建，应用应使用公开入口。[模块划分](docs/guide/modules.md)说明依赖方向，[贡献指南](CONTRIBUTING.md)列出分支、提交及性能对照流程。

```bash
npm ci
npm ci --prefix examples/docs
npx playwright install chromium
npm run verify
```

浏览器检查还需要本机安装 Chrome。常用命令如下。

| 命令 | 用途 |
| --- | --- |
| `npm run build`、`npm run typecheck` | 构建三个包，检查源码和测试类型 |
| `npm run test:unit`、`npm run test:vitest` | 运行 Node 与 Vitest 测试 |
| `npm run test:pack`、`npm run test:viewer-e2e` | 验证离线安装、导出与浏览器交互 |
| `npm run verify:scenarios` | 构建并运行 SDK 独立浏览器场景。跨版本对照与联调范围见 [SDK 自验与宿主验收](CONTRIBUTING.md#sdk-自验与宿主验收) |
| `npm run test:budgets -- --details` | 查看各入口的体积、依赖和预算余量 |
| `npm run device:lan` | 在同一局域网的手机上打开性能测试页 |
| `npm run docs:sync`、`npm run docs:check` | 更新 API 参考，构建文档并验证示例 |
| `npm run lint`、`npm run format:check` | 检查代码规范与格式 |
| `npm run pack:all` | 核对三包元数据并生成本地 tgz |

## 发布

1. 同步三包版本与主包 peer 约束，执行 `npm install --package-lock-only` 和 `npm run docs:sync`，更新版本说明并核对[体积预算](reviews/budgets.json)。
2. 运行 `npm run verify:release` 完成静态检查、构建、测试、覆盖率、严格 peer 联装、体积性能预算、浏览器、文档和打包验证。该命令不会上传 npm。
3. 合并到 `main` 后，推送与三包版本一致的标签以触发[发布工作流](.github/workflows/publish.yml)。工作流也支持手动触发。

```bash
version=$(git show main:packages/venue-engine/package.json | node -p "JSON.parse(require('fs').readFileSync(0)).version")
git tag "v$version" main
git push --atomic origin main "refs/tags/v$version"
```

正式版使用 `latest`，预发布版分别使用 `alpha`、`beta` 或 `rc`。[发布脚本](scripts/publish.mjs)先核对已有版本的完整性和渠道，仅对明确返回 E404 的缺失版本执行发布。遇到仓库同步延迟时，先核实三包状态，再重跑同一版本的工作流。不要用旧标签覆盖新渠道。
