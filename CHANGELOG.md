# CHANGELOG

本文档记录 `@itagan/venue-engine` 与 `@itagan/venue-three` 各轮迭代的核心变更。历史评审与验证报告保留在 `reviews/` 目录中，原始性能采样见 `reviews/sdk-*-metrics.json`。`*-local.0` 版本均为本地验证版本，未发布至 npm；`0.11.0-alpha.0` 为已发布的首个预发布版本（dist-tag `alpha`）。

## [0.51.0]

三个包同步升级。保留 14 个公开入口与零通配导出、现有体积与性能预算。合法场馆图无需转换。

- 修复 `synchronizeFills` 在无关编辑时无条件写回已偏移锁定关联排块位姿导致误报 `ENTITY_LOCKED` 的问题，并保护锁定块上的既有悬空 `boundaryId` 不被静默清除（BUG-006）。
- 解耦 Viewer 专用的总览增量修补模块（`overview-patch.ts`）并在构建配置中加入依赖边界检查，`./editor` 与 `./objects` 包体余量显著释放。
- 强化块级几何锁保护：混选移动跳过锁定项、关联边界收缩在重算前拦截 `ENTITY_LOCKED`、扇区手柄与拆合排补齐锁校验，并新增 `isLocked` / `isBlockLocked` / `selectAll`。
- 新增受控 `op: "block"` 命令与扩展 `op: "rows"` 参数（`curve`、`fanAngle`、`layout`、`letters`、`rowMode`），新增只读 `getBlock(blockId)`、`VenueEditor.pickTarget(event)`，并将只读函数参数放宽至 `VenueDocumentView`。
- `ViewerTheme.seat.selection` 新增 `"outline"`（默认）/ `"fill"` / `"inset"` 同尺寸选中态配置，保留旋转圆角对勾与原生 `rowRaster` 快路径；仅传 `drawSelection` 钩子时同样保留 `rowRaster` 快路径（BUG-005）。
- 命名空间互异的稀疏自定义 `seatIds` 改为直接遍历自有属性键（含非枚举键，异常原型回退全量扫描），大幅降低 10 万席单块校验与移动耗时（REQ-036）。

- Plan 增加可选 Block.locked、lock 命令和按工具全选，保护编辑几何及关联填充。锁随撤销重做与导出保留。
- 修复高倍缩放时短英文数字及连字符座号模糊。纯数字座号和排号继续共享字形。
- 分离增量投影依赖，减少编辑器入口负担。命名空间互异且对象和映射 ID 均无斜杠时，校验省去默认座位字符串构造。
- Three 挂载实例可用当前相机查询标签、切换楼层。标签可按座位或参考区单独投影，懒加载初始楼层同步过滤标记和文字。
- boundaryStyle 支持独立描边颜色和透明度，细节与概览共享样式。
- fitFanArc 明确只读基准和可写草稿。座距无效时保留草稿原值。

## [0.50.0]

三个包同步升级。保留 14 个公开入口与零通配导出、现有体积与性能预算。合法场馆图无需转换。

- `@itagan/venue-three` 新增按楼层渲染 `doc.features` 闭合多边形与矩形参考区（支持 `fillAlpha: 0`、透明填充、虚线、描边色/宽、`showLabel` 屏幕投影，不拦截拾取并在 `dispose()` 时释放全部几何与材质）。
- `@itagan/venue-seating` 改为 Vite 单文件 ESM 打包（gzip `20,438 → 11,573 B`，声明文件不变）。`/geometry`、`/layout`、`/interaction` 全面消除 `export *` 通配导出。
- 活跃事务（`beginTransaction`）期间调用 `editor.add()` 或 `editor.switchArea()` 抛出 `CONFLICT`，避免绕过事务回滚。
- 宽扇区（`cols > 150` 的导入或定制块）在 `fitFanArc` / `reshapeFan` 调角拟合时不再截断到 150 列，保留过道、禁用槽与稳定 `seatId`，仍受 15,000 席上限与座距约束保护。
- 补充跨入口并行实例、初始化失败、注册表回滚与重复销毁回归测试，新增 `editor-cost.mjs --all` 自定义 ID 成本采样。

- 修复手柄缩放导致自定义排块、桌台、矩形和扇区尺寸跳变的问题。统一单席覆盖字段校验，非法数据会被拒绝。
- 降低排座注册表复制标准候选的开销，保留插件间输入隔离和结果校验。

- 修复对象命令绕过组件锁、嵌套分组忽略图层锁以及写入非对象种类的问题。场景与 Three 支持只读历史状态。收紧生成器和渲染回调的数据边界。
- 开放行排拼接、对齐、手柄尺寸、空间标签和 VenueEditor 渲染倍率配置。扩展只读查询，footprint 复制轮廓。
- 求解器注册表隔离插件方法、请求及预览。自定义诊断结果按原始请求验证。

- 新增场景与投影的深只读 view，保护历史栈，拒绝场景策略回调重入。add 和 select 复制输入，重复块身份会被拒绝。见[迁移](docs/guide/migration.md)。
- /scene 新增按楼层、类型、图层可见性及范围投影的 projectFloorOverview。toSpatialVolumes 的轮廓、孔洞和中心与输入分离。
- 编辑器支持 blockDefaults，二维主题支持按实体解析 boundaryStyle。默认表现不变。
- VenueEditor 订阅挂载后的注册表变化并在销毁时注销。二维绘制钩子的嵌套数据声明为只读。
- 选区统一经 select 更新。独立 patchSeats 支持校验和撤销。默认尺寸、座位覆盖、手柄、工具描述与扩展字段隔离外部引用。
- visibleEntities 和 getSeatPitchStats 接受只读文档。绘制与校验共用对象外观检查，自定义工具手势抛错后释放忙碌状态。
- 对命名空间互异且无自定义映射的常规布局，身份检查可按行计数，保留槽位上限和冲突回退检查。

## [0.49.0]

三个包同步升级。保留 14 个公开入口、现有依赖范围和体积上限。合法场馆图无需转换。

- 编辑器与 Viewer 可共用 drawSeat、drawSeatCanvas 和 drawSelection。行缓存超出预算或席位被选中时使用矢量绘制。
- 优化大场馆挂载、排号投影和 compact 详情恢复。缩放停稳后提高短标题的采样精度。
- 空间要素的可选开关须为布尔值。无效要素提供路径和原因。编辑工具收到非法 XZ 坐标时取消手势并抛出 INVALID_ARGUMENT。
- 诊断模式提示 focusSeat 不支持的缩放选项。保留原有投影坐标字段顺序，按字段值比较 Viewer 只读快照。

## [0.49.0-rc.4]

三包本地候选版。保持 14 个入口、原体积上限和依赖范围。

- Viewer 的只读查询、排号投影和绘制归属共享座位序号，保留隐藏层过滤、跨楼层和非连续输入的查找行为。
- compact 在单独的过渡帧按需测量一个短非 ASCII 排号。独立性能测试分别记录动画与恢复 CPU 峰值。
- 编辑器 createScene 与 VenueEditor 复用 ViewerRenderHooks。自定义直排可复用已有 Canvas2D 缓存。选中、复杂排及超预算时保留矢量绘制和编辑手柄。
- 多边形校验同时累计范围，减少临时数组。独立坐标工具移出基础共享分块。移除编辑器构造时的重复字段初始化。

## [0.49.0-rc.3]

本地三包候选版，保留原有 14 个入口、依赖和体积预算。

- 二维分块复用旋转系数和帧内色板，减少逐席临时对象。场馆投影恢复 0.48 的 x、y、z 字段顺序。
- 参考区编辑点明确使用 PointXZ，非法手势撤销并报告 point.xz。文档构建异常补充要素路径、标识与原因。focusSeat 在诊断模式下对 targetScale 和 maxScale 合计提示一次。
- 短物体标题在停稳后分档更新采样。限制适配前的宽高和最高倍率，保留长标题回退。
- SDK 独立验收增加中文排号、构造与挂载分段、恢复峰值、DPR 1 至 3 和 Three 纯数学导出体积检查。

## [0.49.0-rc.2]

本地候选版，三包同版本，公开接口与预算上限保持不变。

- Viewer 在文档校验时同步构建只读索引，复用唯一性检查，减少挂载期间的临时存储。
- 连续同排座位复用文字处理结果。每排均覆盖全部参与投影的实体时跳过横向避让扫描，部分覆盖、空标签和筛选场景仍计入其他实体的遮挡。
- 空间索引复用单格和多格查询逻辑，保留去重和插入顺序。精简内部相机初始化。

- 二维 Viewer 首次调用 `projectRowRail` 时按原始顺序缓存只读座位引用，减少旧版 JSON 场馆的首次排号耗时。未使用排号的场景不创建该数组，销毁 Viewer 时释放。
- 二维 Viewer 新建的座位快照按 x、z、y 写入坐标，保留额外字段。输入文档和纯模型查询不变，排号过滤与格式化回调仍接收原始座位。比较坐标请按字段值比较。

## [0.49.0-rc.1]

本地候选版。三个包同版本，公开入口保持不变。

- 拆分几何工具与 Viewer 专用的分帧调度，减少二维入口加载的代码。
- 排号投影在全部座位参与时跳过逐席可见性查询。座距统计复用连续行，仅对乱序行重新排列，等距样本跳过排序。
- 万席及以上 compact + settle 详情恢复在连续两次帧间隔为 14～18 ms 时允许 3.5 ms 软预算，间隔超出范围即回到 2 ms。显式绘制预算优先。
- 校验参考区可选布尔字段，保留 false 和零透明度。项目从 Plan 投影生成的坐标键顺序调整为 x、z、y，字段名和数值不变。

## [0.48.0]

三个包同步发布。现有场馆数据无需迁移。

- 二维 Viewer 与编辑器的纯数字排号可复用座号字形图集。短排号、区名和陪同标记按显示密度分档采样，Viewer 停稳后可更新独立文字纹理，不需要为此重绘座椅。
- `VenueSpatialFeature` 增加可选世界坐标轮廓 `outline` 和名称投影开关 `showLabel`。二维参考区支持凹多边形、独立样式、透明填充和边缘拾取。旧矩形与 `boundary` 区块保持兼容。
- 从 `@itagan/venue-engine/core` 导入 `featurePolygon` 计算几何字段。编辑器支持多边形参考区整体移动、缩放和顶点拖动，沿用锁定、撤销及重做。
- 使用多边形前检查宿主读写链路是否保留新字段。旧版二维渲染器会将多边形参考区显示为外接矩形。Three 可加载含轮廓的文档，多边形参考区目前仅在二维绘制。
- Viewer 按需建立排号分组索引，平移和缩放复用全排统计。自定义过滤和格式化按次求值。
- 根入口新增纯函数 `getSeatPitchStats` 和类型 `SeatPitchStats`，可按楼层或实体统计同行座距。
- compact 模式下，未选中且无自绘钩子的小型矢量分块可复用现有绘制批次，减少概览进入详情时的着色器编译。宿主预算与座号阈值保持原值。
- 拆分 Viewer 专用逻辑，减少编辑器入口体积。补充独立性能采样、Three 透明度与 WebGL 上下文恢复检查。

## [0.47.0]

三个 SDK 包同步升级。既有 Plan 与席位 ID 可继续使用。

