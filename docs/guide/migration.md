# 破坏性变更及迁移说明

::: warning 高速迭代阶段 · API 尚未稳定
项目目前处于 **0.x 高速迭代与持续优化阶段，API 尚未达到稳定版本**。公开入口、接口签名、配置、默认行为和数据契约仍可能演进，包括向后不兼容的调整。建议锁定已验证的精确 SDK 版本，同时对齐使用的 Engine、Seating 和 Three 包；升级前查阅版本记录与迁移说明并在测试环境复验、保留原始场馆数据和锁文件。
:::

先保留原始场馆图、锁文件、版本号和已引用席位清单。切换 SDK 版本前，请在隔离数据上完整验证“读取 → 投影 → 编辑 → 校验 → 保存 → 查座”。

## 0.50.0 → 0.51.0

[将使用的 npm 包同步升级到 0.51.0](./getting-started)。保留旧锁文件即可回退。无需迁移合法场馆图。

- 本轮包含此前未发布的 0.50.1 修复。旧图缺省解锁。已有自定义 locked 字段须核对布尔含义，旧 SDK 无法保证几何锁生效。穷举编辑命令的代码需处理 lock，手写编辑器替身需补齐新增方法。全选快捷键可改用 [editor.selectAll()](./editing)。
- 短 ASCII 座号的字形测量可能略有变化，建议用实际字体复查高倍率与截断。中文座号和混合排号路径保持原状。
- [三维挂载](./three)新增 labels 和 switchFloor。只需要区域名时用 `mount.labels(40, "feature")`，标记仍走 projectMarkers。旧自定义适配器可按需实现这两种能力。手写 ThreeVenueMount 模拟对象需要补齐方法。懒加载初始楼层现在也过滤文字和标记。
- [边界样式](./editing)新增 strokeColor 和 strokeAlpha，已有 color、fillAlpha、strokeWidth 配置保持原效果。无需迁移已保存的场馆图。
- fitFanArc 仍原地写入第二个参数。非法座距（含非有限值）现在在写入前抛出 INVALID_ARGUMENT。请在捕获错误后放弃本次编辑。
- 只读查询与渲染入口（`spatial`、`markers`、`routing`、`projectFloorOverview`、`createPixiViewer`、`createSceneViewer`、`@itagan/venue-three`）的文档入参已放宽为 `VenueDocumentView`，兼容深只读快照与普通 `VenueDocument`，无需改动调用方；`/viewer` 与 `/profiles` 同步导出 `VenueDocumentView` 类型。
- `ViewerTheme.seat.selection` 默认仍为 `"outline"`（保持原外扩描边视觉）；需要选中态不放大座位时可设为 `{ mode: "fill", fill: "#10b981" }` 或 `{ mode: "inset", stroke: "#10b981" }`，且仅配置 `renderHooks.drawSelection` 时仍保留原生 `rowRaster` 快路径。
- 受控编辑器新增 `op: "block"`、`op: "rows"` 参数扩展、`getBlock(blockId)`、`isLocked(blockId)`、`isBlockLocked(blockId)`、`VenueEditor.pickTarget(event)`，均为向后兼容增量能力；稀疏自定义 `seatIds` 校验改为直接遍历自有键（含非枚举键，异常原型回退全量扫描）。

## 0.49.0 → 0.50.0

[将使用的 npm 包同步升级到 0.50.0](./getting-started)。保留旧锁文件即可回退。无需迁移合法场馆图。

- `@itagan/venue-three` 现按楼层渲染 `doc.features` 闭合多边形与矩形参考区（支持 `fillAlpha: 0`、`dashed`、`stroke`/`strokeWidth` 与 `showLabel`，不拦截拾取并在 `dispose()` 时释放全部几何与材质）。注意部分 WebGL 驱动会将 `LineBasicMaterial`/`LineDashedMaterial` 的线宽钳制为 1 px。
- 活跃事务（`beginTransaction`）期间调用 `editor.add()` 或 `editor.switchArea()` 将抛出 `CONFLICT`，避免绕过事务回滚。
- 宽扇区（`cols > 150` 的导入或定制块）在调用 `fitFanArc` / `reshapeFan` 调整扇角时不再强制截断到 150 列，保留过道、禁用槽与稳定 `seatId`，仍受 15,000 席上限与座距约束保护。
- `@itagan/venue-seating` 改为单文件 ESM 打包（声明文件不变），`/geometry`、`/layout`、`/interaction` 改为显式具名导出，无破坏性 API 变更。

