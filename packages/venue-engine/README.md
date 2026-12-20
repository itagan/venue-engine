# @itagan/venue-engine

纯 ESM 场馆空间引擎，提供独立 TypeScript 类型声明。根入口可用于 Node 或浏览器，不加载 DOM、Vue 或 PixiJS；浏览器端在容器可用后按需导入 `./viewer`、`./objects` 或 `./editor`。

```ts
import { createViewer, toVenueDocument, type Plan, type VenueDocument } from "@itagan/venue-engine"

export async function show(container: HTMLElement, document: VenueDocument) {
  const { createPixiViewer } = await import("@itagan/venue-engine/viewer")
  const viewer = createPixiViewer(document, {
    labels: {
      companion: "C",
      emptyBlock: "-",
      standingCapacity: (name, capacity) => `${name} · ${capacity}`,
      canvasAriaLabel: "Venue seat map",
    },
  })
  viewer.onHover((id) => console.log("hover", id))
  viewer.onPick((id) => console.log("pick", id))
  await viewer.mount(container)
  return viewer
}

export async function edit(container: HTMLElement, data: Plan) {
  const { VenueEditor } = await import("@itagan/venue-engine/editor")
  const editor = new VenueEditor({ container, data })
  await editor.ready
  return editor
}

export function query(plan: Plan) {
  return createViewer(toVenueDocument(plan))
}
```

## 核心入口

- `@itagan/venue-engine`：`Plan` 读取、投影、基础校验、无界面状态机 `createViewer`
- `@itagan/venue-engine/viewer`：基于 PixiJS 8 的 WebGL 选座查看器（支持主题 `theme`、文案 `labels`、`drawSeat` / `drawSeatCanvas` 自定义渲染钩子、`onHover` / `onHoverEntity`、`onDoubleClick` / `onContextMenu`、`getCustomLayer()`、`camera` / `gesture` / `onBeforePick`）
- `@itagan/venue-engine/editor`：基于 PixiJS 8 的场馆编辑器 `VenueEditor`
- `@itagan/venue-engine/core`：无画布编辑核心 `createEditor` 与冲突校验
- `@itagan/venue-engine/geometry`：空间索引、包围盒、角度换算与多边形孔洞判定
- `@itagan/venue-engine/layout`：排块生成、拆排合排、扇形（`layout: "fan"`）与看台
- `@itagan/venue-engine/interaction`：无渲染依赖的手势状态机 `createGestures` 与制图工具
- `@itagan/venue-engine/objects`：对象编辑画布 `mountObjectEditor`（支持 `theme` 与 `labels`）
- `@itagan/venue-engine/scene`：场景快照、命令与历史、扩展插件、组合碰撞、状态流和 IndexedDB 确认修订
- `@itagan/venue-engine/seating`：排座求解、连续窗口、邻接链、人员分配、诊断、Worker 池与查座
- `@itagan/venue-engine/space`：三维空间几何与孔洞感知碰撞/视线检查

## 依赖说明

- **Node.js**：推荐 Node 22+（纯 ESM，不支持 `require()`）。
- **二维渲染（可选）**：`pixi.js >=8.14.0 <9`（仅 `./viewer`、`./objects`、`./editor` 需要）。
- **三维渲染（可选）**：`@itagan/venue-three`（独立包，需 `three ^0.186.1`）。

离开页面时调用 `destroy()`；同一容器切换模式时先销毁旧实例。编辑保存用 `editor.exportPlan()`，跨端查询用 `editor.exportDocument()`。票价、库存、人员资料、服务端写入和权限由宿主应用负责。

## 文档与示例

- 完整文档：https://itagan.github.io/venue-engine/
- 在线 Playground：https://itagan.github.io/venue-engine/playground/
- 源码仓库：https://github.com/itagan/venue-engine