- 舞台、站区、边界支持多边形内孔。带孔站区标题避让孔洞，宽度适配后字号低于 8 个绘图单位时隐藏。无孔站区沿用原有布局。
- 二维 Viewer 与编辑器共用世界和屏幕坐标自绘图层。支持文字样式、内容替换、文字投影和按席刷新。自绘桌名时可用 `theme.showTableLabels: false` 关闭原生桌名。
- 新增可选空间参考区及编辑工具，支持逐项样式、虚线和撤销重做。锁定项可单独解锁。
- 大型直排场馆优化数字预热、分块恢复和行纹理占用。新建行画布跳过重复清空，无需绘制文字时减少遍历和字体设置，保留补丁重绘与伴座逻辑。
- Three 支持禁用色与逐席透明度，合并实例属性上传范围。完全透明的席位仍可拾取。

## [0.47.0-rc.6]

本地候选版，三个包同步安装。

- Three 合并实例属性更新范围，跳过未变化的颜色上传，完全透明实例在顶点阶段裁掉，拾取语义不变。
- 二维紧凑模式减少部分标准直排缓存留白，补充座号阈值像素回归。
- 带孔站区标题避让内环，改善短桌名清晰度。使用 `theme.showTableLabels: false` 可隐藏内置桌名。
- 锁定要素可单独解锁，拒绝同时修改其他字段。

## [0.47.0-rc.5]

本地候选版，三个包同步安装。沿用 RC.4 的公开接口和文档结构。

- compact + settle 缩小视口周边的冗余绘制范围，在概览过渡时提前准备默认座号字形。保留显式预算、文字样式和座距显隐设置。
- 单席增量更新减少临时分配，重复席位复用待刷新概览坐标。状态同步写入，画布沿用同帧合并调度。
- 仅编辑参考区时复用已冻结的实体和座位数组，隐藏的参考区延至再次显示时绘制。
- 扩大构建时共享分块的压缩范围，保持原依赖和预算。

## [0.47.0-rc.4]

本地候选版，三个包同步安装。旧 Plan 可省略 features。

- 新增可选的空间参考区、逐项样式和虚线参数。编辑器支持绘制、移动、缩放、删除及撤销重做。二维 Viewer 与编辑场景共用绘制逻辑。自绘层可调用 drawDashedPolygon。
- compact 模式支持少量分块渐进恢复。万席及以上配合 settle 时细分直排并将默认预算设为 2 ms，保留显式配置优先级。诊断新增 paintedSeats。行纹理可能占用更多缓存，需在目标设备测量恢复时间。
- 合并重复的深比较与虚线路径逻辑，构建时进一步压缩大型 ESM 分块，无新增运行时依赖。

## [0.47.0-rc.3]

本地候选版，三个包同步安装。场馆数据格式与 RC.2 一致。

- 二维 Viewer、场景编辑器、VenueEditor 与受控对象编辑器共用 `registerLayer()`、`setLayerVisible()` 和 `layerOrder()`。现有世界层调用保持兼容。
- `space: "screen"` 支持基于 CSS 像素的背景和前景。固定内容随画布尺寸和楼层更新，平移或缩放时复用已有节点。宿主可按层主动刷新和释放资源。

## [0.47.0-rc.2]

本地候选版，三个包同步安装。保留 RC.1 的文档格式和稳定 ID，无需迁移场馆数据。

- 二维 Viewer 与编辑器共用排号、区名、座号和陪同座文字布局。通过 `theme.text` 调整样式、显隐与旋转，通过 `formatText` 替换文案。
- 增加 `projectTextLabels()`、`onTextChange()` 和 `invalidateText()`，支持应用接管指定角色的绘制并按席或实体刷新。原有 `projectLabels()` 语义保持不变。
- 提高短区名和陪同座文字的采样密度。关闭自动排号后，陪同座仍可按行纹理预算升采样。

## [0.47.0-rc.1]

本地候选版，三个包请同步安装。沿用现有文档版本和席位 ID 规则。

- 舞台、站区和边界支持 `Block.holes`。孔洞参与投影、填充、联动重算、编辑命中与站区重叠检查。
- 提高短排号、单座排号与非纯数字座号的采样密度。行纹理在尺寸与缓存预算允许时升采样。
- Three 支持 `theme.seat.disabled.color` 和逐席 `alpha`，清空状态恢复默认外观。构建输出合并为单一 ESM 入口，保持外部 peer 依赖。

## [0.46.0]

使用多个 SDK 包的项目请将 Engine、Seating 和 Three 同步升级到 `0.46.0`。使用本地 RC 包的项目请移除临时路径并更新锁文件。禁用席主题只影响绘制，宿主仍需在推荐、加购和锁座时校验物理禁用状态。

- 修复 EE-046-001。长按席位或标记时在回调中调用 `focusSeat`，抬手不再触发额外的激活和拾取。

- 优化大量标签的优先级筛选和跨楼层寻路。远景图集按席位数量选择索引位宽，切换绘制模式时提前释放可回收的缓存。
- 加快大文档撤销和重做，跳过存不进历史预算的差量编码，保持原有历史步数与容量上限。
- 隔离编辑器、Viewer 和排座 Worker 的回调异常。Three 解绑失败后继续释放其余资源。

- Geometry 改为按需创建二维网格桶，席位列表替换时重建命中索引。体积检查直接使用原始 Geometry 基线。
- 寻路根据取整后的行列数执行每层网格上限。修复极大坐标下排布碰撞检测和 Viewer 网格绘制可能卡住的问题。
- 修复复用图标配置时偏移变化未重绘、缩放后网格线宽未更新及长按取消后仍拦截菜单的问题。
- Three 对重复颜色补丁跳过实例颜色缓冲更新。排座 Worker 收到异常响应时释放占用并退出复用池。

- 大批量刷新席位状态时减少临时分配，跳过没有移除席位的全量快照二次扫描。
- 修复 Viewer 挂载中断时的指针及相机清理，图标缓存会重新加载已被外部释放的纹理。
- Three 在 WebGL 上下文丢失期间暂停绘制，恢复后重绘。取消指针、重置输入及切换场景时清除待拾取状态。编辑工具回调抛错时撤销当前手势。

- 编辑器和 Viewer 共用可选禁用席样式，支持着色、详情斜线及备注圆点显隐。编辑器可在运行时更新主题。
- 修复禁用色遮挡动态调色板颜色的问题。矢量、行纹理和远景共用颜色优先级，清除动态键后恢复禁用色。编辑器全选区块时隐藏旧远景纹理。
- 合并 ESM 语法转换和压缩，保留直接再导出，打包时验证所有入口及共享分块的 ES2020 语法。
- 拆分几何入口，Viewer、Profiles、Objects 等入口无需加载独立的对齐、小地图和底图标定工具。几何入口的公开导出保持不变。
- 优化空间索引和吸附查询，修复超大坐标或极小网格间距可能导致吸附与座位命中查询卡住的问题。标尺使用整数索引，在极大范围内自动增大主刻度间距。

## [0.45.0]

- 单席覆盖支持持久化的物理禁用和宿主自定义标签，保留原席位身份、位置与编号。
- 视觉快照差分按键遍历，减少大场馆库存刷新时的临时对象分配。
- 二维 Viewer 提供米制范围座位 ID 查询，复用框选的分块预筛。纯文档 ID 查询直接收集匹配项。
- 自定义图层帧提供米制坐标和 CSS 线宽换算。二维实体注册表提前校验能力配置。
- 三维惰性楼层使用创建时的资产描述，继续借用宿主提供的几何和材质。

- 使用多个 SDK 包的项目请统一升级到 0.45.0。旧图仍可读取，使用了单席禁用和标签的新图在回退旧版时请保留原始 Plan。
- SDK 提供座位身份、禁用标记和标签。服务端禁售、库存、分配和迁移由宿主应用处理。候选版已通过 SDK、桌面浏览器和应用专项，应用完整联调与移动真机继续验收。

## 0.44 开发批次（随 0.45.0 发布）

- 场景同步支持从同一几何的已确认数据创建新目标同步器，保留标记、座位状态和覆盖层。
- 几何替换失败后保护后续视觉写入，重送同一修订也会执行几何恢复。
- 二维 Viewer 支持按需订阅渲染收敛，连续交互和分帧绘制完成后通知。

## 0.43 开发批次（随 0.45.0 发布）

- `diffSeatStates` 支持以颜色键快照生成增量补丁，并只读取实际变更席位的其他视觉状态。
- `projectRowRail` 支持按 CSS 像素配置纵向避让间距。保留项继续使用原投影锚点。
- 二维 Viewer 提供按座位查询的同行局部座距，复用已有座号策略的邻席规则。
- 紧凑模式对尺寸受限的舞台、区域和独立文字标题使用更高的字形纹理分辨率。

## [0.42.0]

- 支持通过 `lod.showRowLabels` 和 `theme.rowLabelColor` 配置自动排号，覆盖二维查看器与 VenueEditor。外部排号条可按视口左右边缘或自定义横坐标投影。
- 兼容缺少 randomUUID 的局域网 HTTP 环境，使用 getRandomValues 生成 UUID v4。
- 优化单席更新、覆盖层复制、紧凑模式座号预绘及批量视线查询。补充状态流恢复与二维三维回放示例。
- 从 0.41.0 升级无需迁移场馆数据。三个包请按已使用的依赖同步升级到 0.42.0。
- 发布时尚未完成双应用 RC.3 复测、实后端补测和五个移动端真机环境的联合验收。

## [0.42.0-rc.3] 离线测试候选版

- 修复 VenueEditor 在正式绘制和预览时忽略 lod.showRowLabels 的问题。默认行为、手工标注与座号显示策略保持不变。

## [0.42.0-rc.2] 离线测试候选版

- 在缺少 randomUUID 的环境中用 getRandomValues 生成 UUID v4，兼容局域网 HTTP 编辑器。
- 新增 lod.showRowLabels 和 theme.rowLabelColor，可独立控制画布内自动排号。
- projectRowRail 支持视口左右边缘及自定义 CSS 横坐标，默认沿用整排中心。

## [0.42.0-rc.1] 离线测试候选版

- 统一中心座号像素、完整恢复与逐帧性能的测量口径。对照基线为 0.41.0。
- 补充断档恢复、同场次二维三维回放与按变更 ID 刷新示例。优化单席投递、覆盖层复制和全量比较。
- 缩小紧凑模式低倍率座号的屏外预绘范围，保留中心优先和默认绘制预算。
- 批量视线查询先排除与射线范围分离的障碍，保持原有精确求交、楼层过滤及返回顺序。

## [0.41.0]

- 删除 0.40 已弃用的 8 个导出，详见迁移指南。补充打包后的负向导入断言。
- 优化单席差量交付，保留失败恢复与目标隔离。明确仅实现差量写入时的恢复语义。
- 补齐状态流作用域错误契约和设备页座号回落核验。

## [0.41.0-rc.1] 本地候选版

- `/profiles` 补齐排号条、视口及诊断等公开类型。统一空间策略定义，增加打包声明和无 Pixi 依赖检查。
- 几何回放过滤失效引用，修复响应式快照丢失可选字段及三维相机受未提交房间修改影响的问题。
- 缩减全量状态流和场景同步的临时集合。新增 `lod.chunkPaintBudgetMs` 和诊断字段 `rowCacheSkippedReasons`。
- 修复拖动预览中撤回座位 ID 或移除标记后仍沿用临时投影的问题。
- 对象编辑器和场景同步支持可选几何修订、无修订快照比较与开发校验。隔离视觉通道的嵌套快照，允许样式回调失败后重送同一批次。
- 加强排座候选的过期与异常响应校验。新增可选的局部座距显示策略，默认座号倍率保持 1.65。
- 增加设备端中心座号像素检测、首次命中与五轮对照工具。弃用别名等待双应用迁移验证。

## [0.40.0]