升级前检查单席覆盖数据。可选的 `note`、`rowLabel`、`band` 应为字符串，无值时省略字段。将数字排号显式转为字符串。布尔标记使用真正的布尔值，坐标及拟合角使用有限数值。命令、补丁与结构校验共用这些规则，历史脏数据可能导致写入失败。

若宿主依赖首次拖动自动纠正导入尺寸，请在导入环节显式规范化。手柄现在保留原始尺寸的小数部分，详见[编辑交互](./editing.md)。

- [命令锁定与历史状态](./commands)覆盖整件替换、删除、恢复和嵌套分组。Three 编辑器返回的接口声明为只读，仍可通过其方法更新。
- [编辑吸附](./editing)和参考区手柄阈值支持按实例配置。空间检测的 toSpatialVolumes、checkEntitySightlines 可传 label(entity) 定制标签，空字符串保留，undefined 回退到实体名和内置文案。footprint 返回独立轮廓，修改结果不会再写回实体。
- createViewer、validateVenueDocument、createAssemblyIndex 和空间检测可读取深只读数据。Viewer、注册表、Three 和场景扩展的检查、标签及过滤回调请按只读声明接收数据。参数化自定义生成器与 createSeatId 使用冻结副本，传入普通可克隆数据并自行解包代理。
- [自定义求解器](./seating)注册描述为冻结副本，自定义诊断会拒绝非法预览。不要依赖原始注册对象身份。

- visibleEntities 和 getSeatPitchStats 可直接接收 projection.view 或 session.view.document。visibleEntities 返回新的列表，列表内的实体仍来自原文档，传入 view 时按深只读使用。
- 创建编辑器时复制 blockDefaults 尺寸。VenueEditor.toolDescriptors 每次读取返回副本。需要调整工具元数据时，在创建时传 tools.overrides。不要依赖描述对象的引用相等性。
- 对象工具 describe 接收深冻结的字段副本。导入校验也会检查颜色、名称和高度，历史插件需确保返回六位十六进制色值、字符串名称和非负有限高度。详见[插件指南](./scene.md)。
- ids.value、chosen.value 只供读取。请使用 select(ids) 一次替换选区。需要可变副本时使用 Array.from 或 new Set。参考区工具 handles() 返回独立顶点，拖动起点按调用时坐标保存。
- patchSeats 复制 offset、fit 和 tags，独立调用会执行校验并记录历史。在 edit、preview 或已发起的 snapshot / commit 中仍加入原操作。单次批量修改优先使用同步 edit，避免遗留未提交的 snapshot。
- 编辑器 add、select 复制输入。添加后按 id 重新读取编辑器中的块，后续修改使用 execute 或同步 edit。past.value、future.value 变为冻结的只读数组，读取 length 判断可撤销性，使用 undo、redo 操作。不要改写内部历史。
- session.view.document、createPlanProjection 和 createEditorProjection 的 view 提供深只读文档。旧 snapshot、document 保留兼容，运行时同样冻结。querySeats 借用席位，传 view 可获得只读席位。getSeat 返回值及 predicate 入参的 position 只读。策略回调内嵌套 preview、commit、undo、redo 抛出 CONFLICT。

- VenueEditor 在 ready 成功后订阅构造时传入的 entityRegistry，注册、替换、注销会令外观缓存失效，destroy 取消订阅。此处仅覆盖原有 drawEntity 路径。createScene 直接使用 renderHooks 时，宿主仍负责动态变更后的刷新。
- 2D 绘制钩子的实体、座位、孔洞与轮廓按深只读借用声明。不要保留或修改嵌套引用，Graphics 和 Canvas 绘图上下文仍可用。此约束由 TypeScript 检查，JavaScript 回调不会收到额外的深拷贝。
- Plan 画布通过 detailLabelMinScale 控制详情。VenueEditor 旧类型容许 seatLabelPitch，但渲染路径没有消费它。需要按座距显示座号时用 Viewer。

## 0.48 → 0.49.0

