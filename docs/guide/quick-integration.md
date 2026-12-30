# 10 分钟开箱接入配方（米制 2D + 3D + 查座 + 诊断）

本页给出面向通用米制场馆（会务、宴会、展位、体育馆）的最小无框架接入配方。所有示例仅使用现有公开子入口，不依赖 Vue / React 或任何 UI 组件库。

## 1. 声明规模档位与自定义实体注册表

```ts
import {
  createEntityRegistry,
  createSceneViewer,
  createSceneProfiles,
} from "@itagan/venue-engine/profiles";

export const profiles = createSceneProfiles();
profiles.define("hall-compact", {
  cacheBudget: { overviewBytes: 8 * 1024 ** 2, rowBytes: 12 * 1024 ** 2, releaseInactive: true },
  renderProfile: "compact",
});

export const entityRegistry = createEntityRegistry({
  "x-screen": {
    defaultPickable: true,
    draw2D({ width, height, graphics }) {
      graphics
        .rect(-width / 2, -height / 2, width, height)
        .fill({ color: "#0f172a", alpha: 0.92 })
        .stroke({ color: "#38bdf8", width: 2 });
      return true;
    },
  },
});

const viewer = createSceneViewer(doc, {
  profiles, profile: "hall-compact",
  entityRegistry,
});
await viewer.mount(container);
```

同一份 `entityRegistry` 也可直接传入 `mountObjectEditor`（`./objects`）与 `VenueEditor`（`./editor`），实现只读查看器与编辑画布同构渲染。

## 2. 2D 拖拽对齐磁吸与通道净距预警

```ts
import {
  createAlignmentIndex,
  snapBoxTranslation,
} from "@itagan/venue-engine/geometry";
import { evaluateBoxClearances } from "@itagan/venue-engine/space";

const index = createAlignmentIndex(
  entities.map((e) => ({ id: e.id, bounds: e.bounds, value: e })),
);
const snapped = snapBoxTranslation(movingBox, rawDx, rawDy, index, {
  snap: true,
  snapTolerance: 0.25,
  gridStep: 0.5,
  bounds: { minX: 0, maxX: room.width, minY: 0, maxY: room.depth },
});

const clearances = evaluateBoxClearances(
  [movingBox],
  exits.map((f) => ({ id: f.id, box: f.box, threshold: 1.5 })),
  { minX: 0, maxX: room.width, minY: 0, maxY: room.depth },
);
```

## 3. 开箱即用 3D 挂载

```ts
import { mountThreeVenue } from "@itagan/venue-three";

const mount = mountThreeVenue(container, doc, {
  lighting: "neutral",
  ariaLabel: "3D venue view",
  onContextLost: () => fallbackTo2D(),
  onPick: (hit) => handlePick(hit),
});

mount.focus("table-1", true);
const info = mount.getRendererInfo(); // { label, software }
// 卸载时自动释放 renderer、controls、roomShell、venue 与 ResizeObserver
mount.dispose();
```

如需自定义动态大屏 `CanvasTexture` 等额外三维节点，推荐挂载到专用 `mount.overlayGroup`（`update(doc)` 期间自动保留，`dispose()` 时自动从场景移除并清空节点）；**节点内部的几何/材质/纹理仍由宿主自行释放**。如需完全自定义渲染循环，请继续使用低层 `createThreeVenue`。

## 4. 查座与结构化诊断原语

```ts
import {
  countSeatBlocks,
  createDiagnosticIssue,
  createLookup,
  findGroupAvoidanceConflicts,
} from "@itagan/venue-seating";

declare const seats: readonly { code: string; entityName: string }[];
const lookup = createLookup(seats, (s) => [s.code, s.entityName]);
const matches = lookup.search("01");
const blocks = countSeatBlocks(scopeSeats);
const conflicts = findGroupAvoidanceConflicts(subjectTags, tableCounts, rules);
const issue = createDiagnosticIssue("p1", "SCOPE_FULL", { seatBlocks: blocks });
```

## 5. 标记增量同步与 2D/3D 坐标口径

组合同步器可以在同一份文档的两个新建视图之间传递显示状态。详细的失败恢复规则见[迁移说明](./migration)。

```ts
import { createSceneSync, type SceneSyncTarget } from "@itagan/venue-engine/scene";

export function switchView(viewer: SceneSyncTarget, mounted: SceneSyncTarget, id: string) {
  const source = createSceneSync(viewer);
  source.patch({
    seatStates: [[id, { color: "#2563eb" }]],
    seatOverlays: [[id, { label: "A" }]],
  });
  const destination = createSceneSync(mounted);
  destination.update(source.snapshot());
  return destination;
}
```

对于同时支持选座序号、高亮标记或可点击标签的 2D/3D 查看器，可使用 `createMarkerSync` 替代手写 `appliedMarkers` + `diffMarkers` 快照模板：

```ts
import { createMarkerSync, type VenueMarker } from "@itagan/venue-engine/scene";

const markerSync = createMarkerSync(viewer); // 2D Pixi viewer 或 3D mountThreeVenue 均可
const next = new Map<string, VenueMarker>();
selectedIds.forEach((id, index) => {
  const key = "selection:" + id;
  next.set(key, {
    id: key,
    anchor: { kind: "seat", id },
    label: String(index + 1),
    style: "selection",
    priority: -index,
    interactive: true,
  });
});
markerSync.update(next); // 仅提交增删改差异；无变化时返回 false
// 卸载或清空时：
markerSync.clear();
```

如需增量同步席位覆盖层（外圈高亮、角标点），可使用同契约的 `createSeatOverlaySync`：

```ts
import {
  createMarkerSync,
  createSeatOverlaySync,
  type SeatOverlay,
} from "@itagan/venue-engine/profiles";

const overlaySync = createSeatOverlaySync(viewer);
overlaySync.update(new Map<string, SeatOverlay>([["s1", { ringColor: "#2563eb" }]]));
overlaySync.clear();
```

若需同时增量同步标记、席位着色与席位覆盖层（例如在 `mount.update(doc)` 或卸载时统一 `reset()` / `clear()`），可直接使用 `@itagan/venue-engine/profiles` 提供的组合原语 `createSceneSync(viewer)`（同时兼容 2D `createSceneViewer` 与 3D `mountThreeVenue`）。

**席位状态同步选型**：
- **服务端推送流（带单调递增 `revision`）**：使用 `createVisualFeed(scope, viewer)`，切场次时调用 `reset(nextScope)`。
- **本地响应式同步计算（无服务端 `revision`）**：使用 `createSeatStateSync(viewer)`（首帧调用 `setSeatStates`，后续自动差量调用 `patchSeatStates`，同时兼容无 `setSeatStates` 的 3D `mountThreeVenue`），或按需直接调用 `diffSeatStates(prev, next)` + `viewer.patchSeatStates(changes)`。

**2D `Plan/Block` ↔ 3D `VenueDocument` / `BoundsInput` 坐标口径**：
- `Plan` / `Block`（屏幕平面单位）：`{ x, y, w, h, rotation }`（度，顺时针）。
- `VenueDocument` / `BoundsInput`（米制地面平面）：`{ x, z, width, depth, rotation }`，其中 `y ↔ z` 对应平面纵轴。
- 在使用 `documentBounds` / `entityBounds` / `createMinimapProjection` 时，可直接映射 `x: b.x, z: b.y, width: g.w, depth: g.h, rotation: b.rotation || 0`。
