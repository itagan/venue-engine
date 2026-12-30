# 模块划分与依赖方向

应用从 [14 个公开入口](./api)导入。仓库内有 9 个源码包，其中 6 个只在构建时使用。不要把内部 workspace 名写进应用依赖。

## 源码依赖

下表从底层到上层排列。第二列列出对应工作区声明的直接依赖，名称省略 `@itagan/venue-` 前缀。具体函数可能只用其中一部分。

| 内部模块 | 直接依赖 | 负责 |
|---|---|---|
| geometry | 无 | 角度、边界、空间索引与对齐原语 |
| placement | geometry | 从排块参数生成席位、拆分与合并 |
| model | geometry、placement | Plan 到文档的投影、校验、席位状态与同步 |
| interaction | geometry、placement | 手势、输入分发和对象操作 |
| core | model、placement、interaction | Plan 编辑、事务、历史与变更通知 |
| renderer | model、geometry、interaction、core、pixi.js | 画布、拾取、相机与绘制缓存 |

## 发布边界

- **Engine** 将内部实现打包为 12 个 ESM 入口。一个入口的依赖取决于实际导入路径。使用 `/profiles`、`/viewer`、`/objects` 或 `/editor` 需要 PixiJS。只做文档处理或查座时可以从根入口开始。
- **Seating** 通过同版本 Engine 的公共契约接入，提供求解、查找、预设与 Worker 客户端。服务端可以直接使用计算接口。
- **Three** 依赖同版本 Engine 和 Three.js。使用独立的场景对象时由宿主管理相机与渲染循环。`mountThreeVenue` 托管的对象通过挂载句柄释放。

页面若需要按需加载，在业务模块静态导入无画布接口，在客户端挂载时动态导入绘制入口。避免在同一首屏模块里又静态引用它。

```ts
import { createSceneSync } from "@itagan/venue-engine/scene";
import type { VenueDocument } from "@itagan/venue-engine";

export async function openView(host: HTMLElement, doc: VenueDocument) {
  const { createSceneViewer } = await import("@itagan/venue-engine/profiles");
  const viewer = createSceneViewer(doc);
  try {
    await viewer.mount(host);
    return { viewer, sync: createSceneSync(viewer) };
  } catch (error) {
    viewer.destroy();
    throw error;
  }
}
```

调用方负责在离开页面时执行 `viewer.destroy()`。若路由切换可能早于挂载完成，应在拿到结果后检查打开代次，立即销毁已经过期的实例。

## 如何验证边界

| 要检查的风险 | 仓库内验证方式 |
|---|---|
| 内部反向依赖、循环引用、跨包相对路径 | `node tests/package-boundaries.mjs` |
| 纯入口意外打入 PixiJS、宿主代码或独立工具 | `npm run build` 中的入口依赖检查 |
| 对外声明或打包文件与示例不一致 | `npm run docs:check` 与 `npm run test:pack` |
| 共享分块造成体积增长 | 构建后运行 `npm run test:budgets -- --details`，比较各入口的分块清单 |

[运行时数据流](./data-flow) · [性能预算](./performance) · [安装与依赖](./getting-started)
