# 安装与最小示例

::: warning 高速迭代阶段 · API 尚未稳定
项目目前处于 **0.x 高速迭代与持续优化阶段，API 尚未达到稳定版本**。公开入口、接口签名、配置、默认行为和数据契约仍可能演进，包括向后不兼容的调整。建议锁定已验证的精确 SDK 版本，同时对齐使用的 Engine、Seating 和 Three 包；升级前查阅版本记录与迁移说明并在测试环境复验、保留原始场馆数据和锁文件。 请参阅[升级与回退](./migration)。
:::

Venue Engine 是数字场馆空间引擎，初次接入建议先读[定位与能力](./overview)，再根据空间建模、二维选座、三维、会务分座或非座位空间搭建的需要选择入口。

SDK 使用 ESM，推荐 Node.js 22。下例适用于 npm 已发布的 `0.48.0`。先按需安装，再运行本页示例。

## 从 npm 安装

只做读图、投影和逻辑查询时安装主包即可。

```bash
npm install --save-exact @itagan/venue-engine@0.48.0
```

使用二维场景和排座时，可在一次安装中对齐依赖。

```bash
npm install --save-exact @itagan/venue-engine@0.48.0 @itagan/venue-seating@0.48.0 'pixi.js@>=8.14.0 <9'
```

- `/viewer`、`/profiles`、`/editor`、`/objects` 使用 PixiJS。在 SSR 应用中把画布模块放在客户端挂载阶段动态导入。
- 使用三维时在同一次安装中加入 `@itagan/venue-three@0.48.0` 与 `'three@^0.186.1'`。TypeScript 项目可安装 `@types/three@0.186.0`。
- Seating 与 Three 都要求精确匹配 Engine 版本。升级时一次安装所有已用的 SDK 包。用 `npm ls @itagan/venue-engine @itagan/venue-seating @itagan/venue-three` 检查重复版本。

## 第一个示例：生成一排六席并定位首席

以下代码直接引用仓库中的 `examples/docs/venue.ts`。调用 `hall()` 会返回可编辑的 `Plan`、只读投影 `VenueDocument`、首席 `seatId` 和米制坐标。

<<< ../../examples/docs/venue.ts

> 每次重新调用 `block()` 会生成新的内部 ID。真实业务必须持久化源图 `Plan` 或 `VenueDocument`，并在后续会话中从同一份数据读取。

## 验证清单

完成安装后，建议按以下顺序做一次最小冒烟验证：

1. 在 Node 中调用 `hall()`，断言 `doc.seats.length === 6` 且 `doc.coordinates.unit === "m"`。
2. 若接入二维查看器，挂载到具有明确宽高的 DOM 容器，确认 `textureBudget().draws > 0` 且销毁后无残留 `<canvas>`。
3. 若接入三维视图，确保先 `handles.dispose()`、再 `editor.dispose()`，避免事件与 GPU 资源残留。

## 在 SDK 仓库内运行与自检

```bash
npm ci
npm ci --prefix examples/docs
npm run docs:check
npm run docs:dev
```

`docs:check` 会构建三个包、核对 14 个入口、构建 VitePress 文档，并对 `examples/docs` 进行 TypeScript 类型检查，并在 Chrome 中运行全部文档示例。看到页面输出“通过”即表示当前示例与运行时导出一致。

若只需打开文档示例页面，构建 SDK 后执行：

```bash
npx --no-install vite examples/docs
```

## 离线安装和本地联调

本地联调可直接使用离线包。需要自行构建时，先在 SDK 根执行 `npm run pack:all -- --out ../.sdk-local/0.49.0-rc.2`。联调本地改动时，按实际版本安装 tgz（下方假设两个仓库位于同一父目录，请将文件名替换为实际生成的版本号，当前为 `0.49.0-rc.2`）：

```bash
# 只保留项目使用的包与渲染依赖，已使用的 SDK 包一起升级
npm install ../.sdk-local/0.49.0-rc.2/itagan-venue-engine-0.49.0-rc.2.tgz \
  ../.sdk-local/0.49.0-rc.2/itagan-venue-seating-0.49.0-rc.2.tgz \
  ../.sdk-local/0.49.0-rc.2/itagan-venue-three-0.49.0-rc.2.tgz \
  'pixi.js@>=8.14.0 <9' 'three@^0.186.1'
```

::: tip 本地源码/产物 Vite 联调（动态生成 alias）
如需通过 Vite `resolve.alias` 直连本地 `venue-engine` 构建产物而不想手写维护全部子路径，可直接复用仓库内置的 `scripts/local-aliases.mjs`（自动从三个包的 `package.json#exports` 动态生成）：

```ts
import { createLocalVenueAliases } from "../venue-engine/scripts/local-aliases.mjs";

export default defineConfig({
  resolve: {
    alias: process.env.VITE_LOCAL_VENUE_ENGINE
      ? createLocalVenueAliases("../venue-engine")
      : [],
  },
});
```

以相同版本号反复覆盖安装本地 `.tgz` 后，如果开发服务器仍执行旧模块，请重启 Vite 并携带 `--force` 或清理 `node_modules/.vite` 预打包缓存。
:::

## 下一步阅读

| 目标 | 推荐文档 | 数据起点 |
|---|---|---|
| 10 分钟开箱接入 2D + 3D + 查座 | [10 分钟开箱接入配方](./quick-integration) | `VenueDocument` |
| 了解整体架构与边界 | [SDK 整体架构设计](./architecture)、[模块划分与依赖关系](./modules) | — |
| 掌握坐标约定与字段结构 | [数据模型与坐标系](/model) | `Plan` / `VenueDocument` |
| 构建二维设计器与受控编辑 | [二维场馆设计器开发指南](./editing)、[命令系统与历史记录](./commands) | `Plan` 或 `SceneSnapshot` |
| 接入高性能二维选座 | [二维选座查看器开发指南](./viewer)、[娱乐演出完整案例](./show) | `VenueDocument` + 场次状态 |
| 接入智能排座与查座 | [智能排座算法与规则配置](./seating)、[查座、搜索与空间定位](./lookup) | `AllocationRequest` |
| 接入三维与双视图协同 | [三维 SDK 开发指南](./three)、[二维三维协同开发指南](./sync-2d-3d) | 同一份 `SceneSnapshot` |
| 在 Vue / React / 原生 TS 中使用 | [框架接入示例](./frameworks) | 有尺寸的 DOM 容器 |
| 查阅全部导出与完整签名 | [完整公共 API 参考手册](./api) | — |
