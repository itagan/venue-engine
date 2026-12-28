# 破坏性变更及迁移说明

先保留原始场馆图、锁文件、版本号和已引用席位清单。切换 SDK 版本前，请在隔离数据上完整验证“读取 → 投影 → 编辑 → 校验 → 保存 → 查座”。

## 0.40 → 0.41

先在 0.40.0 上完成下节列出的导入替换并保留回归记录。0.41.0 自 RC.2 起已移除下节列出的 8 个弃用导出。RC.1 上仍使用旧名的应用需在升级前替换。

[几何同步](./api.md#geometry-input) 与 [局部座距](./viewer.md#seat-pitch) 均为可选能力。无法可靠维护几何修订时省略该字段。回退到 0.40 时移除新增参数，由应用负责重建画布及回放视觉状态，按原始 Plan 核对席位引用。

## 0.39 → 0.40

0.40 的 Viewer 在 `seatLabelPolicy: "settle"` 下默认保留缩放与相机动画中已经绘制的座号。需要沿用 0.39 的隐藏行为时，设置 `lod.hideSeatLabelsDuring` 为 `{ zoom: true, transition: true }`。概览模式与座号显示倍率继续生效。

仅实现 `patchSeatStates` 的目标通过差量交付初始快照，失败后可用新差量修复已知 ID。若实现了 `setSeatStates`，该方法首次替换座位状态时抛错，座位状态通道会拒绝差量并抛出 `CONFLICT`。请重送权威全量，或调用 `clear()` 清空后重新初始化。空全量写入失败也会保留恢复要求。普通差量失败仍可用新的差量或全量修复，已经成功的通道保留。

编辑器创建、打开和提交会校验场馆、楼层和块名称的类型、调色板颜色，以及排级样式引用。遇到 `VenueError` 时请在原始 Plan 中修正相应字段，排级样式保留空字符串时继承块样式。失败的打开和提交保留原编辑基准及历史。

坐标类型推荐从 `/geometry` 导入 `PointXY`，从 `/space` 导入 `PointXZ`。状态同步从 `/scene` 导入 `createSceneSync`。原 `Point` 类型与 `/profiles.createSceneSync` 标记为弃用，0.40 仍保留兼容。

在 `/interaction` 或 `/core` 中用 `selectionBounds` 和 `resolveEditorShortcut` 替换 `bounds` 和 `editorCommand`。在 `/space` 中用 `footprintBounds` 替换 `bounds`。上述旧名保留一版，回退时可恢复旧导入。

实体注册或注销被订阅者拒绝时，注册表恢复上一次配置和顺序，重新通知订阅者，并抛出原始错误。订阅者应按当前配置刷新，避免在通知中再次修改注册表，否则会收到 `CONFLICT`。宿主自行处理回调产生的外部副作用。

旧 Plan 缺少 `seatNamespace` 时继续使用区块 ID 派生座位 ID。已关联库存或排座记录的区块在迁移中应保留原 ID。保留原始 Plan 用于回退，米制 `VenueDocument` 会随文档迁移保留几何和 ID，但无法还原 Plan 的完整编辑参数与隐藏槽位。

验证回退时，可解包本地 0.39.0 SDK，设置 `PREVIOUS_VENUE_DIST` 指向包内 `dist`，在已构建的 0.40 SDK 仓库执行 `node tests/release-recovery.mjs`。该用例同时检查原始 Plan 和版本化场景快照能被旧 SDK 读取。

## 0.32 → 0.39.0

RC.6 的 Viewer 在 `seatLabelPolicy: "settle"` 下默认保留平移中的座号。需要沿用 RC.5 的隐藏行为时，设置 `lod.hideSeatLabelsDuring.pan` 为 true。缩放与定位动画的默认策略保持不变。

RC.2 中，投影创建及块替换遇到无法结构化克隆的输入会抛出 `VenueError`，错误码为 `INVALID_ARGUMENT`。Vue 等宿主需传入纯数据快照，嵌套 Proxy 也需解包。替换失败后可使用原文档重试。旧版标记布局可通过 `markers.seatPlacement: "stack"` 恢复。

按现有依赖一次安装同一版本的 engine、seating、three。保留 0.30.0 原始 Plan、旧锁文件和宿主代码，升级前后对比楼层、实体、座位 ID、坐标、价格关联与已占用状态。

| 版本 | 迁移动作 |
|---|---|
| 0.33 | 同名导出保留。按 [API 指南](./api) 改用 selectionBounds、footprintBounds 和 resolveEditorShortcut，区分 XY 与 XZ。 |
| 0.34 | createPlanProjection 可选。需要修改文档时先复制。普通可变输入仍走原全量校验路径。 |
| 0.35 | compact 上限变为 4/12/2 MiB，超过预算会截断。需要更大缓存的设备显式评估 quality 档。 |
| 0.36 | Three 资产由提供方释放。状态钩子应保持纯函数，延迟楼层在补丁时解析颜色。文档更新后重放有效状态。 |
| 0.37 | maxConcurrency 必须为正整数，maxQueue 必须为有限非负整数。旧无限制配置改为显式上限或省略。排队与执行分别计时。传给 Worker 的输入须可结构化克隆。远程未排原因只接受 no-candidate、capacity、constraint，有候选时禁止报告 no-candidate。 |
| 0.38–0.39 | 在 SDK 根目录执行 `node reviews/check-hosts.mjs ../.sdk-local/0.39.0`。要求两个同级应用仓库和本机 npm 缓存，使用各自 HEAD 的临时副本。依赖本地 tgz 时保留锁文件引用的旧包。RC.1 会中断正在进行的定位动画以响应原生输入，详见 [视图指南](./viewer)。 |

出现异常时，停止提交并保留故障输入。丢弃当前投影与视图缓存，使用原始 Plan 调用 readPlan。视觉消息出现 resync 后等待完整快照，调用 feed.push(snapshot, true) 恢复。规则或名单变化时取消旧求解并在采纳前校验最新修订。如果需要回退，恢复宿主和依赖锁文件，重新安装原版本并读取保留的输入。已写入的新业务数据须由宿主按业务协议恢复，不能用旧库存覆盖线上订单。

## 0.31 → 0.32.0-alpha.0

从 `@itagan/venue-engine/scene` 或 `/profiles` 导入 `createSceneSync` 和类型 `SceneSyncPatch`。每个渲染目标持有一个同步器。所有写入须同步完成，目标抛错即失败，不要在回调内重新调用同步器或其子通道。

| 操作 | 语义 |
|---|---|
| `sync.update(snapshot)` | 对传入的每个通道执行全量比较。空 Map 清空该通道，省略则保持原样 |
| `sync.patch(delta)` | 每个条目整体替换，null 表示删除。同一 ID 最后一项生效，已确认的相同值跳过。省略通道不写入 |
| `sync.snapshot()` | 按通道复制已确认值。开销随缓存规模增长，适合切换渲染目标，避免每帧调用 |
| `sync.clear()` | 主动删除当前同步器管理的内容，成功后清空基线 |
| `sync.reset()` | 仅忘记本地基线与待恢复记录，适用于目标已重建的情况 |

同一场次、同一几何版本的目标切换可执行 `const saved = sync.snapshot()`，挂载空白目标后调用 `createSceneSync(newTarget).update(saved)`。3D 没有覆盖层绘制能力，`sync.seatOverlays` 仍为 undefined。通过组合接口写入的覆盖数据会保留，返回 2D 时可重放。选择、相机、焦点和业务版本由宿主管理。换场或切图时使用新场次的权威快照。

按标记、座位状态、覆盖层的顺序分别确认。若某个目标写入部分数据后抛错，后续通道不执行，已成功通道保留。优先使用权威全量重试，或重新构造可迭代差量。失败的通道再次写入时会修复上次可能写入的 ID。不要用失败后的本地快照替代业务真值。清除失败可再次调用 clear，直接 reset 会丢失修复所需的记录。

## 0.30 → 0.31.0-alpha.0

异步命令发出前取 `const base = editor.editBase`，返回后调用 `editor.execute(commands, base)`。保留原对象，不能复制、序列化或在响应到达后重新读取。提交、撤销、重做、重新打开会换发基准。空操作和取消保留原基准。原数字修订参数仅用于同一编辑会话，无法区分重开的同名文档。冲突时基于最新内容重新预览，勿直接重放。

保存前在已提交状态调用 `const token = editor.captureSavePoint()`，把 `token.snapshot` 作为本次保存的 Plan JSON。服务端成功确认后调用 `editor.markSaved(token)`。仅当前会话签发的原对象有效，晚于新确认的旧回执、重复回执和跨实例回执均返回 false。保存期间继续编辑也会返回 false，此时撤销到已提交内容会重新变为干净。用 `editor.dirty.value` 读取当前状态。无参数调用只适用于同步保存，且会使之前的回执失效。服务端仍需校验存储版本。

手动编辑只保留最近一次有效 `snapshot()` 作为 `commit(before)` 基线。启动事务或切换文档会使它失效。建议使用 `edit` 或 `beginTransaction`。预览期间禁止新建保存点，但允许处理此前已提交的保存回执。不要在编辑回调内确认保存。打开或提交时校验 Plan 输入，非法数据会被拒绝。

切换场次时，向 `createVisualFeed` 的 scope 加入每次打开产生的唯一标识，即使从 A 切换到 B 再回到 A 也要换标识。请求发出时捕获 scope，重置后先提交权威全量。相同字符串无法区分两次进入同一场次。

## 0.28 → 0.30.0

### 投影与状态同步

- 增量投影逐块核对输入快照，自动补齐漏报变化并刷新关联扇区。沿用已有接口。上次返回的文档应只读使用，外部修改后请从 Plan 全量生成。
- `createVisualFeed` 投递期间嵌套调用 `push` 或 `reset` 会抛出 `CONFLICT`。在当前投递返回后处理下一批。目标抛错时修订保持不变，使用同一作用域、修订不低于失败批次的权威全量快照恢复。
- 状态、标记与覆盖同步器保存独立的确认值。自定义覆盖方法保留原接收者。多通道仍按顺序确认，失败时可重试同一快照。

### 二维座号渲染

二维矢量座位的纯数字座号共享位图字形，减少放大跨过细节阈值时的纹理创建。沿用 `lod.detailLabelMinScale`，默认 1.65。含字母的座号、排号和自定义绘制保持原路径。宿主若已隐藏座号，需恢复默认阈值才能显示。三个包同步升级，使用本地包时更新依赖路径及锁文件。

### 安装与迁移

本地联调时，将三个仓库放在同一父目录，在 SDK 根执行 `npm run pack:all -- --out ../.sdk-local/0.30.0`，同步应用依赖路径和锁文件后，再在 EasyEvents 根目录和会务两个 Web 应用目录分别运行 `npm ci`。锁文件绑定本地包完整性，更新产物时要同步刷新锁文件。单独克隆应用时也需要提供该目录。发布到仓库前将本地路径替换成对应的注册表版本并重新验证。

- 工具快捷键在筛选与覆盖后校验，大小写及组合键次序相同的冲突会被拒绝。用 `createSceneProfiles()` 返回的 `define`、`list`、`resolve` 替代全局 `defineSceneProfile` 与 `listSceneProfiles`。将同一实例传给查看器。用 `createVenueErrorFormatter(messages)` 或 `formatVenueError(error, messages)` 替代 `setVenueErrorMessages`。
- `editor.execute` 接受 pose、rows、area、overrides 命令。覆盖值整体替换，传 null 删除。冲突会抛错，空操作返回 undefined。低频 `edit` 回调只做同步数据变更。跨进程、预览、修订跳号和旧 ID 列表会全量投影。传入的变更必须覆盖全部写入，禁止原地改动前一投影。
- 旧图按展开快照查看。只有支持的生成器和版本可以重建。保留隐藏位置 ID，先用 `validateVenueDocument` 校验，再由宿主在写入事务中用 `diffVenueDocuments` 检查受保护位置。回退时恢复原输入与依赖，重新获取库存或分配。
- Worker 池要求成功和失败都原样回传 requestId。队列满时处理 CONFLICT，取消、超时或修订变化后丢弃候选。视觉流首次或断档用全量快照，连续事件才使用 patch。

```ts
import { createSceneProfiles, createSceneViewer } from "@itagan/venue-engine/profiles";
import { syncVenueDocumentFromPlan, toVenueDocument } from "@itagan/venue-engine";

const profiles = createSceneProfiles();
profiles.define("tenant", { minHitRadiusPx: 12 });
const base = editor.geometryRevision;
let doc = toVenueDocument(editor.plan.value, base);
const change = editor.execute([{ op: "pose", blockId, value: { x: 20 } }], base);
if (change) doc = syncVenueDocumentFromPlan(doc, editor.plan.value, change);
const viewer = createSceneViewer(doc, { profiles, profile: "tenant" });
```

## 常见破坏性变化与替代方案

| 旧做法 / 旧接口 | 当前推荐做法 | 验收要点 |
|---|---|---|
| 从 SDK 导入 `/performance` 或 `/meeting` 业务模块 | 业务售卖规则、会务模板及坐标转换留在宿主，统一使用 `/scene` 与 `@itagan/venue-seating` | 相同输入下座位 ID、坐标、锁定与规则一致 |
| 用 `findContiguousSeats` 推荐连座 | 按物理顺序过滤后传入 `contiguousRun` | 过道、空缺、不同排不可跨越 |
| 把场次售卖/分配状态写入 `styleId` | 静态样式留在 `styleId`，动态颜色通过 `patchSeatStates` 或 `VisualFeed` 注入 | 切换场次无残留色，传 `null` 可恢复原色 |
| 直接把 `Plan` 传给查看器 | 先经 `readPlan` 或 `toVenueDocument` 投影后传 `document` | 同一文档中 `diffVenueDocuments` 无意外 `conflicts` |
| 从 `dist/*` 深路径直接导入内部模块 | 统一按 [API 入口表](/guide/api) 导入公开 ESM 子路径 | 无私有路径依赖，纯计算入口不加载 PixiJS |
| 依赖 `summarizeVenueEntities` 对缺失 `capacity` 默认填充 100 | 自建站区必须显式提供正整数 `capacity` | 售卖预检禁止使用推测容量 |
| 仅依赖 `colorKey` 更新动态颜色 | 现支持 `color`（优先于 `colorKey`）与 `alpha`（0..1） | 单改 `color` 或 `alpha` 均能触发局部重绘 |
| 用本地历史管理权威多端业务草稿 | 使用 `mountObjectEditor` 受控意图或 `SceneCommand` 绝对位姿命令，由宿主唯一提交 | 冲突重读、`reviewSceneCommand` 核对、锁定整笔拒绝 |

## 0.2 至 0.8 迭代兼容重点

| 版本 | 破坏性 / 行为变化 | 迁移核对清单 |
|---|---|---|
| 0.2 | 新增 `/scene`、`/seating`、`@itagan/venue-three`；修正旋转站区重叠检测（此前用未旋转宽深，存在漏报与误报） | 旧场馆重新运行 `findStandingOverlaps`，对新增检出项转人工复核 |
| 0.3 | 新增 `SceneSession`、`VisualFeed`、Worker 客户端；`Plan` 历史改为 80 步 / 32 MiB UTF-16 差量栈 | 分离 `geometryRevision`、`feed scope` 与 `AllocationRequest.revision` |
| 0.4 | 详情分块渲染、总览选中态独立图层、自定义多边形工具、`createThreeEditor` | 检查插件 `dispose()` 是否在所有使用者销毁后逆序调用 |
| 0.5 | WebGL 2 分片上传、直排栅格缓存、结构增改删命令、3D 组件级编辑、`adjacent`/`nonadjacent` | 核对 `neighbors` 是否显式提供；禁用直接删除持有席位的实体 |
| 0.6 | `renderProfile`（默认 `auto`）、组合森林 `groups`、`createAssemblyIndex`、`createTransformHandles` | 高分屏桌面如需锐利边缘显式设 `"quality"`；检查同层组森林校验 |
| 0.7 | 紧凑模式总览上限降至 1280 px、`trimCaches`/`textureBudget`、组合持久化、双座拍卖优化 | 确认 `restoreScene` 校验 `format: "venue-scene"` 与 `minimumRevision` |
| 0.8 | 上下文丢失/恢复回调、`continuous` 扫掠碰撞、`seatRadius`/`seatClearance`、`openSceneCheckpoints`、`adjacentRun`、`diagnoseAllocation`、`reviewSceneCommand` | 处理冷回切预热（`prepareOverview`）、部分排入校验（`complete`）及冲突重核 |
| 0.9（分支 `feat/sdk-spatial-decouple`） | 落地 `./space`（`SpatialPolicy` 扩展 + `checkSightlines`）、破坏性英文枚举重构（不兼容旧中文枚举）、移除默认业务名、新增 `@itagan/venue-seating` | 按下方 0.9 枚举迁移表替换字段值，由宿主或 `@itagan/venue-seating` 显式提供对象名称 |
| 0.12（`0.12.0-alpha.0`） | `polygonDraft().finish()` 默认 `kind` 由 `"stage"` 改为 `"object"`（支持 `x-*`）；拆分独立 `./routing` 子入口；`extension.fields` 支持受限递归嵌套 | 依赖旧 `"stage"` 默认值的下游需显式传 `kind: "stage"` |
| 0.13 | `bindPointers` 将 `tap` 延后至原生 `click`；`createSceneViewer` 在 `performance`/`meeting` 预设下改为先执行 `trimCaches()` 再触发自定义 `onTexturePressure`（可用 `autoTrimOnPressure: false` 关闭）；根入口补齐 `EntityKind` / `Extension*` 类型导出；新增原生 `room` / `features` 分层、`objects` / `editor` 的 `renderHooks.drawEntity`、可选框选 `marquee`、`resolveEntityAssetKey`、`extractRoutingLayout`、`npm run pack:all` | 手工派发 `pointerdown`+`pointerup` 验证选座的测试需补发 `click`；自定义 `onTexturePressure` 如需手动接管裁剪请传 `autoTrimOnPressure: false`；有 `doc.room`/`doc.features` 的宿主可移除 `kind: "boundary"` 伪实体 |
| 0.14（`0.14.0-alpha.0`） | 新增 `VenueEntity.parametric`（Phase A）、`mountObjectEditor` 只读幽灵层 `setPreviewShapes` / 标记投影 `projectMarkers` / `onViewChange`、`findRoute(..., { layouts })`、`focusSeats` / `focusSelection`、`MarkerOptions.font` | 全部为向后兼容增量能力；`ProjectedMarker` 的 `(x, y)` 为标签中心点坐标 |
| 0.17（`0.17.0-alpha.1`） | 2D 标签优先级与保留区域 | 可选传入 `priorityIds`、`priority` 和 `reservedAreas`，移除宿主截断后的二次排序。alpha.1 起对象编辑器将可见房间纳入取景与制图吸附，可通过 `showRoom: false` 隐藏原生房间并排除其影响。隐藏 features 图层会同时隐藏其标签 |
| 0.16（`0.16.0-alpha.1`） | 新增标签避让与覆盖层文本模式，修正 `projectLabels` 上限 | 原来用 0 取首条的调用改传 1。小数向下取整，NaN 和无穷值回退为 120。三个包按同一版本升级 |
| 0.15（`0.15.0-alpha.0`） | 三包统一升至 `0.15.0-alpha.0` 并解除 `venue-seating` / `venue-three` 私有标记；`mountObjectEditor` 新增 `focusBounds` / `focusEntity` / `scale` / `getViewport` / `setViewport` 与适屏态 `ResizeObserver`；`VenueEntity.parametric` 放开 `x-*` 命名空间并落地 Phase B `rebuildEntityFromParametric` 与 `VenueSeat.anchorId`；`viewer` / `profiles` 新增默认关闭的 `pickableFeatures` / `onPickFeature` | 全部向后兼容；首次通过 OIDC 发布 `venue-seating` / `venue-three` 需先在 npmjs.com 创建包并绑定 Trusted Publisher |
| 0.20（`0.20.0-alpha.0`） | 排座求解器物理迁入 `@itagan/venue-seating` 并移除 `@itagan/venue-engine/seating`；`ScenePreset`/`preset` 升级为 `ScaleProfile`/`profile` 与 `defineSceneProfile`；`VenueError` 改为 `extends Error` 且默认文案中性英文；移除 `compareSeats` 与旧 `tools`/`names` | 按下方 0.19 → 0.20 迁移表逐项替换导入、配置键与断言 |

## `0.21 → 0.24` 增量演进与 SemVer 契约

### SemVer 兼容矩阵（自 `0.24.0` 起）

| 版本位 | 变更范围 | 兼容性承诺 |
|---|---|---|
| `MAJOR`（`x.0.0`） | 移除/重命名公开导出、改变坐标系或校验语义 | 提前至少 **1 个次版本** 在文档标注弃用，附迁移对照表 |
| `MINOR`（`0.x.0`） | 新增向后兼容子入口/API、可选配置项、性能优化 | 不破坏已有 14 个公开子入口与类型签名（由 `tests/api-surface.mjs` 守卫） |
| `PATCH`（`0.0.x`） | Bug 修复、内存/帧率微调、文档与类型注释修正 | 完全向后兼容，可直接升级 |

### `0.21 → 0.24` 新增能力对照

| 能力 | 推荐用法 | 说明 |
|---|---|---|
| 统一状态增量同步 | `createSceneSync(viewerOrMount)`（`./profiles`） | 将 `markers`、`seatStates` 与可选 `seatOverlays` 收口为统一 `update / clear / reset` |
| 单一状态同步 | `createSeatStateSync` / `createSeatOverlaySync` / `createMarkerSync` | 可按需单独引入；无 `revision` 的本地计算无需构造 `VisualFeed` |
| 3D 挂载扩展与聚焦 | `mount.overlayGroup`、`mount.focusBounds(bounds, animate?)`、`computeBoundsFocus` | 业务覆盖层不直接操作 `mount.scene`；`update(doc)` 保留，`dispose()` 自动清理 |
| Worker 队列治理 | `solver.pending`、`solver.inFlight`、`solver.cancelPending(reason?)` | 快速调参时直接丢弃排队任务且不泄漏执行槽位 |
| 几何与发版 | `metricBounds`（`./geometry`）、14 个公开子入口 API 快照门禁 | `tests/api-surface.mjs` 锁定公开导出面 |

## 0.19 → 0.20 破坏性变更迁移清单

> **多包同步升级提示**：`@itagan/venue-seating` 与 `@itagan/venue-three` 的 `peerDependencies` 精确锁定同版本 `@itagan/venue-engine`。若手工改完 `package.json` 再执行裸 `npm install`，npm 可能读取旧锁文件并报 `ERESOLVE`；请在同一条命令中同步指定全部已使用的包版本：
> ```bash
> npm install @itagan/venue-engine@0.24.0 @itagan/venue-seating@0.24.0
> # 如使用三维包，一并追加：@itagan/venue-three@0.24.0
> ```

| 旧接口 / 写法（0.19 及更早） | 新接口 / 写法（0.20+） | 说明 |
|---|---|---|
| `import { solveAllocation, ... } from "@itagan/venue-engine/seating"` | `import { solveAllocation, ... } from "@itagan/venue-seating"` | 求解器物理迁出主包，主包不再导出 `./seating` |
| `createSceneViewer(doc, { preset: "performance" })` | `createSceneViewer(doc, { profile: "high-density" })` | 场景预设去业务化，新增 `"auto" \| "compact" \| "balanced" \| "high-density"` 与 `defineSceneProfile` |
| `createSceneViewer(doc, { preset: "meeting" })` | `createSceneViewer(doc, { profile: "compact" })` | 同上 |
| `resolveSceneConfig("default" \| "performance" \| "meeting")` | `resolveSceneConfig("auto" \| "compact" \| "balanced" \| "high-density")` | 支持已通过 `defineSceneProfile` 注册的自定义档位名 |
| `err instanceof RangeError`（捕获 `VenueError`） | `isVenueError(err, code)` 或 `err instanceof VenueError` | `VenueError` 改为 `extends Error`，默认文案改为中性英文 |
| `compareSeats(prevSnap, nextSnap, referenced)` | `diffVenueDocuments(prevSnap.document, nextSnap.document, { protectedSeatIds: referenced })` | 统一使用 `diffVenueDocuments`，冲突项见 `diff.conflicts` |
| `import { tools, names } from "@itagan/venue-engine/core"` | `import { TOOL_DESCRIPTORS, resolveToolDescriptors } from "@itagan/venue-engine/core"` | 框架无关工具元数据，支持按需筛选、覆盖与扩展 |
| 自定义 `InteractionHost` 实现 `snapshot()` / `commit(before)` | 实现 `beginTransaction(label?)`（返回 `preview` / `commit` / `cancel`） | 拖拽交互统一由事务驱动并在取消时原子回滚 |
| `createEditor.make()` 默认中文块名（`"座位排 1"` 等） | 默认中性英文块名（`"Rows 1"` / `"Table 1"` / `"Standing 1"` / `"Stage 1"` / `"Text 1"`） | 如需本地化前缀，通过 `createEditor` / `VenueEditor` 的 `defaultBlockNames` 传入 |

## 0.9 枚举英文化破坏性迁移表

| 字段 | 旧值（已移除） | 新值 |
|---|---|---|
| `Block.layout` | `"直排"` / `"弧形"` / `"扇形"` / `"椭圆"` | `"linear"` / `"arc"` / `"fan"` / `"ellipse"` |
| `tableShape` | `"圆形"` / `"矩形"` | `"circle"` / `"rect"` |
| `StadiumOptions.shape` | `"圆形"` / `"椭圆形"` / `"跑道式"` | `"circle"` / `"ellipse"` / `"racetrack"` |
| 渲染器 `objectType` | `"舞台"` / `"入口"`・`"舞池"` / `"墙"` | `"platform"` / `"zone"` / `"panel"` |

- **自定义对象校验**：`session.ts` 的 `objects` 编辑不再限定 `kind`，改为纯能力判定（`extension` + 合法 `outline`）。
- **默认业务名**：底层 SDK 不再内置 `"舞台"`、`"看台"`、`"站区"`、`"入口"` 等中文回退名称，建议统一由宿主传入或使用 `@itagan/venue-seating` 预设工厂。

## 分阶段迁移步骤

1. **备份原件**：保留原 `Plan`、`VenueDocument`、业务 `lockfile` 和所有已引用 `seatId` 清单。
2. **隔离校验**：在测试环境执行 `parseVenueDocument(input)` 与 `extensions.validate(doc)`，修正缺失 `capacity`、非法比例、重复 ID。
3. **身份核对**：对比迁移前后 `diffVenueDocuments(before, after, { protectedSeatIds: referencedSeatIds })`，确认 `conflicts` 为空。
4. **渲染与交互验证**：验证增量补丁、选座高亮、WebGL 丢失降级与组件卸载无残留画布。
5. **回滚预案**：保留上一版本 `.tgz` 与原始快照，任何门禁失败立即回退。

## 交叉引用

- [CHANGELOG 版本变更记录](/changelog)
- [持久化、版本迁移及并发修订指南](./persistence)
- [常见问题及故障排查](./troubleshooting)