- 实体注册表在宿主拒绝注册或注销时恢复原配置和顺序。旧的 `bounds` 和 `editorCommand` 入口标记弃用并保留兼容。
- 修复未设置独立座位命名空间的旧图在更换区块 ID 后，编辑器缓存仍返回旧座位 ID 的问题。
- Viewer 渲染诊断新增行纹理源写入次数和像素面积，帮助区分缓存复用与新纹理写入。
- Viewer 停稳恢复座号时，优先绘制实际座位最靠近视口中心的分块，并根据连续帧耗时调整已有底图场景的补绘批量。
- 二维 Viewer 新增可选渲染诊断，报告渲染路径、座号状态、分块恢复、CPU 耗时和行纹理预算。
- 推荐使用 `PointXY`、`PointXZ` 区分坐标轴。`Point` 和 `/profiles.createSceneSync` 标记弃用并保留兼容。
- 编辑器创建、打开和提交共享场馆数据校验，拒绝无效名称、调色板和排级样式引用，避免保存无法投影的数据。
- 场景同步在全量座位状态写入失败后要求重送全量或清空，避免恢复差量时遗留目标上的旧状态。
- `createVisualFeed` 新增断档通知和全量恢复修订门槛，方便宿主合并补拉请求并拒绝落后的库存快照。
- 新增 `createEditorProjection`，将编辑器变更接入按需增量投影，并支持响应式 Plan。
- Viewer 的 `settle` 模式在缩放和相机动画中继续显示已有座号，新分块的座号延后到停稳后生成。可通过现有设置开启运动时隐藏。

## [0.39.0]

- Viewer 在 `settle` 模式下保留平移中的座号。可用 `lod.hideSeatLabelsDuring` 分别控制平移、缩放和相机动画。连续缩放复用分块，停稳后分帧更新清晰度。新增徽标布局和座号对比度设置。
- 编辑器校验会话基准和保存回执。新增 `createPlanProjection`，替换失败保留原投影。场景同步支持增量更新、快照和失败恢复。
- Three 改进资源释放和多实例隔离。排座 Worker 默认并发 2、队列上限 8，排队超时 5 秒。升级时请将无限制参数改为有限值。
- 从 0.30.0 升级时，同步更新所有已使用的 SDK 包至 0.39.0。详细迁移步骤见仓库 docs/guide/migration.md。

## 0.39.0-rc.6 本地开发版

- Viewer 的 settle 策略在平移时保留座号。新增 lod.hideSeatLabelsDuring，可分别覆盖平移、缩放、相机动画的行为。修正滚轮缩放事件的处理顺序。

## 0.39.0-rc.5 本地开发版

- Viewer 在 settle 模式下复用有效座号，分开恢复数字和调整底图精度。panBy 使用运动缓存，停稳后分批回收分块。真机测试加入拖动和缩放阶段逐帧时序。

## 0.39.0-rc.4 本地开发版

- Viewer 详情冷启动优先绘制中心分块，根据帧间隔调整后续批量。compact 与 settle 下的普通直排可共用排号和座位底图纹理。真机测试新增定位时序、单向放大停留及二次命中检查。

## 0.39.0-rc.3 本地开发版

- Viewer 连续缩放复用分块纹理，停稳后按帧更新精度。settle 模式独立控制内置分块座号，缩小详情恢复首批绘制量。移动测试页增加缩放停稳后 20 帧采样。

## 0.39.0-rc.2 本地开发版

- Viewer 概览转详情按帧恢复并优先构建中心区域。新增 markers.seatPlacement 与 theme.seat.labelColor，支持紧凑座位徽标和自动座号对比度。投影无法克隆输入时返回 INVALID_ARGUMENT。

## 0.39.0-rc.1 本地开发版

- 修复原生按下打断定位动画后，上一帧绘制取消新长按的问题。Viewer 默认在缩放过渡期间保留已有概览，新增 lod.seatLabelPolicy 和 lod.deferDetailDuringTransition。

## 0.39.0-rc.0 本地开发版

- 冻结 SDK 候选。补齐旧图读取、原始输入回退、断档重拉和隔离包回滚验证。发布仍需独立授权。

## 0.38.0-alpha.0 本地开发版

- 增加只读宿主验收脚本。用隔离副本核对 0.30.0 与三包候选的投影、库存和座位状态，运行双宿主类型检查、测试与构建。

## 0.37.0-alpha.0 本地开发版

- Worker 默认并发 2、队列 8、等待 5 秒，取消无限制参数。入队复制输入。新增 allocationRevision 组合修订，独立争抢分组求解。

## 0.36.0-alpha.0 本地开发版

- Three 统一登记自建资源，构建失败时回收。修正延迟楼层样式重复解析，增加同数换座、换色复用、挂载失败与双宿主资源隔离验证。

## 0.35.0-alpha.0 本地开发版

- 概览层统一读回栅格策略，compact 限制为 4/12/2 MiB。包外默认检查局部与全量像素差，补齐触控点击和取消测试。

## 0.34.0-alpha.0 本地开发版

- core 增加 createPlanProjection，按当前冻结文档替换完整对象，校验隐藏槽位和跨楼层 ID，批次失败保留旧投影。

## 0.33.0-alpha.0 本地开发版

- core 改用显式导出。增加 selectionBounds、footprintBounds 和 resolveEditorShortcut，保留旧名称。新增 14 个入口的包外编译、同名符号与声明检查。

## 0.32.0-alpha.0 本地开发版

- `createSceneSync` 增加 `patch` 和 `snapshot`。标记、座位状态和 2D 覆盖层统一处理增量、全量、清理和重置。3D 期间保留覆盖层数据，返回 2D 后可恢复。
- 同步投递失败后记录可能受影响的 ID。下次写入该通道时修复这些 ID。嵌套调用抛出 `CONFLICT`。重复写入相同值可返回 false。
- 增加 5 万席故障恢复、混合更新和打包后 Pixi → Three → Pixi 回归测试。

## 0.31.0-alpha.0 本地开发版

- Plan 编辑器新增只读 `editBase`，用于校验延迟命令的会话和修订。保存点按编辑会话和提交顺序确认。
- 打开新图先校验，提交失败回滚，移动到其他区域后清理失效的选中项。手动提交要求当前编辑器最近一次有效快照。
- 增加可重放的多步差分测试，覆盖历史、保存状态、投影和命中。

## [0.30.0]

### 投影与状态同步

- 增量投影逐块核对输入快照，自动补齐漏报变化并刷新关联扇区。沿用已有接口。上次返回的文档应只读使用，外部修改后请从 Plan 全量生成。
- `createVisualFeed` 投递期间嵌套调用 `push` 或 `reset` 会抛出 `CONFLICT`。在当前投递返回后处理下一批。目标抛错时修订保持不变，使用同一作用域、修订不低于失败批次的权威全量快照恢复。
- 状态、标记与覆盖同步器保存独立的确认值。自定义覆盖方法保留原接收者。多通道仍按顺序确认，失败时可重试同一快照。

### 二维座号渲染

二维矢量座位的纯数字座号共享位图字形，减少放大跨过细节阈值时的纹理创建。沿用 `lod.detailLabelMinScale`，默认 1.65。含字母的座号、排号和自定义绘制保持原路径。宿主若已隐藏座号，需恢复默认阈值才能显示。三个包同步升级，使用本地包时更新依赖路径及锁文件。

### 编辑、布局与扩展

- 明确投影来源、直排重建版本和隐藏槽位身份。编辑命令支持基准修订与原子提交，Session 提供变更范围。
- 档位及错误文案迁移至实例。增加视觉差量、资源回收、3D 替换失败保护与池化 Worker 响应校验。
- [迁移说明](docs/guide/migration.md) · [RC 验证与限制](reviews/sdk-0.30-rc-validation.md)


- 编辑器提交核对宿主原地写入与嵌套缓存，edit、preview 回调抛错时回滚。常用内置操作保留浅比较。SceneSession 使用现有实体索引校验锁层。
- 移动端扩大命中热区时优先最近席，等距保留原顺序。对象编辑器遵循注册表拾取默认值。自定义档位返回独立配置，首帧席位同步异常可重试。
- Worker 创建或销毁异常释放并发槽位，排队交接后再次检查取消。公开 createWorkerSolver 类型接受 maxConcurrency 和 maxQueue。
- 把 Vitest 测试代码纳入 `npm run typecheck`，修复过期的实体、几何、Worker 请求和 Viewer 模拟数据。
- [双宿主审查和性能实测](reviews/sdk-0.30-review.md) · [0.30.0 迭代计划](reviews/archive/plan-0.30-iteration.md)

## [0.24.0]

- **公开 API 契约冻结与自动化门禁**：新增 [tests/api-surface.mjs](tests/api-surface.mjs) 与 [reviews/public-api-surface.json](reviews/public-api-surface.json)，锁定 14 个公开子入口与全部导出值/类型清单并接入 `npm run test:unit`，防止意外破坏性变更。
- **组合与状态同步原语收口**：补齐 `createSeatStateSync`（`@itagan/venue-engine` / `./scene` / `./profiles`）与 `createSceneSync`（`./profiles`），将标记、席位着色与覆盖层统一为单生命周期。
- **@itagan/venue-three 2D/3D 对齐与拆分**：新增 `mount.focusBounds` 与 `computeBoundsFocus`；抽离 `geometry.ts`，消除构建热路径临时数组与重复查找。
- **核心模块拆分与交互修复**：抽离 `venue-core/src/stands.ts#createStandActions`、`venue-interaction/src/editor-modes.ts#createDrawingModes`、`venue-renderer/src/viewer-mount.ts` 与 `objects-events.ts`，全仓核心大模块完成收口；修复 `move()` 中隐式 `cursor` 全局引用。
- **SemVer 兼容矩阵与迁移/排障文档**：在 `docs/guide/migration.md` 与 `docs/guide/troubleshooting.md` 补充 SemVer 兼容矩阵、0.21–0.24 增量对照及 3D/Worker 排障指南。

## [0.23.0-alpha.0]

- **@itagan/venue-three 性能优化**：`ensureFloorBuilt()` 与 `patch()` 复用共享 `tmpColor` 实例消除逐席临时 `Color` 分配；`refs` 写入合并为单次 Map 查找；`patch()` 按受影响 `InstancedMesh` 批末统一触发 `instanceColor.needsUpdate`。
- **热路径零 `JSON.stringify`**：清理 `viewer-cache.ts`、`viewer-overlays.ts`、`viewer-draw.ts`、`handles.ts`、`session.ts` 中的序列化键与 `placement.ts` 中的双次 `JSON.stringify(polygon)`（改为线性 `samePolygon`）；并将 `drawKey` 的版本字段移至 `floor` 之前避免分隔符歧义。
- **规模与并发验证**：新增 Worker 交错取消风暴测试（5 波次 `cancelPending` + `AbortSignal`，零槽位泄漏）与 3 楼层 × 2,000 席 `lazyFloors` 跨楼层延迟 `patch` 测试。
- **文档对齐**：`quick-integration.md` 与 `three.md` 对齐推荐挂载点 `mount.overlayGroup`；`worker.md` 补充 `maxConcurrency`、`maxQueue`、`pending`、`inFlight`、`cancelPending` 用法。

## [0.22.0-alpha.0]

- **`@itagan/venue-three`**：
  - `ThreeVenueMount` 新增只读 `overlayGroup`（挂载宿主动态大屏等自定义三维节点，卸载时自动从场景移除并清空）。
- **`@itagan/venue-seating`**：
  - `WorkerSolver` 新增 `pending`、`inFlight` 只读计数与 `cancelPending(reason?)` 一键取消排队任务能力（与 `dispose()` 复用同一队列排空逻辑）。
