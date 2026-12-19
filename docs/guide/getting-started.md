# 快速开始

`@itagan/venue-engine` 是一个 ESM-only 的 TypeScript 包，提供完整 `.d.ts` 类型声明。

## 安装

```bash
npm install @itagan/venue-engine
```

若需要浏览器端的 2D 渲染能力（`./viewer`、`./objects`、`./editor`），请同时安装可选的 `peerDependency` `pixi.js`（兼容 `8.14.x ~ 8.x`）：

```bash
npm install pixi.js
```

> 纯逻辑入口（`.`、`./geometry`、`./layout`、`./interaction`）不依赖 `pixi.js` 或 DOM，可直接在 Node.js 22+ 后端服务、求解器或测试脚本中使用。

## 子入口一览

| 入口 | 运行环境 | 职责说明 |
| --- | --- | --- |
| `@itagan/venue-engine` | Node / 浏览器 | `Plan` / `VenueDocument` 模型、`readPlan`、`toVenueDocument`、`validateVenueDocument`、无界面 `createViewer`、`createSeatStateStore`、`diffSeatStates` |
| `@itagan/venue-engine/core` | Node / 浏览器 | 无界面编辑核心：`createEditor`、`createInteraction`、`validate`、`numberConflict`、`clone` |
| `@itagan/venue-engine/geometry` | Node / 浏览器 | 纯数学计算、弧长采样、空间索引、`clockwiseDegToYawRad` / `yawRadToClockwiseDeg`、`viewportCull`、`gridStep`、`entityBounds`、`documentBounds`、`createMinimapProjection` |
| `@itagan/venue-engine/layout` | Node / 浏览器 | 排块生成、编号、看台构建、拆分/合并、吸附避让 |
| `@itagan/venue-engine/interaction` | Node / 浏览器 | 手势状态机、框选、对齐吸附参考线、制图工具与标签避让 |
| `@itagan/venue-engine/viewer` | 浏览器 + PixiJS | 只读查看器（缩放/平移/点选/聚焦/增量状态着色/座位覆盖层/远景 LOD） |
| `@itagan/venue-engine/objects` | 浏览器 + PixiJS | 无状态受控对象编辑器（仅发出意图与草稿事件，历史由宿主掌控） |
| `@itagan/venue-engine/editor` | 浏览器 + PixiJS | 有状态离线编辑器（内置绘图工具与撤销/重做栈） |

## 最小示例

### 1. 纯数据投影与无界面查询（Node 或浏览器）

```ts
import {
  readPlan,
  toVenueDocument,
  createViewer,
  validateVenueDocument,
} from "@itagan/venue-engine";
import { block, seats } from "@itagan/venue-engine/layout";

const rows = block("rows", "A", 10, 20, "main", { rows: 3, cols: 8 });
const plan = {
  version: 1 as const,
  id: "demo",
  name: "示例场馆",
  metersPerUnit: 0.03,
  bands: [{ id: "main", name: "标准区", color: "#21877e" }],
  areas: [{ id: "floor-1", name: "一层", elevation: 0, blocks: [rows] }],
};

const doc = toVenueDocument(plan);
const issue = validateVenueDocument(doc);
if (issue) throw new Error(issue);

const viewer = createViewer(doc);
const firstSeat = seats(rows)[0];
console.log(viewer.getSeat(firstSeat.id));
viewer.destroy();
```

### 2. 浏览器只读 Viewer

```ts
import type { VenueDocument } from "@itagan/venue-engine";

export async function mountViewer(container: HTMLElement, doc: VenueDocument) {
  const { createPixiViewer } = await import("@itagan/venue-engine/viewer");
  const viewer = createPixiViewer(doc);
  await viewer.mount(container);

  const off = viewer.onPick((id) => {
    console.log("clicked:", id);
  });

  return () => {
    off();
    viewer.destroy();
  };
}
```

### 3. 受控对象编辑器（推荐新业务使用）

```ts
import type { VenueDocument } from "@itagan/venue-engine";
import { mountObjectEditor } from "@itagan/venue-engine/objects";

const editor = await mountObjectEditor(
  container,
  {
    document: doc,
    draftId: "draft-1",
    revision: 1,
    selection: [],
    locked: [],
  },
  {
    enabled: () => true,
    snap: () => true,
    select: (ids) => console.log("select", ids),
    commit: (intent) => console.log("intent", intent),
  },
);
```
