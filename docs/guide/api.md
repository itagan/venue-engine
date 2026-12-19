# API 入口速查

## `.`（纯数据与无界面 Viewer）

主要导出：

- `readPlan(input)`：安全解析 Plan v1 JSON 字符串或对象，返回 `{ plan, document }`
- `toVenueDocument(plan)`：将编辑态 `Plan` 投影为只读空间快照 `VenueDocument`
- `validateVenueDocument(doc)`：校验版本号、坐标系、ID 唯一性、场地边界和引用完整性
- `createViewer(doc)`：无界面只读索引（`getSeat`、`select`、`focusSeat`、`onChange`）
- `createSeatStateStore(initial?)`：与几何解耦的增量状态存储
- `diffSeatStates(prev, next)`：计算两份不可变状态 Map 之间的差量变更，直接喂给 `viewer.patchSeatStates`
- `findStandingOverlaps(doc, seatRadius?)`：检测站区与座位重叠
- `summarizeVenueEntities(doc)`：按楼层/区域聚合实体摘要
- `identityError(plan)` / `seatId(block, r, c)`

## `./core`

无 DOM、无 PixiJS 的有状态编辑核心与校验入口（可供 Node 测试或自定义渲染宿主使用）：

- `createEditor(plan, options?)`：无界面编辑器状态机与撤销/重做栈
- `createInteraction(host, port)`：编辑工具交互协议适配器
- `validate(plan)` / `numberConflict(areaName, entries)`：场馆与排座号冲突校验
- `clone(value)` / `tools` / `names`

## `./geometry`

主要导出：

- `local(block, point)` / `world(block, point)`：局部/世界坐标变换
- `clockwiseDegToYawRad(deg)` / `yawRadToClockwiseDeg(rad)`：2D/3D 旋转角换算
- `createSpatialIndex(items)`：零依赖二维均匀网格空间索引
- `viewportCull(objects, view, marginFraction?)`：视口裁剪
- `gridStep(worldPerPixel, minPixels?)`：自适应网格步进
- `entityBounds(item)` / `documentBounds(items, paddingRatio?, fallback?)`：旋转矩形与全场包围盒计算
- `createMinimapProjection(worldBox, maxW, maxH, minW?, minH?)`：鸟瞰小地图双向坐标投影（`toWorld` / `toMap`）
- `rulerTicks` / `pointDistance`：米制标尺与测距计算

## `./layout`

主要导出：

- `block(kind, section, x, y, styleId, opts?)`：创建排块、舞台、站区或文本对象
- `seats(block)`：根据排块参数生成座位列表
- `splitRows(block, at)` / `mergeGrids` / `mergeCurved`：拆分与合并排块
- `placeFan` / `buildStands`：扇形与看台生成

## `./interaction`

主要导出：

- `createGestures({ camera })`：跨鼠标/触摸的平移、双指缩放与取消状态机
- `objectGesture` / `objectAt` / `objectHandle`：无渲染依赖的对象拖动、旋转、框选与吸附预览
- `featureAt` / `constrainFeature` / `drawFeature` / `nudgeDelta` / `placeCaptions`：可选制图工具与标签避让算法

## `./viewer`

`createPixiViewer(document)`：只读 PixiJS 查看器，内置单击选座、单指平移、双指缩放、远景 LOD 纹理合成。

常用方法：`mount(container)`、`onPick(cb)`、`onPickEntity(cb)`、`onViewportChange(cb)`、`select(ids)`、`focusSeat(id)`、`focusEntity(id)`、`moveCenter(x, z)`、`setPalette(p)`、`setSeatStates(s)`、`patchSeatStates(p)`、`setSeatOverlays(o)`、`patchSeatOverlays(p)`、`scale(factor)`、`fit()`、`panBy(dx, dy)`、`destroy()`。

## `./objects`

`await mountObjectEditor(container, snapshot, options)`：无状态受控对象编辑器。

- `snapshot`：`{ document, draftId, revision, selection, locked, floorId? }`
- `options`：`{ enabled, snap, select, commit, tools?, draft?, onRender? }`
- 实例方法：`update(next)`、`select(ids)`、`fit()`、`cancel()`、`destroy()`

## `./editor`

`new VenueEditor({ container, data })`：有状态离线编辑器。

- 等待 `await editor.ready`
- 导出：`editor.exportPlan()`、`editor.exportDocument()`
- 历史：`editor.undo()`、`editor.redo()`
- 销毁：`editor.destroy()`

同时导出底层 `createScene(core)`（含 `moveCenter(x, y)` 供鸟瞰小地图导航），以及 `createEditor`、`createInteraction`、`validate`、`numberConflict`、`clone`、`tools`、`names`。
