# `smart-seating-platform` 接入 `venue-engine@f67d33e` 实测反馈与 `0.14` 建议

> **反馈来源**：`/Users/agan/Desktop/events/smart-seating-platform`（分支 `docs/sdk-0.12-audit-plan`）
> **目标 SDK 基线**：`/Users/agan/Desktop/events/venue-engine` `main` @ **`f67d33e`**（`0.13` 全量特性 + `marquee` / `theme` 深度合并修复）
> **打包产物**：`/Users/agan/Desktop/events/.sdk-local/0.13.0-f67d33e`（通过 `npm run pack:all` 构建打包）
> **双端验证结果**：
> - `apps/admin-web`：`npm run check`、`npm test`（**56 files / 308 tests 通过**）、`npm run build`、`npm run build:pixi` 全通过
> - `apps/h5-web`：`npm run check`、`npm test`（**6 files / 17 tests 通过**）、`npm run build` 全通过

---

## 1. 接入 `f67d33e` 实测验证与本轮删除的旧实现/胶水清单

### 1.1 已实测生效的新能力

1. **`npm run pack:all -- --out <dir>`**：一次构建并输出三包 commit/shasum，彻底避免 `dist/` 过期。
2. **根入口 `@itagan/venue-engine` 类型导出**：已补齐 `EntityKind` / `BuiltinEntityKind` / `CustomEntityKind` / `ExtensionPrimitive` / `ExtensionValue`。`meeting-sdk-bridge.ts` 与 `venue-sdk-viewer.ts` 均已收口至根入口导入。
3. **2D 原生 `doc.room` 与 `doc.features` 图层 + `theme` 深度合并**：
   - 双端均已停止向 `doc.entities` 写入 `kind: "boundary"` 伪实体，改由 `doc.room` 与 `doc.features`（`zone` / `entrance` / `exit` / `corridor` / `obstacle` / `boundary`）原生驱动。
   - `H5SdkCanvas2D.vue`（浅/深双主题）与 `apps/admin-web/sdk-validation/src/production-pixi.ts` 均已通过 `theme.room` / `theme.features` 定制样式。
4. **`mountObjectEditor` 支持 `renderHooks.drawEntity` 与原生空间层**：
   - `apps/admin-web/sdk-validation/src/production-pixi.ts` 已接入与 H5 同构的 `x-*` 设备绘制钩子，并开启 `showRoom: true` / `showFeatures: true`。
5. **`@itagan/venue-three` 4 级 `assets` 注入槽（`resolveEntityAssetKey`）**：
   - 已在 `apps/admin-web/tests/meeting-sdk-three.test.ts` 验证 `assetKey` → `e.kind`（含 `x-*`）→ `e.extension?.type` → `e.appearance?.objectType` 4 级优先级。
   - `SdkThreeEngine` 已通过 `createMeetingEquipmentAssets()` 按 `entity.kind` 注入 `x-*` 单位模型槽，同时保留宿主独有的大屏动态标题 `CanvasTexture` 与三套灯光主题。
6. **`@itagan/venue-engine/routing` 的 `extractRoutingLayout`**：
   - `apps/h5-web/src/lib/venue-routing.ts` 已封装为 `getFloorRoutingLayout` 并验证对 `obstacle` / `corridor` 的提取。

### 1.2 本轮删除的伪实体、胶水与旧绕过代码

| 文件 | 删除内容 | 替代方式 |
|---|---|---|
| `apps/admin-web/src/venue/meeting-sdk-bridge.ts` | 往 `doc.entities` 塞 `room:*` 与特征的 `kind: 'boundary'` 伪实体 | 原生 `doc.room` + `doc.features`（6 角色映射） |
| `apps/h5-web/src/lib/venue-sdk-viewer.ts` | 往 `doc.entities` 塞 `room:*` 与特征的 `kind: 'boundary'` 伪实体 | 原生 `doc.room` + `doc.features`（补充 `COLUMN`/`NO_PLACEMENT -> obstacle`） |
| `apps/admin-web/sdk-validation/src/meeting-sdk-document.ts` | `schemaVersion: 1`、`boundary()` 伪实体注入、设备硬编码 `kind: 'stage'` | `schemaVersion: 2`、原生 `doc.room`/`doc.features`、`x-*` + `extension` |
| `apps/admin-web/src/venue/meeting-sdk-space.ts` | `entity.kind !== 'boundary'` 反向过滤 | 仅保留 `entity.spatial?.occupiesSpace !== false` |
| `apps/h5-web/src/components/H5SdkCanvas2D.vue` | `hit.entityKind !== "boundary"` 拾取过滤 | `room` / `features` 原生不可拾取 |
| `apps/h5-web/src/lib/venue-routing.ts` | `toRoutableDocument` 过滤函数 | 直接传 `doc` 给 `findRoute`，并导出 `extractRoutingLayout` 封装 |

---

## 2. 实际使用中核实的问题与 API 易用性痛点

以下问题均已对照 `/Users/agan/Desktop/events/venue-engine` 最新源码（`f67d33e`）核实：

