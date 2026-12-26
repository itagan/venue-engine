# 快速入门与安装指南

本指南帮助你用最短路径跑通 `@itagan/venue-engine` 的数据生成、二维查看、排座求解与三维协同示例。历史验证基线为 **0.8.0-local.0**，当前 `package.json` 版本号为 **0.31.0-alpha.0**。

## 环境要求

- **Node.js**：推荐 Node 22+（历轮验证均在 Node 22.22.1 下执行）
- **包格式**：纯 ESM（`"type": "module"`），不支持 `require()`
- **浏览器**：支持 WebGL 2 的现代桌面/移动浏览器；SSR（Nuxt / Next）项目必须在客户端挂载后动态导入 `./viewer`、`./objects`、`./editor` 和 `@itagan/venue-three`
- **可选图形依赖**：
  - 二维渲染：`pixi.js >=8.14.0 <9`（仅 `./viewer`、`./objects`、`./editor` 需要）
  - 三维渲染：`three ^0.186.1`（仅 `@itagan/venue-three` 需要，TypeScript 建议配套 `@types/three@0.186.0`）

## 方式一：在 SDK 仓库内运行与自检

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

## 方式二：离线打包并安装到业务项目

在 SDK 仓库根目录生成离线 `.tgz` 包（不会发布至 npm）：

```bash
npm run build
npm pack --offline --ignore-scripts -w @itagan/venue-engine
npm pack --offline --ignore-scripts -w @itagan/venue-seating
npm pack --offline --ignore-scripts -w @itagan/venue-three
```

`@itagan/venue-engine` 发布到 npm 后，建议在同一条命令中同步安装/升级全部已使用的同版本包（避免 `peerDependencies` 精确锁定触发 `ERESOLVE`）：

```bash
npm install @itagan/venue-engine@0.30.0 @itagan/venue-seating@0.30.0
# 如需三维渲染一并追加：@itagan/venue-three@0.30.0
```

先在 SDK 根执行 `npm run pack:all -- --out ../.sdk-local/0.31.0-alpha.0`。联调本地改动时，按实际版本安装 tgz（下方假设两个仓库位于同一父目录，请将文件名替换为实际生成的版本号，当前为 `0.31.0-alpha.0`）：

```bash
npm install ../.sdk-local/0.31.0-alpha.0/itagan-venue-engine-0.31.0-alpha.0.tgz

# 需要排座求解、查座或排座预设时追加同版本排座包
npm install ../.sdk-local/0.31.0-alpha.0/itagan-venue-seating-0.31.0-alpha.0.tgz

# 需要二维画布时追加
npm install 'pixi.js@>=8.14.0 <9'

# 需要三维画布时追加（保持主包与三维包版本完全一致）
npm install ../.sdk-local/0.31.0-alpha.0/itagan-venue-three-0.31.0-alpha.0.tgz 'three@^0.186.1'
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

## 第一个示例：生成一排六席并定位首席

以下代码直接引用仓库中的 `examples/docs/venue.ts`。调用 `hall()` 会返回可编辑的 `Plan`、只读投影 `VenueDocument`、首席 `seatId` 和米制坐标。

<<< ../../examples/docs/venue.ts

> 每次重新调用 `block()` 会生成新的内部 ID。真实业务必须持久化源图 `Plan` 或 `VenueDocument`，并在后续会话中从同一份数据读取。

## 验证清单

完成安装后，建议按以下顺序做一次最小冒烟验证：

1. 在 Node 中调用 `hall()`，断言 `doc.seats.length === 6` 且 `doc.coordinates.unit === "m"`。
2. 若接入二维查看器，挂载到具有明确宽高的 DOM 容器，确认 `textureBudget().draws > 0` 且销毁后无残留 `<canvas>`。
3. 若接入三维视图，确保先 `handles.dispose()`、再 `editor.dispose()`，避免事件与 GPU 资源残留。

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