- **`@itagan/venue-engine/geometry`**：
  - 新增 `metricBounds(x, y, width, depth, rotation?)`，统一 2D 平面坐标到 3D 地面 `BoundsInput`（`y ↔ z`）的轻量映射。
- **`@itagan/venue-engine/viewer` & `./profiles`**：
  - 新增 `createSeatOverlaySync(target)`（与 `createMarkerSync` 同契约：`size`、`update`、`clear`、`reset`）。
- **发版稳定性与文档**：
  - `scripts/publish.mjs` 默认重试窗口放宽至 `maxAttempts = 16` / `maxDelayMs = 10000`（约 125s），并在 `tests/publish.mjs` 补齐连续 10 次 E404 慢传播回归测试。
  - 更新 `docs/guide/roadmap.md` 与 `docs/guide/quick-integration.md`（补充 `createSeatOverlaySync`、`createVisualFeed` vs `diffSeatStates` 选型与 `mount.scene`/`overlayGroup` 规范）。

## [0.21.0-alpha.0]

- **`@itagan/venue-three`**：
  - `mountThreeVenue` 新增 `patchMarkers`、`resetInput`、`input`、`onFocus`、`onPickTarget`、`setRoomShellOptions`、`setMaxPixelRatio` 与 `LightingPalette` 自定义灯光调色板支持；`update(doc)` 自动重新绑定/解绑输入监听，并通过 `roomKey` 缓存避免房间尺寸未变时重复重建 `RoomShell`。
  - `setCamera(pos, target, false)` 自动清空 `OrbitControls` 残留阻尼惯性；`webglcontextlost` 取消挂起帧并清空动画目标；`getRendererInfo()` 增加 `disposed` 守卫与 `try/catch` 兜底；`onPointerUp` 提前退出前重置 `pointerDown`。
- **`@itagan/venue-engine/geometry`**：
  - 补齐导出既有的 `formatMeter`、`type RulerTick`、`normalizeAngle`、`quantizeRotation`、`type RotationPoint`；为 `alignment.ts` 中的 `snapTol`/`displayTol` 增加 `Math.max(0, ...)` 下界钳制。
- **`@itagan/venue-engine/scene` & `./profiles`**：
  - 新增并从 `./scene` 与 `./profiles` 导出 `createMarkerSync(target)` 统一 2D/3D 标记快照增量同步；更新 `docs/guide/quick-integration.md` 补充 `Plan/Block` 2D ↔ 3D 坐标口径。
- **`@itagan/venue-engine`**：
  - 模块化拆分 `objects.ts` → `objects-space.ts` / `objects-events.ts` / `objects-types.ts`、`interaction/editor.ts` → `editor-actions.ts` / `editor-types.ts`、`viewer.ts` → `viewer-events.ts`。
  - 优化 `session.ts` 与 `drawing.ts` 顶点去重热路径，移除逐顶点 `JSON.stringify`。
  - 移除 `editor-actions.ts` 未使用的 `isBlockLike` 死代码与类型导入。
  - 同步 14 个入口 / 312 个运行时导出项的 API 参考文档。
- **`@itagan/venue-seating`**：
  - `worker.ts` 增加 `maxConcurrency`、`maxQueue`、`AbortSignal` 排队取消与 `requestId` 回包隔离。
- **开箱即用与通用原语下沉（零破坏性变更、零新增子入口）**：
  - **`@itagan/venue-engine/geometry`**：新增 `createAlignmentIndex`、`snapBoxTranslation`、`snapPointToGuides` 与相关类型，复用 `createSpatialIndex` 并叠加 X/Y 轴带状桶；等距平局优先 `center → min → max`。
  - **`@itagan/venue-engine/space`**：新增 `evaluateBoxClearances`（`BoxClearanceTarget` / `BoxClearanceResult`），返回最近点对、重叠状态与裁剪 `halo`（零业务文案）。
  - **`@itagan/venue-engine/viewer` & `./objects`**：新增 2D 相机缓动 `easeOutCubic` / `interpolateCamera2D`（`./viewer`）；在 `./viewer` 与 `./objects` 补导出 `createEntityRegistry` / `EntityRegistry` / `EntitySpec`（对齐此前变更记录）；`mountObjectEditor` 新增直传 `entityRegistry` 选项。
  - **`@itagan/venue-three`**：新增帧率无关 3D 阻尼函数 `stepCameraTween3D` 与一站式高层挂载 `mountThreeVenue` / `mountThreeVenueWith`（托管 `WebGLRenderer`、`PerspectiveCamera`、`OrbitControls`、`neutral | light | dark` 光照预设、`roomShell`、`ResizeObserver`、`onContextLost`、`onControlsStart`、`setHideNearWall`、`projectMarkers`、`getRendererInfo`、只读 `venue` getter 及 `dispose()`）。
  - **`@itagan/venue-seating`**：新增通用诊断模块 `diagnostics.ts`，导出 `IssueCode`、`DiagnosticIssue`、`SeatBlockBreakdown`、`SeatOccupancyState`、`GroupAvoidanceRule`、`createDiagnosticIssue`、`countSeatBlocks`、`adjustGroupCount` 与 `findGroupAvoidanceConflicts`。
- **发版稳定性修复**：`scripts/publish.mjs` 的 `publish()` 改为 `async` 并为发布后 `npm view` 校验增加退避重试（`tests/publish.mjs` 新增 E404 最终一致性回归测试）。
- **文档**：新增 `docs/guide/quick-integration.md`（10 分钟开箱接入 2D + 3D + 查座 + 诊断配方），同步 14 个入口 API 参考（307 个运行时导出项）与 `reviews/budgets.json`。

## [0.20.0-alpha.2]

- **P1 — `compact` 概览纹理面积上限平滑（`overview.ts`）**：新增并导出 `computeOverviewSize`，在 `compact` 模式且 `maxSide >= 768` 时施加 `maxSide² × 0.55` 像素面积上限，避免近方形中等规模场馆（如 10k 席）概览显存高于宽幅高密度场馆。
- **P1 — `diffVenueDocuments` 楼层差异报告（`diff.ts`）**：`VenueDocumentDiff` 新增 `floors: { added, removed, updated, retained }`，并从根入口 `.` 与 `./scene` 导出 `FloorChangeField` 与 `FloorDiffEntry`。
- **P2 — 本地多包联调辅助与升级文档**：新增 `scripts/local-aliases.mjs` 本地多包 alias 辅助脚本，并完善 `docs/guide/getting-started.md` 与 `docs/guide/migration.md` 中的多包升级说明。

## [0.20.0-alpha.1]

- **P0 — `createInteraction` `seatMove` 取消回滚原块引用**：修复 `cancel()` 在 `activeDrag.tx?.active` 时跳过 `translateSeats(0, 0, true)` 与 `poses` 恢复导致调用方既有块引用 `overrides` 残留脏数据的问题，确保权威状态与既有块引用一致。
- **P1 — `createEditor` / `VenueEditor` 默认块名本地化入口与迁移说明**：新增可选 `defaultBlockNames?: Partial<Record<Kind, string>>` 覆盖 `make()` 默认中性英文块名前缀（未指定或空白项自动回退默认英文，非空项自动去首尾空白），并在 `docs/guide/migration.md` 补齐 `0.19 → 0.20` 变更说明。
- **P1 — `diffVenueDocuments` 细粒度冲突过滤与站区最小容量约束**：`DiffVenueOptions` 新增 `conflictKinds`、`ignoreMoved` 与 `minEntityCapacity`（支持 `ReadonlyMap` 与 `Record`），支持忽略纯坐标移动冲突及仅在站区缩容低于已售门槛或删除受保护实体时报告冲突。
- **P2 — `ResolveToolDescriptorsOptions.groups` 筛选与 JSDoc 清理**：`resolveToolDescriptors` 新增 `groups?: readonly ToolGroup[]` 分组筛选选项，清理 `TOOL_DESCRIPTORS` 指向已移除 `tools` 导出的过期 JSDoc。

## [0.20.0-alpha.0]

- **破坏性变更（包边界收口、错误基类与历史 API 清理）**：
  - **排座求解器物理迁出主包**：将 `seating.ts`、`rules.ts`、`runs.ts`、`pair-matching.ts`、`components.ts`、`worker.ts`、`yield.ts`、`backends.ts` 完整物理迁移至 `@itagan/venue-seating`，正式移除 `@itagan/venue-engine/seating` 子入口；所有排座求解、连座滑窗、查座、诊断、Worker/远程求解及可插拔后端统一从 `@itagan/venue-seating` 导入。
  - **场景预设去业务化**：`./profiles` 移除 `ScenePreset`（`"default" | "performance" | "meeting"`）及 `SceneViewerOptions.preset` 选项，升级为通用规模/性能档位 `ScaleProfile = "auto" | "compact" | "balanced" | "high-density"` 与 `profile` 选项，并新增 `defineSceneProfile(name, config)` / `listSceneProfiles()` 自定义档位注册能力。
  - **`VenueError` 继承基类与默认文案中性化**：`VenueError` 由 `extends RangeError` 改为 `extends Error`（不再属于 `RangeError`），`DEFAULT_VENUE_ERROR_MESSAGES` 替换为中性英文默认文案，并在根入口 `@itagan/venue-engine` 导出 `VenueError` / `isVenueError` / `setVenueErrorMessages` / `formatVenueError` / `DEFAULT_VENUE_ERROR_MESSAGES`。
  - **清理历史冗余 API**：移除 `./scene` 中的 `compareSeats`（统一使用 `diffVenueDocuments`）；移除 `./core` 与 `./editor` 中的旧 `tools` 与中文 `names` 导出（统一使用 `TOOL_DESCRIPTORS` 与 `resolveToolDescriptors`）。
- **可配置化与声明式扩展（T2）**：
  - 新增声明式实体渲染注册表 `createEntityRegistry`（`EntityRegistry` / `EntitySpec`，从 `./profiles`、`./viewer` 与 `./editor` 导出），支持按 `EntityKind` / `x-*` 注册独立 2D 绘制钩子、`defaultPickable` 默认拾取策略（`entity.spatial.pickable` 优先）与元数据，并与显式 `renderHooks.drawEntity` 幂等组合。
  - `VenueEditor` 与 `createScene` 新增 `tools?: ResolveToolDescriptorsOptions`、`toolDescriptors` 只读 getter、`entityRegistry?: EntityRegistry` 及 `camera` / `lod` / `gesture` / `layers` 配置透传。
  - `@itagan/venue-three` 的 `ThreeOptions` 新增 `entityGeometry(entity)` 与 `entityMaterial(entity)` 扩展钩子，按实例 UUID 自动参与 `InstancedMesh` 合批（资源释放权归宿主）。
- **模块瘦身与热路径零序列化（T3）**：
  - 拆分 `packages/venue-core/src/editor.ts`（988 → 688 行），独立抽出 `editor-mutations.ts`（175 行）与 `editor-history.ts`（259 行）。
  - `venue-interaction` `InteractionHost` 收敛至 `beginTransaction(label?)` 事务模型，仅几何/席位变更手势开启事务并在 `cancel()` 时原子回滚。
  - 消除 `./profiles` 渲染帧中每帧 2 次 `JSON.stringify(frame)`（改为标量 `sameViewport` 对比）及 `@itagan/venue-three` 席位批处理中逐席 `JSON.stringify([...])` 键拼接；`@itagan/venue-three` 新增 `lazyFloors?: boolean` 与 `initialFloor?: string` 按需楼层构建（支持未构建楼层颜色补丁缓存与 `createThreeEditor` `sync()` 位姿同步回放）。
  - 新增增量文档同步原语 `syncVenueDocumentFromPlan(previous, plan, changedBlockIds)`（根入口 `.` 导出），对未修改分块复用既有 `VenueEntity` 与 `VenueSeat` 对象引用（同区域扇形块变动时自动联动重算同环 `appearance.joined`）。