### 2.1 三包 `package.json` 版本号未同步升至 `0.13.0`（打包/排查混淆）
- **位置**：
  - `packages/venue-engine/package.json:3` (`"version": "0.12.0-alpha.0"`)
  - `packages/venue-three/package.json:3` (`"version": "0.12.0-alpha.0"`)
  - `packages/venue-seating/package.json:3` (`"version": "0.12.0-alpha.0"`)
- **现象**：`npm run pack:all -- --out .sdk-local/0.13.0-f67d33e` 产出的文件名仍为 `itagan-*-0.12.0-alpha.0.tgz`，只能靠目录名与 manifest commit 区分，且宿主 lockfile 看起来仍是 `0.12.0-alpha.0`。
- **建议**：在 `0.13`/`0.14` 迭代收口时同步 bump 三包版本号（或 `0.14.0-alpha.0`）。

### 2.2 `findRoute` 未复用 `extractRoutingLayout`（重复实现 & 无法传缓存）
- **位置**：`packages/venue-engine/src/routing.ts:439`（`extractRoutingLayout`）与 `routing.ts:524`（`findRoute`）
- **现象**：`findRoute` 内部重新手写了 `toSpatialVolumes(doc.entities)` 与 `doc.features` 障碍/走廊收集循环，没有复用同文件的 `extractRoutingLayout`，也不接受预提取的 `FloorRoutingLayout` 作为输入。多终点批量寻路或 H5 反复切换入口指引时，每次都会重复构图。
- **建议（0.14）**：`findRoute` 内部改为复用 `extractRoutingLayout`（或支持可选 `layout?: Readonly<Record<string, FloorRoutingLayout>>` 缓存参数）。

### 2.3 ~~`checkClearance` 内部未自动忽略 `policy.occupiesSpace === false`~~（**已核实为误报**）
- **位置**：`packages/venue-engine/src/space.ts:39-48,285-286`
- **核实结果**：`checkClearance` 已调用 `contactMode(a.policy ?? {}, b.policy ?? {})`，当 `occupiesSpace === false` 且未显式标记 `reserveFootprint` / `protected` 时直接返回 `undefined` 并跳过检测；仅当同时设置 `reserveFootprint` / `protected` 时才检测投影保护区（有意设计）。无需改动 `checkClearance` 行为，仅补充 JSDoc 说明即可；宿主侧也可移除多余的 `occupiesSpace !== false` 预过滤。

---

## 3. 框选评估（`marquee` / `onMarqueeSelect`）与宿主旧实现归属

### 3.1 `marquee` 框选评估结论
- **H5 查座端（`H5SdkCanvas2D.vue`）**：面向参会者移动端查座/换座，为单席点选交互，**无需开启 `marquee`**。
- **管理端排座 2D（`SeatingCanvas2D.vue`）**：当前仍基于 `VenueRoomCanvas.vue`；待迁往 `createSceneViewer` 后，**开启 `marquee: { enabled: true, modifier: "shift" }` + `onMarqueeSelect`** 可直接支撑排座工作台的跨桌批量选座/批量锁定（目前右侧面板仅支持整桌或按分区批量操作）。

### 3.2 仍留在宿主中的原有实现：0.13 已可替代 vs 建议 0.14 补齐

| 宿主模块 | 当前状态 | 归属判断 |
|---|---|---|
| `apps/admin-web/src/seating/SeatingCanvas2D.vue` | 仍复用 `VenueRoomCanvas.vue` | **0.13 已可替代**：可直接迁往 `createSceneViewer`（含 `marquee`、`patchSeatOverlays`、`projectMarkers`） |
| `apps/admin-web/src/venue/VenueReviewScene.vue` | 仍复用 `VenueRoomCanvas.vue` | **0.13 已可替代**：可直接迁往只读 `createSceneViewer` |
| `apps/admin-web/src/venue/ProductionVenue.vue` 的 `#tools` / `#object-context` / `#empty` / `#svg-overlay` / `locating` | 挂在 `VenueRoomCanvas.vue` 插槽 | **宿主应用层**：需宿主在 `VenuePixiCanvas.vue` 外围补齐 UI 覆盖层，不属于 SDK |
| `ProductionVenue.vue` 的多类候选预览幽灵层（`transformCandidate`、`batchCandidate`、`templateRoomCandidate`、`featurePreview`）与冲突标记 `spatialMarkers` | `mountObjectEditor` 暂无只读 Overlay/Marker 注入 API | **建议 SDK 0.14（P1）**：为 `mountObjectEditor` 提供通用的只读 `overlays`/幽灵实体预览层与 `markers` 投影接口，替代宿主的 SVG 预览叠加 |
| `THREE_THEME_PALETTES` 与 `syncScreens` 动态标题 `CanvasTexture` | 留在 `SdkThreeEngine` | **宿主应用层（永久保留）**：会务品牌主题与活动标题贴图 |
| `createMeetingEquipmentAssets()` | 宿主通过 `assets` 注入槽传入 | **宿主应用层（或 0.14 可选扩展包）**：通用底座保持轻量化即可 |
