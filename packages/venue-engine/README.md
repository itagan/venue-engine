# @itagan/venue-engine

内部 ESM 包，提供独立类型声明。根入口可用于 Node 或浏览器，不加载 DOM、Vue 或 PixiJS。浏览器端在容器可用后按需导入编辑或查看入口。

```ts
import { createViewer, toVenueDocument, type Plan, type VenueDocument } from "@itagan/venue-engine"

export async function show(container: HTMLElement, document: VenueDocument) {
  const { createPixiViewer } = await import("@itagan/venue-engine/viewer")
  const viewer = createPixiViewer(document)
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

编辑保存用 `editor.exportPlan()`，跨端查询用 `editor.exportDocument()`。只读查询可用 `getSeat(id)`、`select(ids)`、`focusSeat(id)`。浏览器调用 `viewer.pick(pointerEvent)` 获得座位或站区 ID，由宿主判断可选性。离开页面调用 `destroy()`。同一容器切换模式时先销毁旧实例。0.8.0-local.0 仅本地联调，暂未发布。

旧调用方改用 `show(container, toVenueDocument(plan))`。已有快照的应用直接传入 VenueDocument，无需引入编辑器。Viewer 支持旧版 v1 快照的缺省样式。

```ts
import { local, world } from "@itagan/venue-engine/geometry"
import { block, seats } from "@itagan/venue-engine/layout"

const rows = block("rows", "A", 10, 20, "main", { rows: 3, cols: 8 })
const point = world(rows, seats(rows)[0])
const localPoint = local(rows, point)
```

以上两个入口可在 Node 22 和浏览器使用。创建排块需要 crypto.randomUUID。

浏览器 Viewer 内置单击、单指平移与双指缩放。宿主可用 `const off = viewer.onPick(id => console.log(id))` 接收点击命中的座位或站区 ID，执行 `off()` 移除监听。拖动、双指和取消不会触发点击。Editor 的单指操作使用当前工具。两者均支持 `scale(factor)`、`fit()` 和 `zoom` 百分数。

自定义渲染器可从 `@itagan/venue-engine/interaction` 导入 `createGestures`。将 Pointer Events 交给返回的 begin、move、end、cancel。camera 回调提供旧中点 from、新中点 to 及缩放因子 factor，宿主需保持 from 对应的世界点在变换后投影到 to。已有 Viewer 或 Editor 实例无需重复绑定。

初始图、模板、推荐策略和场景数据转换由宿主提供。

`@itagan/venue-engine/objects` 提供 mountObjectEditor，支持拖动、旋转、框选、增减多选与吸附。命令和历史归宿主管理。无渲染依赖的 objectGesture 从 `@itagan/venue-engine/interaction` 导入，生命周期和坐标约定见 docs/sdk.md。

对象编辑器可通过 tools 与 draft 回调启用空间矩形、标尺、测量、微调、智能参考线与标签避让。纯几何命中、约束和标签排布也能从 `@itagan/venue-engine/interaction` 单独使用。详见 docs/sdk.md 的“可选制图工具”。

## 场景与排座

- `@itagan/venue-engine/scene` 提供场景快照、命令与历史、扩展工具、组合碰撞、状态流和 IndexedDB 确认修订。
- `@itagan/venue-engine/seating` 提供连续窗口、邻接链、人员分配、诊断、Worker 与查座。超时与无解分开处理。
- 三维请安装同版本独立包 `@itagan/venue-three` 及其 Three.js 对等依赖。仅使用二维或求解不需要 Three.js。

在源码仓库中阅读 docs/guide/getting-started.md 和 docs/guide/api.md。示例位于 examples/docs。票价、库存、人员资料、服务端写入和权限由宿主负责。