- **三包版本对齐与验证（T4）**：
  - `@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 三包及 `peerDependencies` 统一升至 `0.20.0-alpha.0`，同步自动 API 参考文档（14 个入口）与 `reviews/budgets.json`。

## [0.19.0-alpha.0]

- **T1 — 结构化编辑变更集与显式事务原语（`./core` & `./editor`）**：
  - 新增 `EditorChangeKind`（`"pose" | "style" | "geometry" | "structure" | "area" | "meta" | "reset"`）、`EditorChangeSource`（`"commit" | "preview" | "cancel" | "undo" | "redo" | "open"`）、`EditorChangeSet`、`EditorTransaction` 与纯函数 `diffPlanChanges` / `reconcilePlanBlocks`；
  - `createEditor` 与 `VenueEditor` 新增 `beginTransaction(label?)`（`preview` / `commit` / `cancel`，禁止嵌套并发事务，结束状态调用抛 `VenueError`）与 `lastChange`；`on("change", (change?) => void)` 向后兼容地透传冻结变更集，不破坏无参回调；
  - `commit` / `edit` 采用浅壳对比快路径（原地修改嵌套字段时自动回退至快照对比），在 100% 保持分类精度的同时消除每次提交对完整 `Plan` 的 `JSON.parse` 开销。
- **T2 — O(1) 几何缓存快路径与历史块引用对账**：
  - 重构 `packages/venue-core/src/editor-geometry-cache.ts`，以 O(1) 标量/引用字段比对替代每帧对 `seatIds` / `overrides` 的 `JSON.stringify`；同步在 `editor.ts` 全部内置样式修改路径中采用不可变 `overrides` 替换；
  - `undo` / `redo` / `cancel` 与填充回滚接入 `reconcilePlanBlocks`，对未修改分块复用原 `Block` 对象引用以保留 `WeakMap` 几何缓存；
  - 5,000 / 10,000 席真实场馆（含全量 `seatIds` + 25% `overrides`）基准对比 `0.18.0-alpha.0`：帧几何读取耗时降低 **98.2%–99.7%**（`0.38 → 0.007 ms` / `0.75 → 0.002 ms`），微调提交+读取降低 **45.0%–45.8%**（`2.09 → 1.15 ms` / `4.17 → 2.26 ms`），撤销/重做+重建降低 **38.6%–48.3%**，事务 `preview` 单帧仅 **`0.021–0.030 ms`**。
- **T3 — 2D 编辑器场景增量失效与 `VenueEditor` 透传**：
  - `createScene` 接入 `EditorChangeSet`：`"preview"` 变更期间保留测量与悬停态；概览纹理改为 `overviewDirty` 延迟失效（在详情编辑态下不反复销毁/重建概览纹理，仅切回概览态时重建）；
  - `VenueEditor` 透传 `beginTransaction`、`lastChange` 与带变更集载荷的 `on("change", fn)`。
- **T4 — 回归测试、三包版本对齐与预算基线**：
  - 新增 `tests/vitest/editor-transaction.test.ts` 与 `tests/vitest/geometry-cache.test.ts`；`@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 三包及 `peerDependencies` 统一升至 `0.19.0-alpha.0`，同步自动 API 参考文档与 `reviews/budgets.json`。

## [0.18.0-alpha.0]

- **I1 — 参数化重建两阶段身份匹配与退休 ID 防护**：
  - `rebuildEntityFromParametric` 改为两阶段匹配：Phase 1 全局优先精确匹配 `anchorId`，Phase 2 仅对无 `anchorId` 的存量旧座按 `(rowIndex, columnIndex)` 回退，彻底杜绝新座抢占既有锚点座位 ID 与覆盖属性；
  - 禁止静默复用退休座位 ID：`RebuildParametricOptions` 新增 `retiredIdPolicy?: "throw" | "reassign"`（默认 `"throw"` 抛出 `VenueError("CONFLICT")` 并携带 `entityId` / `seatId`），内置 `fallbackId` 后缀去重同时避开 `existingIds` 与 `allocatedIds`，`removed` 严格按 `!retainedIds.has(s.id)` 计算不漏报。
- **I2 — `SceneSession` 目标锁定图层校验与参数化生成器上限/语义对齐**：
  - `createSceneSession` 在处理结构编辑（`add` / `replace` 及 `undo` / `redo` 还原）时同步校验目标实体的 `layerId` 是否处于锁定图层，命中抛出 `VenueError("ENTITY_LOCKED", ..., { entityId, layerId })`；
  - 导出常量 `MAX_PARAMETRIC_SEATS = 15_000`（根入口 `.` 与 `./scene`），各内置生成器与自定义 `x-*` 生成器在分配草稿数组前先校验参数合法性与容量上限；
  - `buildRows` 补齐 `extra` 语义对齐（每排 `cols + r * extra`，未传或 `0` 时与 0.17 100% 一致；`Plan` 绘图单位与 `VenueDocument` 米制单位保持既有单向投影边界不变）。
- **I3 — 无头几何变更影响报告（`diffVenueDocuments`）**：
  - 新增纯函数 `diffVenueDocuments(before, after, options?)`（从根入口 `.` 与 `./scene` 导出），支持位置/旋转容差、分类输出座位增删/移动/改标/属性变更与实体增删/更新，并针对宿主传入的 `protectedSeatIds` / `protectedEntityIds` 生成精确 `conflicts` 报告；既有 `compareSeats` 100% 保持兼容。
- **E1 — 稳定座位查询原语与框架无关工具描述**：
  - 新增 `querySeats` / `querySeatIds` 与 `SeatQueryFilter`（根入口 `.` 与 `./scene` 导出），支持按楼层、实体、图层、样式、排号、无障碍/陪同、隐藏图层过滤（`visibleOnly`）及自定义谓词纯函数检索；
  - 新增 `TOOL_DESCRIPTORS`、`resolveToolDescriptors`、`ToolDescriptor` / `ToolGroup` / `ResolveToolDescriptorsOptions`（`./core` 与 `./editor` 导出），完整覆盖全部 11 个内置工具并支持筛选、排序、覆盖与自定义工具注册，100% 保留原有 `tools` 与 `names` 导出。
- **E2 — 结构化错误 `context` 补齐**：
  - 补齐 `parametric.ts`、`session.ts`、`viewer.ts` 关键错误路径的 `VenueError.context`（`entityId`、`seatId`、`partId`、`layerId`、`generator`、`limit`、`baseRevision`、`currentRevision`、`floorId`），保持 `code`、`message` 与 `RangeError` 继承 100% 兼容。
- **R1 — 三包版本对齐与文档/预算同步**：
  - `@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 三包及 `peerDependencies` 统一升至 `0.18.0-alpha.0`，同步自动 API 参考文档与 `reviews/budgets.json`。

## [0.17.0-alpha.1]

- 对象编辑器初始取景和 `fit()` 同时纳入可见房间与物件范围，修复空房偏离中心、家具遮蔽全场范围的问题。启用制图工具时，可见房间提供边线与中心线吸附，Alt 临时关闭吸附。隐藏房间时仍按物件取景。
- 修复二维座位、要素与实体标签在投影坐标无效时仍占用显示名额的问题。无效点在评分、测量和避让前排除，后续有效标签按原规则补位。公开类型与文档格式保持不变。

## [0.17.0-alpha.0]

- 2D Viewer 与场景预设的 `projectLabels` 支持优先 ID、优先级回调及屏幕保留区。先过滤与排序，再避让并补足上限。默认遍历顺序保持不变。
- 隐藏 features 图层时同步隐藏其投影标签。优先级不能恢复隐藏图层、非当前楼层或 `none` 模式的座位文本。

## [0.16.0-alpha.1]

- 固定编辑工具的类型声明，避免重复构建时联合类型成员顺序改变包的完整性校验值。
- 修正 `projectLabels` 的上限处理。非正有限值返回空数组，小数向下取整，非有限值回退到默认 120。限制测量高度对应的分桶范围，保留真实尺寸的碰撞判断。
- 三包、peer、锁文件与 API 参考对齐。新增预设包参考和打包联装测试，统一计算 15 个入口的本地依赖体积。
- CI 与发布使用同一套验收命令。重跑发布前核对已存在版本的完整性和渠道，发布后复查三包。

## [0.16.0-alpha.0]

- **R1 — 三包 `0.16.0-alpha.0` 对齐与 CI 幂等加固**：
  - `@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 三包统一升至 `0.16.0-alpha.0`（同步 `peerDependencies["@itagan/venue-engine"]`），触发 `v0.16.0-alpha.0` tag 时按 `alpha` dist-tag 发布；
  - `.github/workflows/publish.yml` 在逐包发布前增加 `npm view "$pkg@$PKG_VERSION" version` 幂等判断，已发布版本自动跳过，避免单包失败重跑冲突。
- **C1 — `viewer.projectLabels(opts?)` 避让、缩放分级与类别筛选（`./viewer` & `./profiles`）**：
  - 新增并透传导出 `ProjectLabelsOptions`（`limit`、`avoidOverlap`、`gap`、`minSeatLabelScale`、`kinds`、`measure`），不传新参数时行为与 `0.15` 100% 兼容；
  - `avoidOverlap: true` 启用纯数学零 DOM 依赖的行分桶（band-indexed）AABB 碰撞避让，缺省尺寸估算区分 CJK/ASCII 字符宽度（高度 22px），跳过碰撞项后继续填充直至 `limit`；
  - `minSeatLabelScale` 在低缩放下跳过座位标签，保留 `feature` / `entity` 标签不被密集座位挤占 `limit`。
- **C2 — `overlayLabelMode` 解耦画布覆盖层文本与 `projectLabels()` 双渲染**：
  - 新增并透传导出 `OverlayLabelMode`（`"canvas" | "external" | "none"`，默认 `"canvas"`），同步打通 `PixiViewerOptions`、`SceneConfig`、`resolveSceneConfig` 白名单/校验与 `createSceneViewer`；
  - `"external"` 模式下 `overlays.draw` 跳过 Pixi `Text` 节点创建（避免与宿主 HTML 胶囊重影并节省文本纹理内存），仍正常绘制 `ringColor` / `badgeColor` 并由 `projectLabels()` 输出座位标签；
  - `"none"` 模式下画布与 `projectLabels()` 均不渲染/投影座位覆盖层文本，仅保留 `ringColor` / `badgeColor`。

## [0.15.0-alpha.0]