[将使用的 npm 包同步升级到 0.49.0](./getting-started)。保留旧锁文件即可回退。无需迁移合法场馆图。RC.4 用户无需调整 API。排号过滤与格式化回调仍接收原始座位，请在更换场馆数据时重建 Viewer。

- 编辑器可选用 [Viewer 的座椅绘制钩子](./viewer#让编辑与查看共用座椅样式)。已有 JS 代码若在编辑器选项中传入此前未启用的同名字段，请确认回调可以用于编辑态。未配置钩子时沿用原路径。
- 参考区的 `showLabel`、`locked`、`edgeOnly` 和 `wallBound` 仅接受布尔值或省略。导入时清理 null 和字符串，避免将字符串 "false" 当作真值。保留显式 false 和 `style.fillAlpha: 0`。
- 按字段读取米制坐标。正式版保留 0.48 的投影位置字段顺序 x、y、z。二维 Viewer 为可变座位创建的只读快照仍按 x、z、y 写入。比较旧图时按字段值比较，依赖 JSON 字节的摘要需使用统一的键排序。
- 空间工具接收米制 XZ。非法点会取消当前手势并抛出 `INVALID_ARGUMENT`，请在传入前完成坐标转换。无效要素的构建异常可读取 [context](./api)，原有字符串校验仍可用。
- 放大后短标题可能使用更高采样。内存敏感设备先保留 compact 默认画布分辨率，参阅[文字与画布](./viewer)。
- 大场馆恢复允许根据帧间隔临时扩大软预算。若宿主需要固定 2 ms，可设置 `lod.chunkPaintBudgetMs: 2`。

## 0.47 → 0.48

[同步升级使用的 npm 包](./getting-started)至 `0.48.0`。现有排号和单席座距调用方式不变。若使用新增的 `getSeatPitchStats`，应处理无有效相邻列时的 `undefined`，回退至 0.47 时移除此调用并还原锁文件。座号显隐阈值保持不变。旧图无需迁移。新增多边形参考区前，请确认保存和回读链路保留 `features[].outline`、`showLabel`、`style` 和 `locked`。Three 可加载含轮廓的文档，多边形参考区目前仅在二维绘制。旧版二维渲染器只识别外接矩形，回退时请还原原始场馆数据。

## 0.46 → 0.47

1. [同步更新使用的包](./getting-started)。旧图无需补写 `holes` 或 `features`。保存新增孔洞或参考区前，确认宿主序列化与服务端校验保留这些字段，留存旧图用于回退。
2. 使用自绘桌名时可设置 `theme.showTableLabels: false`。使用 Three 时检查已有状态中的 `alpha`，特别是完全透明席的拾取交互。
3. 在目标设备复查座号阈值、停稳时间和行纹理预算。带孔站区若标题过长，可通过 `standingCapacity` 缩短文案。解锁参考区和编辑其他字段分两次操作。
4. 回退时一起还原包版本、锁文件及原始场馆图，移除新增接口调用。

## 0.45 → 0.46

1. [同时更新所用 SDK 包](./getting-started)。若从本地 RC 切换，移除所有工作区的 `file:` 引用和临时 alias，更新锁文件并检查实际安装版本。
2. 保留原 Plan 与席位 ID。二维禁用席样式默认不启用。启用 `theme.seat.disabled` 后，先核对动态色清除、斜线与备注圆点，再移除重复的宿主覆盖层。物理禁用不替代库存和权限校验。
3. 检查长按回调触发 `focusSeat` 的路径。抬手不应重复拾取，下一次单击应有效。参考[输入回归步骤](./state-machines#input)。
4. 需要回退时一起恢复依赖、锁文件和原绘制逻辑。移除依赖新主题字段或新编辑器方法的调用。无需为这次升级重新编号或转换 Plan。

## 0.41 至 0.45

查看[版本记录](../changelog)核对跨版本变化。若旧应用用旁表保存物理禁用和标签，先按稳定席位 ID 对齐，再决定是否写入 Plan 的单席覆盖。回退旧读取器之前保留含 `disabled` 和 `tags` 的原始数据，防止保存时丢失字段。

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

### 迁移要点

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

## 早期版本迁移

升级前先核对[当前安装方式](./getting-started)。历史版本的新增能力与迭代说明见[版本记录](/changelog)。

## 0.19 → 0.20 破坏性变更迁移清单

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