- **R1 — 三包版本与发布对齐**：
  - `@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 三包统一升至 `0.15.0-alpha.0`，同步 `peerDependencies["@itagan/venue-engine"]`；
  - 解除 `@itagan/venue-seating` 与 `@itagan/venue-three` 的 `"private": true`，补齐 `license`、`publishConfig`、`repository`、`homepage`、`bugs`；
  - `.github/workflows/publish.yml` 校验 git tag 与三包版本全部一致，并按 `@itagan/venue-engine` → `@itagan/venue-seating` → `@itagan/venue-three` 顺序共享 `$DIST_TAG` 发布；
  - `scripts/pack-all.mjs` 与 `tests/sdk-pack.mjs` 增加三包发布字段与版本一致性断言。
- **C1 — `mountObjectEditor` 细粒度视口控制原语（`./objects`）**：
  - 抽离 `packages/venue-renderer/src/objects-viewport.ts`，导出 `ObjectEditorViewportState`、`FocusEntityOptions`、`ViewerBounds`；
  - 为 `mountObjectEditor` 返回句柄新增 `focusBounds(bounds, options?)`、`focusEntity(entityId, options?)`、`scale(factor)`、`getViewport()`、`setViewport(state)`（均校验活性、取消进行中交互、遵守 `[0.005, 10]` 缩放范围并触发重绘与 `onViewChange`）；
  - 调整 `ResizeObserver`：仅在处于适屏态（误差 `< 5%`）时自动 `fit()`，避免容器尺寸变化冲掉宿主已恢复的视口。
- **C2 — `VenueEntity.parametric` 扩展命名空间与 Phase B 重算契约**：
  - 将 `ParametricGenerator` 拆分为 `BuiltinParametricGenerator | CustomParametricGenerator`（`` `x-${string}` ``），新增 `isCustomParametricGenerator` 并在 `isValidParametricSpec` 中放行合法 `x-*` 生成器；
  - 在 `VenueSeat` 上新增可选稳定锚点 `anchorId?: string`；
  - 新增纯函数 `rebuildEntityFromParametric(entity, existingSeats?, options?)`（从根入口 `.` 与 `./scene` 导出），内置支持 `rows` / `table` / `fan` / `ellipse` / `stadium` 并支持宿主注入 `x-*` 自定义生成器，按 `anchorId`（回退 `(rowIndex, columnIndex)`）保留既有 `seat.id` 与单座覆盖属性，返回 `added` / `retained` / `removed` 变更摘要。
- **C3 — `createPixiViewer` / `createSceneViewer` 可选 `features` 只读点选**：
  - `PixiViewerOptions` 新增 `pickableFeatures?: boolean`（默认 `false`），`createSceneViewer` 同步透传；
  - 保持 `featuresLayer.eventMode = "none"`，仅在开启且 `features` 图层可见、且未命中座位与实体时，按逆序对当前楼层 `doc.features` 做轻量旋转矩形（OBB）点内测试；
  - 扩展 `hitTest` 返回 `featureId` / `featureRole`，新增 `onPickFeature(fn)`（纳入 `onBeforePick` 拦截并在 `destroy()` 中清理）。

## [0.14.0-alpha.0]

- **R1 — 版本对齐与打包治理**：
  - `@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 三包 `package.json` 统一升至 `0.14.0-alpha.0`，同步内部依赖版本声明；
  - `scripts/pack-all.mjs` 新增三包版本与内部依赖一致性校验，不一致时直接报错退出，防止后续版本漂移。
- **C1 — 统一参数化文档 Phase A（`VenueEntity.parametric`）**：
  - 在 `venue-model` 新增 `ParametricGenerator`（`"rows" | "table" | "fan" | "ellipse" | "stadium"`）、`ParametricSpec` 与可选字段 `VenueEntity.parametric`，从根入口 `@itagan/venue-engine` 及 `./scene` 导出（同步导出 `isValidParametricSpec`）；
  - `validateVenueDocument` / `parseVenueDocument` 复用 `isValidExtensionFields` 校验 `generator`、`version`（正安全整数）与 `params`（含原型污染防护），非法时报错；
  - `toVenueDocument(plan)` 按米制（`metersPerUnit`）无损写入块级 `entity.parametric`，`seats[]` 展开源保持不变，2D/3D 只读查看器零开销忽略该字段。
- **C2 — `mountObjectEditor` 只读预览层与标记投影（`./objects`）**：
  - 新增 `packages/venue-renderer/src/object-preview.ts` 绘制通用只读幽灵轮廓（支持矩形/圆/多边形、半透明填充与虚线描边，`eventMode = "none"` 不可拾取），挂载于实体层之上、选中手柄层之下；
  - `mountObjectEditor` 返回句柄新增 `setPreviewShapes(shapes)`、`setMarkers(items)`、`patchMarkers(changes)`、`projectMarkers()`（复用 `@itagan/venue-model/markers` 的 `createMarkerStore` 与统一视口帧），且在 `destroy()` 中彻底清理并使后续调用抛出 `DISPOSED`；
  - 新增 `tests/vitest/object-preview.test.ts` 与浏览器 E2E `tests/objects-preview-e2e.mjs`（并纳入 `test:viewer-e2e`）。
- **R2 — `routing.ts` 去重与 `layouts` 缓存**：
  - `findRoute` 内部复用 `extractRoutingLayout`，消除重复的实体/走廊收集逻辑；
  - `RouteOptions` 新增可选 `layouts?: ReadonlyMap<string, FloorRoutingLayout> | Readonly<Record<string, FloorRoutingLayout>>`，命中楼层跳过 `toSpatialVolumes` 遍历，并自动排除起终点所在实体避免缓存导致起终点被自身障碍锁死。
- **R3 — `viewer.ts` 模块拆解 + `focusSeats` / `focusSelection`**：
  - 将 `viewer.ts`（1,038 行）拆分为 `viewer-types.ts`、`viewer-marquee.ts`、`viewer-focus.ts`、`viewer-draw.ts`，`viewer.ts` 瘦身至 **730 行**（零破坏公开导出）；
  - 新增 `focusSeats(seatIds, options?): boolean` 与 `focusSelection(options?): boolean`（`createSceneViewer` 自动继承），覆盖空集合、单座、多座跨排与跨楼层过滤场景。
- **R4 — 文档、预算与收口**：
  - 补充 `checkClearance` JSDoc 说明（`contactMode` 已自动跳过纯 `occupiesSpace: false` 体元，语义不变）；
  - 审阅并更新 `reviews/budgets.json`（`0.14.0-alpha.0`），同步 `docs/changelog.md`、`docs/reference/` 与指南文档；
  - 稳定化修复：`mountObjectEditor` 新增 `onViewChange` 相机变化回调（挂载完成且视图键变更时触发）；`MarkerOptions` 新增可选 `font` 测量字体；在 JSDoc 与指南中明确 `ProjectedMarker` `(x, y)` 为标签中心点及 `setPreviewShapes` / `setMarkers` 对 `floorId` 的处理差异。

## [0.13]（已合并至 `main`）

- **行为变更提示**：
  - `bindPointers` 将 `tap` 回调从 `pointerup` 延后至原生 `click` 触发，**外部测试如手工派发 `pointerdown`+`pointerup` 验证选座，需补发 `click` 事件**。
  - `createSceneViewer` 在 `preset` 为 `"performance"` 或 `"meeting"` 时，默认将 `viewer.trimCaches()` **串联**在自定义 `onTexturePressure` 回调之前执行（不再静默覆盖）；如需完全手动接管裁剪，请显式传入 `autoTrimOnPressure: false`。
- **`0.13` 迭代功能与修复**：
  - **T1**：根入口 `@itagan/venue-engine` 转发导出 `EntityKind`、`BuiltinEntityKind`、`CustomEntityKind`、`ExtensionPrimitive`、`ExtensionValue`；`createSceneViewer` 支持 `autoTrimOnPressure` 并串联 `onTexturePressure`；补齐 `renderHooks: { drawEntity }` 与 `validateVenueDocument` JSDoc；根 `package.json` 新增 `pack:all`（`scripts/pack-all.mjs`）一键构建并打包三包并输出 commit/shasum 摘要。
  - **T2**：`venue-renderer` 新增不可拾取原生 `room` 与 `features` 分层（位于 `grid` 之上、`venue` 之下），支持 `VenueSpatialFeature.role`（`boundary`/`zone`/`obstacle`/`corridor`/`entrance`/`exit`）中性默认样式与 `theme.room`/`theme.features` 定制、`showRoom`/`showFeatures` 显隐开关及 `setLayerVisible` 控制；`mountObjectEditor` 同步只读展示。
  - **T3**：`mountObjectEditor`（`./objects`）、`createScene` 与 `VenueEditor`（`./editor`）补齐与 `viewer` 同构的 `renderHooks.drawEntity` 钩子（返回 `true` 接管绘制，返回 `false`/`void` 回退默认绘制）。
  - **T4**：`createPixiViewer` / `createSceneViewer` 新增默认关闭的可选矩形框选模式（`marquee`、`onMarqueeSelect`、`setMarquee`），基于空间索引按楼层高效查询可拾取座位，并在 `pointers.ts` 中抑制有效框选松手后的尾随 `click`。
  - **T5**：`@itagan/venue-three` 导出 `resolveEntityAssetKey`，明确 `assets` 注入槽匹配优先级（`assetKey(entity)` → `entity.kind`（含 `x-*`）→ `entity.extension.type` → `entity.appearance.objectType`）并补充自定义网格 `computeBoundingBox()` 与生命周期单测。
  - **T6**：`./routing` 新增轻量辅助函数 `extractRoutingLayout(doc, floorId, options?)`，一键提取单楼层障碍、走廊与可用跨楼层连接器。
- **`0.13-prep` 收口修复**：
  - `checkClearance` 分别判定 `aPlanar` 与 `bPlanar`，修复「2D 零高度投影 + 3D 同层有高度实体」混合场景的漏检（零高度面落于 3D 顶面之上仍跳过）；
  - `bindPointers` 为 `pendingTap` 增加陈旧事件兜底（校验可信非指针 `click` `isTrusted && detail === 0`、时间间隔 `<= 500ms` 与坐标距离 `<= 24px`），避免残留 `pendingTap` 被后续无关 `click` 误消费；
  - `presets.meeting` 补齐默认 `cacheBudget`（与 `performance` 对齐，支持调用方覆盖），`createSceneViewer` 默认 `onTexturePressure` 自动调用 `trimCaches()` 扩展至 `preset === "performance" || preset === "meeting"`。

## [0.12.0-alpha.0]

- **破坏性/行为变更提醒**：
  - `polygonDraft().finish()`（`drawing.ts`）未指定 `tool.kind` 时默认 `kind` 由 `"stage"` 调整为 **`"object"`**（支持显式传入 `x-*` 自定义类型并校验），请依赖旧默认值 `"stage"` 的下游排查显式传入 `kind: "stage"`。
- **审计修复与增强（`0.12` 迭代收尾）**：
  - `checkClearance` 新增 `volumeBounds` 修复圆形 `Solid`（`radius` + 空 `polygon`）在 `> 32` 体积空间索引分支下的崩溃；
  - `./routing` 拆分为独立子入口（`dist/routing.js` `3.39 kB` gzip），`./scene` 恢复至 `25.7 KB`；修复 A* 启发式可采纳性（`Math.min(1, corridorWeight)`）、禁止单侧斜穿拐角（`||`）、支持圆形障碍物、多楼层 Dijkstra 懒计算；
  - `polygonDraft().finish()` 对嵌套 `extension.fields` 执行 `structuredClone` + 递归 `deepFreeze`；
  - `extension.fields` 支持递归受限 `ExtensionValue`（深度 ≤ 4、键/数组 ≤ 64、防原型污染）；
  - `venue-renderer` 支持可配置 `maxResolution`（1–4x DPR）与 `ViewerRenderHooks.drawEntity`；
  - `venue-geometry/src/spatial-index.ts` 改为无碰撞二维格坐标偏移打包；
  - 新增 `assembly`、`seating-solver`、`routing`、`three`、`seating-presets`、`marker-index` 等 Vitest 单测并锁定 18 条覆盖率阈值（总行覆盖提升至 `27.38%` / 函数 `57.75%`）。
  - 纳入 `@itagan/venue-three` 构建产物 gzip 体积基线监控并补充 2D/3D 能力矩阵。

## [0.11.0-alpha.2]

- **错误回调与国际化文案覆盖**：
  - `@itagan/venue-geometry`（并由 `venue-model` 重导出）新增 `DEFAULT_VENUE_ERROR_MESSAGES`、`setVenueErrorMessages(messages | null)`、`formatVenueError(error, messages?)` 与 `VenueErrorMessages` 类型，支持按错误码本地化文案，不改变现有默认 `message`；
  - `createScene` 与 `VenueEditor` 新增可选 `onError?: (error: unknown) => void` 选项，初始化失败时优先交由宿主处理（未传时保留 `console.error` 回退）。
- **错误模型收口**：将 `VenueError` / `VenueErrorCode` / `isVenueError` 下沉至 `packages/venue-geometry/src/errors.ts`（`venue-model/src/errors.ts` 保留重导出兼容）；清理全仓库全部 20 处裸 `throw Error(...)` 与 27 处 `throw new RangeError(...)`，统一为结构化 `VenueError`（继承 `RangeError`，完全向后兼容）。
- **模块拆分与边界治理**：
  - `venue-interaction`：`editor.ts` 拆分 `down()` / `move()`、`Gesture` 收紧为 discriminated union，抽离 `editor-hit.ts`、`editor-drag.ts`；
  - `venue-renderer`：`viewer.ts` 抽离 `viewer-labels.ts`（`projectViewerLabels` 与共享 `computeFocusFrame`）；`objects.ts` 抽离 `object-overlay.ts`；
  - `venue-core`：`editor.ts` 抽离 `stands.ts`（`validateFanSection`、`computeTierUpdates`、`computeAlignShifts`）；
  - `venue-three`：`index.ts` 抽离 `editor.ts`（`createThreeEditorWith`）；
  - `venue-engine`：`src/scene.ts` 两处 `export *` 改为显式具名导出；`vite.config.ts` 边界检查改为声明式 `BOUNDARY_RULES`；协作让出逻辑收口为 `yield.ts`。
- **工程化与测试**：
  - 新增 `CONTRIBUTING.md`、`ESLint` + `Prettier`（含 `.git-blame-ignore-revs`）；
  - 新增零依赖并行测试执行器 `scripts/run-tests.mjs`（支持子串过滤与耗时统计）；
  - 接入 `Vitest 2` + `@vitest/coverage-v8`（9 个测试文件 / 31 条用例），并设 4 个纯模块基线覆盖率门槛；CI 补齐 `format:check` 与 `test:vitest`。

- **工程化与发布流程**：CI、发布流程使用 `npm ci` 并启用 npm 缓存，CI 增加并发取消；`reviews/budgets.json` 版本基线对齐 `0.11.0-alpha.0`；README 与文档补充本机发布步骤和从 npm 安装 alpha 版本的方式。

- **修复编辑器 `createScene` / `VenueEditor` 缺少 `labels`/`theme` 选项及 `expandSeats` 参数校验**：`createScene` 与 `VenueEditor` 支持传入可选 `theme` / `labels`（与 `createPixiViewer` 对齐，允许编辑器覆盖站区/陪同/空排块文案）；`expandSeats` 对未知 `scope` 主动报错，防止误选全场座位。
- **对象编辑器与辅助层主题化**：新增 `EditorHandleTheme`（`editor-handles.ts`）与 `DraftingTheme`（`drafting.ts`），`mountObjectEditor` 新增可选 `theme` 配置手柄、对齐参考线、测量线、绘制框、提示与标尺配色；在 `docs/guide/viewer.md` 补充 `drawSeatCanvas` 快路径说明。
- **栅格化快路径自定义钩子 `drawSeatCanvas`**：`ViewerRenderHooks` 新增可选 `drawSeatCanvas(ctx)`（Canvas2D），启用后未选中分块继续保留在高速 `rowRaster` 路径上，选中分块自动落入矢量 `paintShape` + `drawSelection`，兼顾万席性能与自定义座位绘制。
- **渲染器 Token 收口、编辑手柄拆离与覆盖层 Text 池**：
  - `theme.ts` 导出 `DEFAULT_FONT_FAMILY`（`"system-ui, -apple-system, sans-serif"`），`ViewerTheme` 新增 `routeColor` / `overlayLabelColor`，`ViewerLodOptions` 新增 `overlayLabelMinScale`。
  - `render.ts` / `row-raster.ts` 默认字体统一为 `DEFAULT_FONT_FAMILY`；默认文案中性化（`companion: "C"`、`emptyBlock: "-"`、`standingCapacity: "${name} · ${capacity}"`）。
  - 编辑器块级选中框/旋转柄/顶点柄拆离至 `editor-handles.ts`（`./viewer` 不再引入）。
  - `overview.ts` 接入 `theme.fallbackColor` / `theme.tableFill`。
  - `viewer-overlays.ts` 新增轻量 `Text` 对象复用池，避免每次 `overlayVersion` 变更反复销毁与重建节点。
- **分层 `tsconfig` project references**：为 7 个内部包补充 `composite` `tsconfig.json` 与 `packages/tsconfig.refs.json`（输出至 `.tsc/`，已加入 `.gitignore`），并在 `typecheck` 中接入 `tsc -b packages/tsconfig.refs.json`，在编译期强约束包依赖层级。
- **解耦渲染层业务语义**：在 `shape.ts` 中新增通用渲染标记 `flipLabels` / `showRowLabels` 及 `shouldFlipLabels` / `shouldShowRowLabels`，在 `project.ts` 投影边界映射；`render.ts`、`row-raster.ts`、`layer.ts` 不再直接判断 `stadiumId` 或 `layout === "fan"`；`venue-renderer/src/index.ts` 的 WebGL 初始化失败文案改为中性英文提示。
- **破坏性重构（Phase 3）：统一内部包命名空间**：全部内部包由 `@ep/venue-*` 重命名为 `@itagan/venue-*`（`geometry`/`placement`/`model`/`interaction`/`core`/`renderer`），同步更新 `rollup.types.mjs`、`tests/package-boundaries.mjs`、`package-lock.json` 与文档。
- **破坏性重构（Phase 3）：清理核心/交互/排布层的中文枚举**：
  - `brush` / `setBrush`: `"单座" | "整排" | "整块"` → `"seat" | "row" | "block"`
  - `expandSeats`: `"本排" | "本块" | "同分区" | "同样式"` → `"row" | "block" | "section" | "style"`
  - `numbering`: `"连续" | "仅奇数" | "仅偶数" | "隔号" | "跨排" | "中心奇偶" | "中分"` → `"continuous" | "odd" | "even" | "skip" | "serial" | "center-parity" | "split-center"`
  - `rowMode`: `"无" | "数字" | "字母" | "跳过 I 和 O"` → `"none" | "number" | "letter" | "letter-no-io"`
  - `BatchOrder`: `"从上到下" | "从下到上" | "从左到右" | "从右到左"` → `"top-to-bottom" | "bottom-to-top" | "left-to-right" | "right-to-left"`
  - `ring`: `"顺时针" | "逆时针"` → `"cw" | "ccw"`
- **补全对象编辑器 `drafting.ts` 无障碍标签透传与查看器定制文档**：`mountObjectEditor` 将 `labels.canvasAriaLabel` 透传给 `draftingLayer`；在 `docs/guide/viewer.md` 补充主题 Token、文案、`lod`、`renderHooks`、`camera`/`gesture`、`onBeforePick`、`onHover`、`onDoubleClick`、`onContextMenu` 与 `getCustomLayer()` 指南。
- **继续拆分 `viewer.ts` 与对象编辑器文案可配**：提取 `viewer-hover.ts`（统一管理 `onHover`、`onHoverEntity`、`onDoubleClick`、`onContextMenu`），`viewer.ts` 再减约 145 行（累计从 1,428 行降至 1,167 行）；`mountObjectEditor` 新增可选 `labels`（`canvasAriaLabel` / `nudgeHint`）。
- **拆分 `viewer.ts` 覆盖层模块**：提取 `viewer-overlays.ts`（`sameOverlay`、`drawViewerGrid`、`drawViewerRoutes`、`drawViewerOverlays`），`viewer.ts` 减少约 116 行；同时让 `overlayLabels` 复用 `theme.fontFamily`。
- **二维查看器通用定制层（Phase 1）**：新增 `theme.ts`，扩展 `ViewerTheme`（字体、颜色、座位形态 `rounded-rect`/`circle` 与尺寸）、`ViewerLabels`（文案与 `aria-label`）、`ViewerLodOptions`（概览/标签/栅格阈值）、`ViewerRenderHooks`（`drawSeat` / `drawSelection` 自定义绘制钩子，触发时自动跳过 `rowRaster`）、`ViewerCameraOptions`（缩放范围与 `wheel`/`trackpadPinch`/`pan` 开关）、`ViewerGestureOptions`（`mouseTapSlop`/`touchTapSlop`），并新增 `onBeforePick`、`onDoubleClick`、`onContextMenu` 与 `getCustomLayer()`。新增浏览器 E2E `tests/viewer-customize-e2e.mjs` 并接入 `npm run test:viewer-e2e`。
- **图层缓存与栅格化细节优化**：`layer.ts` 补齐 `b.holes` 引用变更时的缓存失效判断，并预构 `paletteMap` 传入 `row-raster.ts` 避免每个分块重复建 `Map`；`row-raster.ts` 用单次循环替代 `Math.min/max(...xs)` 临时数组展开。
- **修复 Overview 缩略图遗漏自定义对象**：`overview.ts` 将 `b.kind === "stage"` 改为 `isObjectLikeKind(b.kind)`，确保 `"object"` 与 `x-*` 自定义实体（含孔洞 `evenodd`）在缩放至概览模式时正常渲染；`tests/viewer-e2e.mjs` 扩充 `x-ring` 概览模式像素断言与 200 席混合状态洪峰合批（单帧 1 draw）断言。
- **二维查看器浏览器端 E2E 测试**：新增 `tests/viewer-e2e.mjs`（`npm run test:viewer-e2e`），在 Chrome WebGL 下实测带孔多边形 `.cut()` 像素与拾取穿透、`onHover` / `onHoverEntity` 节流去重与拖动忽略，以及视口外 `patchSeatStates` 零额外重绘。
- **二维查看器悬停事件**：`viewer.ts` 新增 `onHover(fn)` 与 `onHoverEntity(fn)`，基于 `requestAnimationFrame` 合批节流、去重派发；忽略触摸与按键拖动；在 `pointerleave`、`switchFloor` 与 `destroy()` 时自动清理。
- **二维查看器渲染与选座优化**：`viewer.ts` 在 `applyDirtyPlaces` 中新增视口外状态补丁裁剪（不可见分块的状态变更仅更新 `visualRevision` / 概览变更队列，跳过整帧重绘）并短路十六进制正则检测；`patchSeatOverlays` 增加字段级等值判断避免无效覆盖层重绘；`focusEntity` 补齐 `bottomInset` 适配移动端底部抽屉选座；`syncFloorShapes` 与 `resize` 同步清理 `visibleCache`。
- **补全 `VenueError` 覆盖**：将 `venue-model`（`document.ts`、`spatial.ts`）、`venue-renderer`（`project.ts`、`viewer.ts`、`objects.ts`）与 `@itagan/venue-three`（`index.ts`、`handles.ts`）中剩余的裸 `RangeError` 全部替换为带稳定 `code` 的 `VenueError`（`INVALID_DOCUMENT`、`INVALID_ARGUMENT`、`CONFLICT`、`UNKNOWN_ENTITY`、`UNKNOWN_FLOOR`）。
- **孔洞感知碰撞与视线检测**：`solid.ts` 的 `contains`、`intersects`、`overlaps`、`separation` 支持 `holes`（含多边形/圆形完全位于孔洞内、跨孔洞边界及内壁净距）；`assembly.ts` 与 `space.ts`（`checkSightlines`）同步透传并变换 `holes`。扩充 `tests/polygon-holes.mjs`。
- **可插拔求解后端**：`./seating` 新增 `createSolverRegistry`（支持按 `priority` 与 `supports(input)` 选择自定义后端，默认回退 `solveAllocation`，并对所有返回结果强制执行 `validatePreview`）；`solveWithDiagnostics` 新增可选 `solver` 参数。新增单元测试 `tests/solver-backends.mjs`。
- **带孔多边形 `holes`**：`VenueEntity` 新增可选 `holes?: Position3[][]`（需配合 `outline` 使用）。覆盖模型校验（`validateVenueDocument`）、几何命中（`insidePolygon` / `polygonHolePoints`）、会话位姿变换与轮廓校验（`session.ts`）、Pixi 二维渲染（`.cut()`）、Overview 渲染（`evenodd`）、拾取穿透以及 Three.js 挤出建模（`Shape.holes`），新增单元测试 `tests/polygon-holes.mjs`。
- **统一错误模型**：`seating`、`rules`、`runs`、`assembly`、`drawing`、`checkpoints`、`session`、`scene` 中的 `RangeError` 全部改为带稳定 `code` 的 `VenueError`（仍继承 `RangeError`，`instanceof RangeError` 保持兼容）。`./space` 与 Worker 内部保持原状以维持入口独立。
- **文档事实门禁**：新增 `tests/docs-facts.mjs`，校验文档版本号与 `exports` 入口，并接入 `test:unit`。
- **源码级包边界门禁**：新增 `tests/package-boundaries.mjs`，按分层白名单检查 `@ep/*` 依赖、跨包相对路径、`pixi.js` / `three` / UI 框架泄漏、`package.json` 声明一致性与循环依赖，接入 `test:unit`。
- **自定义实体类型 `x-*`**：`VenueEntity.kind` 新增命名空间类型 `x-<name>`（`EntityKind` / `CustomEntityKind`、`isCustomEntityKind`、`isObjectLikeKind`）。自定义 kind 必须带 `extension` 与宽深，渲染、拾取、编辑与 `"object"` 一致，宿主不必再借用 `"stage"`。非 `x-` 的未知 kind 仍被拒绝。
- **Worker 池化**：`createWorkerSolver(factory, { poolSize })` 复用成功完成的 Worker（默认 0，行为不变）；超时、取消、异常的 Worker 一律终止不入池；返回值新增 `dispose()`。
- **稀疏候选**：`AllocationRequest.candidateBlocks` 以 `personIds × seatIds × cost` 声明候选，`expandCandidates()` 展开，总量上限 `MAX_EXPANDED_CANDIDATES`（500 万）。远程与 Worker 传输保持稀疏形式。
- **体积与性能预算**：新增 `tests/budgets.mjs` 与 `reviews/budgets.json`（入口 gzip 体积 +10%，性能按 CPU 校准比值 3 倍），接入 `npm test`。
- 修正 `architecture.md`、`troubleshooting.md` 等页面对版本和 `src/space.ts` 的过期描述。

## [0.9.0-local.0] — 进行中（分支 `feat/sdk-spatial-decouple`）

- 升级 `packages/venue-engine/package.json` 与 `packages/venue-three/package.json` 至 `0.9.0-local.0`。
- **I1 空间策略与能力解耦**：在 `./space` 与 `SpatialPolicy` 中新增 `protected`、`stackable`、`pickable` 及 `isProtected`、`canStackOn`、`isPickable` 辅助函数；移除 `session.ts`、`handles.ts`、`chunks.ts` 对 `kind` 的硬编码限制。
- **I2 破坏性重构（英文枚举与去默认业务名）**：将 `layout`（`"linear" | "arc" | "fan" | "ellipse"`）、`tableShape`（`"circle" | "rect"`）、`StadiumOptions.shape`（`"circle" | "ellipse" | "racetrack"`）及渲染器 `objectType`（`"platform" | "zone" | "panel"`）全部英文化；移除底层 SDK 硬编码中文默认业务名；`session.ts` 自定义对象校验仅按 `extension` + `outline` 能力判断。
- **I3 视线遮挡检查**：在 `./space`（并由 `./scene` 重导出）新增 2D/2.5D `checkSightlines(volumes, sightlines)`（支持多边形/圆柱体、高程区间与 `blocksSight`），附单元测试 `tests/sightlines.mjs`。
- **I4 轻量排座封装包**：新增 `packages/venue-seating`（`@itagan/venue-seating`），提供 `createRowBlock`、`createRoundTable`、`createRectTable`、`createStandingZone`、`createStage` 预设工厂（名称由宿主显式传入）并重导出排座求解与检索 API，不依赖 Pixi/Three。
- **P1 空间几何下沉与体素桥接**：`separation` 下沉至 `solid.ts`，`./space` 与 `./scene` 新增 `checkClearance`、`toSpatialVolumes`、`checkEntitySightlines`；`objects.ts` 接入 `kind === "object"` 与 `pickable: false`；`@itagan/venue-seating` 新增米制 `VenueEntity` 预设构造器。
- **P2 通用文档模型演进**：`VenueDocument` 支持 `schemaVersion: 1 | 2`、`layers`、`underlays`、`VenueEntity.layerId` 与 `migrateVenueDocument`；`render.ts` 支持 `kind === "object"` 绘制；`project.ts` 尊重图层显隐与 `zIndex`；`viewer.ts` 新增 `isSelectableArea` 解耦硬编码 `standing`。
- **P3 结构化错误码**：新增 `VenueError extends RangeError` 与 `isVenueError(err, code?)`，覆盖核心校验、会话锁定、修订不匹配与资源释放异常。
- **P4 多场景最小集成示例**：新增仅消费公开 ESM 入口的 `examples/performance-ticketing/`（演出选座购票）与 `examples/exhibition-booths/`（非座位展位图）并接入单元测试。
- 系统梳理 0.2 至 0.8 七轮迭代的正式 VitePress 开发文档（见 `docs/`）。

## [0.8.0-local.0] — 第七轮迭代（[`reviews/sdk-0.8.md`](reviews/sdk-0.8.md)）

- 新增纹理预算告警与上下文丢失/恢复回调：`textureWarningBytes`、`onTexturePressure`、`onContextLost`、`onContextRestored`、`textureBudget()` 分项估算。
- 优化总览回切（投影坐标复用、受限离屏背景画布、紧凑模式详情预绘边距 192 → 96 px、详情期间总览合并上限 2,048）。
- 10 万席模拟移动 60 分钟连续压力测试（215,680 帧），P95 18.4 ms，纹理估算峰值 22.25 MiB。
- 碰撞索引新增 `roomMargin`（`center`/`northwest-floor`）、`seatRadius`/`seatClearance`、`continuous: true` 扫掠检测。
- 新增 `openSceneCheckpoints()`（IndexedDB 单事务双修订乐观锁）。
- 新增 `adjacentRun(ids)`、多人连座窗口下界匹配（`runs.ts`）、`diagnoseAllocation`、`solveWithDiagnostics`。
- `createTransformHandles` 支持固定枢轴与批量共轴旋转；新增 `reviewSceneCommand`。

## [0.7.0-local.0] — 第六轮迭代（[`reviews/sdk-0.7.md`](reviews/sdk-0.7.md)）

- 紧凑模式总览纹理长边上限降至 1280 px（理论占用 9 → 6.25 MiB）；新增 `trimCaches()`、`textureBudget()`。
- 紧凑模式纯排座增加 4 px 脏区筛选网格与按脏块读回上传，10 万席首屏由 ~670 ms 降至 ~114–116 ms。
- 碰撞索引支持多选、旋转桌面子件、等直径圆桌、`obstacle`/`corridor` 与 `avoid()` 有限方格避让。
- 新增 `serializeScene` / `restoreScene`；新增互斥双座整数拍卖算法（`pair-matching.ts`）。
- `createTransformHandles` 支持 `entities`/`seats`/`parts` 多目标编辑。

## [0.6.0-local.0] — 第五轮迭代（[`reviews/sdk-0.6.md`](reviews/sdk-0.6.md)）

- 新增 `renderProfile: "auto" | "quality" | "compact"` 与曲排/旋转看台行栅格缓存。
- 新增组合森林 `VenueGroup` 与 `createAssemblyIndex`（网格吸附、边缘/中心对齐、凹多边形碰撞、`rejectCollisions`）。
- 求解器增加二人块下界剪枝。
- `@itagan/venue-three` 新增 `createTransformHandles`。

## [0.5.0-local.0] — 第四轮迭代（[`reviews/sdk-0.5.md`](reviews/sdk-0.5.md)）

- 总览新增 WebGL 2 `texSubImage2D` 128×128 分片上传（像素上传减少 99.3%–99.5%）；新增直排行栅格缓存（`row-raster.ts`）。
- 5 万 / 10 万席桌面直排持续平移与批量改色 P95 低于 20 ms（17.6–18.8 ms）。
- `SceneCommand` 支持 `objects`（`add`/`replace`/`remove`）与结构历史。
- 排座规则新增 `adjacent` / `nonadjacent`（显式 `neighbors`）与并查集分治。
- `createThreeEditor.beginDrag(ray, "component")` 支持单席与带稳定 `id` 桌面子件局部编辑。

## [0.4.0-local.0] — 第三轮迭代（[`reviews/sdk-0.4.md`](reviews/sdk-0.4.md)）

- 总览选中态独立图层绘制；同帧合并按矩形裁剪。
- `/scene` 新增多边形绘制扩展工具（`ObjectTool`，上限 512 顶点）。
- 排座新增桌组配额 `limits`；提供本机参考服务 `examples/solver/server.mjs` 与 `createRemoteSolver`。
- `@itagan/venue-three` 新增 `createThreeEditor`、异形拉伸与可选遮挡过滤 `occlusion`。

## [0.3.0-local.0] — 第二轮迭代（[`reviews/sdk-0.3.md`](reviews/sdk-0.3.md)）

- `/scene` 新增 `createSceneSession`、`createVisualFeed`。
- `/viewer` 引入可见分块绘制、标签/样式扩展与 `onPaint`。
- `/core` `Plan` 历史改为完整栈顶 + 前后缀差量（80 步与约 32 MiB UTF-16 预算）。
- `/seating` 新增 `priority`、`together`/`apart`、`createWorkerSolver`、`solveWorkerJob`。
- `@itagan/venue-three` 支持默认座椅/圆桌、外部实例化资产与屏幕标签投影。

## [0.2.0-local.0] — 第一轮迭代（[`reviews/sdk-next.md`](reviews/sdk-next.md)）

- 修复旋转站区重叠检测；统一 `parseVenueDocument` 错误结构；修正 `color`/`alpha` 覆盖与空间查询裁剪。
- 新增 `@itagan/venue-engine/scene`、`@itagan/venue-engine/seating`、`@itagan/venue-three`。
- 受控编辑器在仅修改选择/锁定时跳过几何重投影。

## [0.1.0-alpha.0 ~ 0.1.0-alpha.2]

- 拆出独立 `@itagan/venue-engine` 仓库，建立 VitePress 文档站与 Playground。
- 新增 `./core` 纯入口、小地图投影、`diffSeatStates` 与 `viewer.moveCenter`。
