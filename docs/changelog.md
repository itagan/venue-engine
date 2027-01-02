# CHANGELOG 版本变更记录

所有历史迭代详情与原始性能采样 JSON 均保留在仓库 `reviews/` 目录中。完整的逐项变更见仓库根目录 `CHANGELOG.md`。

## [0.51.0]

三个包同步升级。保留 14 个公开入口与零通配导出、现有体积与性能预算。合法场馆图无需转换。

- Plan 增加可选 `Block.locked`、lock 命令、`isLocked` / `isBlockLocked` / `selectAll`，保护混选、关联填充、拆合排、扇区手柄、事务与历史；修复已偏移锁定关联排块导致无关编辑误报 `ENTITY_LOCKED`（BUG-006）。
- `ViewerTheme.seat.selection` 新增 `"outline"`（默认）/ `"fill"` / `"inset"` 同尺寸选中态与旋转圆角对勾，且保留原生 `rowRaster` 快路径；仅传 `drawSelection` 钩子时亦保留快路径（BUG-005）。
- 短 ASCII 字母/数字/连字符座号（最多 12 字符，如 `2-2`、`A1`、`B5`）复用清晰 `BitmapText` 图集，中文与长文本保留回退路径（BUG-002）。
- `@itagan/venue-three` 挂载实例新增 `labels(limit?, kind?)` 与 `switchFloor(floorId?)`，懒加载首层同步过滤标记与文字（REQ-037 / REQ-021）。
- 新增受控 `op: "block"` 与扩展 `op: "rows"` 命令、深冻结 `getBlock()`、`VenueEditor.pickTarget()`；只读文档入参统一放宽至 `VenueDocumentView`；`boundaryStyle` 支持独立 `strokeColor` / `strokeAlpha`；`fitFanArc` 明确只读基准并在非法座距时保留草稿原值。
- 解耦 Viewer 专用的 `overview-patch.ts` 并加入依赖边界检查；稀疏自定义 `seatIds` 改为直接遍历自有键（含非枚举键，异常原型回退全量扫描），10 万席自定义 ID 校验与移动耗时显著下降（REQ-036）。

## [0.50.0]

三个包同步升级。保留 14 个公开入口与零通配导出、现有体积与性能预算。合法场馆图无需转换。

- `@itagan/venue-three` 新增按楼层渲染 `doc.features` 闭合多边形与矩形参考区（支持 `fillAlpha: 0`、透明填充、虚线、描边色/宽、`showLabel` 屏幕投影，不拦截拾取并在 `dispose()` 时释放全部几何与材质）。
- `@itagan/venue-seating` 改为 Vite 单文件 ESM 打包（gzip `20,438 → 11,573 B`，声明文件不变）。`/geometry`、`/layout`、`/interaction` 全面消除 `export *` 通配导出。
- 活跃事务（`beginTransaction`）期间调用 `editor.add()` 或 `editor.switchArea()` 抛出 `CONFLICT`，避免绕过事务回滚。
- 宽扇区（`cols > 150`）在 `fitFanArc` / `reshapeFan` 调角拟合时不再截断到 150 列，保留过道、禁用槽与稳定 `seatId`。
- 深化只读 `view`、受控命令/事务、组件锁/分组锁、`projectFloorOverview`、配置选项及生命周期回归测试。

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

- 补齐公开返回类型、几何同步与无效引用过滤，优化批量状态写入。RC.2 已删除 8 个旧导出，优化单席同步并明确全量写入失败时的恢复条件。
- 增加局部座距、分帧预算与行纹理回退诊断。参见[接入与回退](./guide/migration)。
- 升级时请将已使用的 SDK 包统一到同一版本。

## [0.40.0]

- 修复旧图区块 ID 变化后的座位缓存和实体扩展更新失败后的回滚。补充增量投影、保存回执和视觉状态恢复检查。
- 缩放与相机动画保留已显示座号，停稳后优先恢复中心分块。新增可选渲染诊断。
- 旧入口兼容一版。参见[迁移与回退](./guide/migration)。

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

直排支持版本化重建，增量投影校验修订与隐藏槽位。新增批量编辑命令和实例档位，收紧 Worker 回包校验。详见[迁移指南](./guide/migration)。

## [0.28.0]

- **排号条邻区避让感知**：`projectViewerRowRail` 新增跨区块同行间隙计算，在 `ProjectedRowRailItem` 输出 `clearLeftPx`、`clearRightPx` 与 `recommendedSide`，方便宿主在多分区紧邻时自动选择无遮挡一侧放置排号。
- **标签优先级折叠**：`ProjectLabelsOptions` 新增 `priorityOrder?: ("seat" | "feature" | "entity")[]`，配合 `avoidOverlap: true` 按类别优先级保留关键舞台/分区标签。
- **底图比例尺校准原语**：`@itagan/venue-engine/geometry` 新增 `calibrateUnderlayScale`，根据参考两点与真实米制长度纯数学计算 `metersPerUnit`、米制宽高及角度。

## [0.27.0]

- **低倍率全景最小命中热区**：`ViewerOptions` 新增 `minHitRadiusPx`（推荐移动端传 `10`–`14`），在全景低倍率缩放时按 `minHitRadiusPx / scale` 动态扩大世界坐标拾取容差，提升手机端全景直点选座命中率。
- **宿主自绘外框适屏与事件守卫**：`FitOptions` 新增 `bounds?: ViewerBounds`，`viewer.fit(fitOptions?: FitOptions | Event)` 与 `mountObjectEditor.fit(fitOptions?: FitOptions | Event)` 均支持传入宿主外框边界并自动忽略 DOM `Event` 入参。
- **对象编辑器空闲 `Escape` 清空选区**：`ObjectEditorOptions` 新增 `clearSelectionOnEscape?: boolean`，在非拖拽/绘制/微调态按下 `Esc` 时可自动触发 `select([])`。
- **编辑器撤销选区说明**：`createEditor` 的 `undo` / `redo` 在同楼层会保留当前工具（如 `"seat"`）与有效选区，不再强制退回 `"select"` 模式。

## [0.26.0]

- **多渲染后端与自动降级**：新增 `ViewerRenderAdapter`、`resolveBackendChain`、`renderBackend`（默认 `"auto"` 按 `webgl → canvas` 自动回退，支持 `["webgpu", "webgl", "canvas"]`）、`onRenderBackendChange` 与 `viewer.getRenderBackend()`。
- **跨后端 `SeatOverlay.icon` 与纹理缓存**：`SeatOverlay` 新增 `icon`（`url` / `size` / `shape` / `offset`）与 `OverlayIconCache`，兼容 WebGL / WebGPU / Canvas 2D 渲染演员头像或联名角标。
- **运行时相机控制与视口溢出度量**：新增 `viewer.setCameraOptions` / `getCameraOptions`（含总控 `zoom` 与移动端 `touchPinch` 拦截）及 `viewer.getViewportMetrics({ padding, bottomInset })`（输出 `overflowsX / overflowsY / overflows`）。
- **影院级交互与投影原语**：`fit`、`focusSeat`、`focusSeats`、`focusBounds`、`focusEntity` 统一支持 `durationMs`、`easing`、`onComplete`、`onCancel`；新增 `viewer.projectRowRail()`（输出 `screenX` / `screenY` / `minScreenX` / `maxScreenX` / `height` / `seatCount` / `entityIds` / `worldCenter`）。
- **DX 与编辑器打磨**：`createSceneSync` / `createSeatOverlaySync` 同步从 `./scene` 导出以支持 H5 懒加载分包；`toSpatialVolumes` / `checkClearance` 补充实体中文名称兜底（`aLabel` / `bLabel`）；2D 站立区支持选中高亮；编辑器 `undo` / `redo` 同楼层保留有效选区。

## [0.24.0]

- **契约冻结与门禁**：新增 `tests/api-surface.mjs` 与 `reviews/public-api-surface.json`，锁定 14 个公开入口导出清单。
- **DX 与 2D/3D 对齐**：落地 `createSeatStateSync`、`createSceneSync`、`mount.focusBounds` / `computeBoundsFocus`。
- **架构与文档**：完成 `venue-core`、`venue-interaction`、`venue-renderer`、`venue-three` 大模块拆分，补齐 SemVer 兼容矩阵与 `0.21–0.24` 迁移排障指南。

## [0.23.0-alpha.0]

- **性能**：`venue-three` 复用 `tmpColor`、单次 Map 查找、脏 mesh 批末更新 `instanceColor.needsUpdate`；清理渲染与编辑热路径 `JSON.stringify` 键及多边形比较。
- **验证**：新增 Worker 取消风暴压测与 3 楼层 6,000 席 `lazyFloors` 跨楼层延迟补丁测试。
- **文档**：对齐 `mount.overlayGroup` 与 Worker `cancelPending` 指南。

## [0.22.0-alpha.0]

- **开箱即用与通用原语下沉**：`./geometry` 新增对齐磁吸 `createAlignmentIndex` / `snapBoxTranslation` / `snapPointToGuides`；`./space` 新增批量净距 `evaluateBoxClearances`；`./viewer` 新增 2D 缓动 `easeOutCubic` / `interpolateCamera2D` 并在 `./viewer`、`./objects` 补导出 `createEntityRegistry`（`mountObjectEditor` 支持直传 `entityRegistry`）；`@itagan/venue-three` 新增 `stepCameraTween3D` 与一站式 `mountThreeVenue`；`@itagan/venue-seating` 新增通用诊断原语 `IssueCode` / `createDiagnosticIssue` / `countSeatBlocks` / `adjustGroupCount` / `findGroupAvoidanceConflicts`。
- **发版脚本修复**：`scripts/publish.mjs` 增加发包后 `npm view` 退避重试，消除 npm 最终一致性延迟导致的 CI 误报红叉。
- **文档与参考同步**：新增 `quick-integration.md` 10 分钟接入配方，同步 14 个入口（307 个运行时导出项）与体积/性能预算基线。

## [0.20.0-alpha.2]

- **P1 — `compact` 概览纹理面积上限平滑**：新增并导出 `computeOverviewSize`，在 `compact` 模式（`maxSide >= 768`）下施加 `maxSide² × 0.55` 像素面积上限，避免近方形场馆概览显存陡增。
- **P1 — `diffVenueDocuments` 楼层差异报告**：`VenueDocumentDiff` 新增 `floors`（`added` / `removed` / `updated` / `retained`），根入口 `.` 与 `./scene` 导出 `FloorChangeField` / `FloorDiffEntry`。
- **P2 — 本地联调与多包升级文档**：新增 `scripts/local-aliases.mjs`，补充 `getting-started.md` 与 `migration.md` 多包升级说明。

## [0.20.0-alpha.1]

- **P0 — `seatMove` 取消回滚修复**：`createInteraction` 的 `cancel()` 在事务取消后同步恢复原块引用的 `overrides` 与位姿，消除取消后既有引用残留。
- **P1 — 默认块名本地化与文档补齐**：`createEditor` / `VenueEditor` 新增 `defaultBlockNames?: Partial<Record<Kind, string>>`，并在 `migration.md` 补齐 `0.19 → 0.20` 块名中性化说明。
- **P1 — `diffVenueDocuments` 冲突策略增强**：`DiffVenueOptions` 新增 `conflictKinds`、`ignoreMoved` 与 `minEntityCapacity`（支持 `Map` / `Record`）。
- **P2 — 工具分组筛选与 JSDoc 清理**：`ResolveToolDescriptorsOptions` 新增 `groups?: readonly ToolGroup[]`，更新 `TOOL_DESCRIPTORS` 过期注释。

## [0.20.0-alpha.0]

- **T1 — 包边界物理收口与历史 API 清理（破坏性变更）**：将排座求解器物理迁入 `@itagan/venue-seating` 并移除 `@itagan/venue-engine/seating`；`VenueError` 改为 `extends Error` 且默认文案中性化并在根入口导出；移除 `compareSeats`（改用 `diffVenueDocuments`）与旧 `tools` / `names`（改用 `TOOL_DESCRIPTORS` / `resolveToolDescriptors`）。
- **T2 — 通用规模档位与声明式实体注册表**：`./profiles` 将 `preset`（`"performance" | "meeting"`）替换为 `profile`（`ScaleProfile = "auto" | "compact" | "balanced" | "high-density"`）并支持 `defineSceneProfile` / `listSceneProfiles`；新增 `createEntityRegistry` 声明式 2D 实体绘制与 `defaultPickable` 注册表；`VenueEditor` 新增 `tools`、`toolDescriptors`、`entityRegistry` 与 `camera`/`lod`/`gesture`/`layers` 透传；`@itagan/venue-three` 新增 `entityGeometry` / `entityMaterial` 钩子。
- **T3 — 编辑器模块瘦身与热路径零序列化**：拆分 `editor.ts`（988 → 688 行）为 `editor-mutations.ts` / `editor-history.ts`；`InteractionHost` 收敛至 `beginTransaction` 事务回滚；消除 `./profiles` 帧对比与 `@itagan/venue-three` 批处理键的 `JSON.stringify`；`@itagan/venue-three` 新增 `lazyFloors` / `initialFloor` 按需楼层构建（支持未构建楼层颜色与位姿同步）；新增 `syncVenueDocumentFromPlan` 增量文档同步。
- **T4 — 三包版本对齐与预算基线**：`@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 统一升至 `0.20.0-alpha.0`，同步 14 个入口 API 参考与体积/性能预算基线。

## [0.19.0-alpha.0]

- **T1 — 结构化变更集与编辑事务**：新增 `EditorChangeSet`、`EditorTransaction`、`diffPlanChanges`、`reconcilePlanBlocks` 与 `beginTransaction(label?)` / `lastChange`（`./core` & `./editor`）；`on("change", fn)` 向后兼容地透传变更分类与影响范围。
- **T2 — O(1) 几何缓存与历史引用对账**：`createGeometryCache` 消除每帧 `JSON.stringify`；`undo` / `redo` / `cancel` 通过 `reconcilePlanBlocks` 复用未变更分块引用；5k/10k 真实场馆帧读取耗时降低 **98%–99.7%**，微调提交与撤销重建耗时降低 **39%–48%**，事务 `preview` 仅 `0.02–0.03 ms/帧`。
- **T3 — 2D 编辑器场景延迟概览失效与透传**：`createScene` 引入 `overviewDirty` 延迟概览纹理失效并在 `"preview"` 期间保留测量/悬停态；`VenueEditor` 完整透传事务与变更集 API。
- **T4 — 三包版本对齐与门禁**：`@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 统一升至 `0.19.0-alpha.0`，补充事务与缓存 Vitest 单测并同步 API 文档与体积预算。

## [0.18.0-alpha.0]

- **I1 — 参数化重建两阶段身份匹配与退休 ID 防护**：`rebuildEntityFromParametric` 先全局精确匹配 `anchorId`，再对无 `anchorId` 存量旧座按网格回退；新增 `retiredIdPolicy?: "throw" | "reassign"`，杜绝退休座位 ID 被静默复用或从 `removed` 漏报。
- **I2 — `SceneSession` 目标锁定图层检查与参数化上限/语义对齐**：拦截向锁定图层 `add` 或 `replace` 移入实体；导出 `MAX_PARAMETRIC_SEATS = 15_000` 并在分配前校验参数与上限；`buildRows` 对齐 `extra` 语义（与 `Plan` 绘图单位保持米制边界独立）。
- **I3 — 无头几何变更影响报告（`diffVenueDocuments`）**：新增纯函数 `diffVenueDocuments` 分类输出座位/实体变更与受保护对象冲突，与 `compareSeats` 互补并保持 100% 兼容。
- **E1 — 稳定座位查询与框架无关工具元数据**：新增 `querySeats` / `querySeatIds`（支持 `visibleOnly` 与组合筛选）及 `TOOL_DESCRIPTORS` / `resolveToolDescriptors`（覆盖全部 11 个内置工具，保留 `tools` 与 `names` 兼容）。
- **E2 — 结构化错误 `context` 补齐**：补全 `parametric` / `session` / `viewer` 关键 `VenueError` 的对象 ID、图层 ID、修订与限额上下文。
- **R1 — 三包版本对齐**：`@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three` 统一升至 `0.18.0-alpha.0` 并同步 API 文档与体积预算基线。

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

- 新增 2D 标签避让、缩放分级、类别筛选和覆盖层文本模式。

## [0.15.0-alpha.0]

- **R1 — 三包版本与发布对齐**：三包统一升至 `0.15.0-alpha.0` 并对齐 `peerDependencies`，解除 `@itagan/venue-seating` / `@itagan/venue-three` 私有标记并补齐发布元数据；CI 发布工作流按 `@itagan/venue-engine` → `@itagan/venue-seating` → `@itagan/venue-three` 顺序共享 `$DIST_TAG` 发布。
- **C1 — `mountObjectEditor` 细粒度视口控制原语**：新增 `focusBounds` / `focusEntity` / `scale` / `getViewport` / `setViewport` 与 `ObjectEditorViewportState`；优化 `ResizeObserver` 仅在适屏态自动 `fit()`。
- **C2 — `VenueEntity.parametric` 扩展命名空间与 Phase B 重算契约**：支持 `x-*` 自定义生成器、`VenueSeat.anchorId`，以及纯函数 `rebuildEntityFromParametric`（内置 5 种生成器 + 宿主注入 `x-*` 生成器，按锚点保留稳定 ID 与单座覆盖）。
- **C3 — `createPixiViewer` / `createSceneViewer` 可选 `features` 只读点选**：新增默认关闭的 `pickableFeatures?: boolean`、`onPickFeature(fn)` 与 `hitTest` 的 `featureId` / `featureRole`。

## [0.14.0-alpha.0]

- **版本对齐与打包治理**：三包统一升至 `0.14.0-alpha.0`，`scripts/pack-all.mjs` 新增三包版本与内部依赖一致性校验。
- **统一参数化文档 Phase A**：`VenueEntity` 新增可选 `parametric?: ParametricSpec`（`ParametricGenerator` / `ParametricSpec` 从根入口与 `./scene` 导出），复用 `isValidExtensionFields` 校验；`toVenueDocument(plan)` 按米制无损写入。
- **`mountObjectEditor` 只读预览层与标记投影**：新增 `object-preview.ts`，`./objects` 补齐 `setPreviewShapes`、`setMarkers`、`patchMarkers`、`projectMarkers` 与完整 `destroy()` 清理；随后补齐 `onViewChange` 相机变化回调、`MarkerOptions.font` 测量字体配置，并在 JSDoc 中明确 `ProjectedMarker` 中心点语义与 `floorId` 校验差异。
- **寻路去重与缓存**：`findRoute` 内部复用 `extractRoutingLayout`，`RouteOptions` 支持可选 `layouts` 缓存（自动排除起终点所在实体）。
- **`viewer.ts` 拆解与选区聚焦**：拆分 `viewer-types.ts`、`viewer-marquee.ts`、`viewer-focus.ts`、`viewer-draw.ts`（`viewer.ts` 从 1,038 行降至 730 行），新增 `focusSeats` / `focusSelection`（`createSceneViewer` 自动继承）。
- **文档与预算**：补充 `checkClearance` JSDoc（语义不变），更新 `reviews/budgets.json` 并同步参考文档。

## [0.12.0-alpha.0]

- **破坏性 / 行为变更**：`polygonDraft().finish()` 未指定 `tool.kind` 时默认 `kind` 由 `"stage"` 调整为 `"object"`（支持显式传入 `x-*` 自定义类型并校验）。
- **独立寻路子入口 `./routing`**：拆分无渲染依赖的多楼层 A* + 走廊加权 + 懒计算 Dijkstra 寻路入口（`dist/routing.js` `3.39 kB` gzip），修复启发式可采纳性与单侧斜穿拐角问题，支持圆形障碍物。
- **清晰度与自定义渲染**：`viewer` / `profiles` / `objects` / `editor` 支持可配置 `maxResolution`（1–4x DPR 上限）；`ViewerRenderHooks` 新增 `drawEntity`（`EntityRenderContext`）。
- **空间索引与净距修复**：`spatial-index.ts` 改为无碰撞二维格坐标偏移打包；`checkClearance` 在 `> 32` 体积时启用空间索引，并新增 `volumeBounds` 修复圆形 `Solid` 边界计算。
- **扩展字段与不可变保护**：`extension.fields` 支持递归受限 `ExtensionValue`（深度 ≤ 4、键/数组 ≤ 64、防原型污染）；`polygonDraft().finish()` 对嵌套 `fields` 执行 `structuredClone` + 递归 `deepFreeze`。
- **测试与体积基线**：扩充 Vitest 单测并锁定 18 条覆盖率阈值（总行覆盖 `27.38%` / 函数 `57.75%`）；纳入 `@itagan/venue-three` gzip 体积监控并补充 2D/3D 能力矩阵。

## [0.11.0-alpha.2]

- **错误模型收口与文案国际化**：`VenueError` / `VenueErrorCode` / `isVenueError` 下沉至 `@itagan/venue-geometry`，新增 `DEFAULT_VENUE_ERROR_MESSAGES`、`setVenueErrorMessages`、`formatVenueError`；全仓库清理全部裸 `Error` / `RangeError`；`createScene` 与 `VenueEditor` 新增可选 `onError`。
- **模块拆分与边界治理**：拆分 `venue-interaction`（`editor-hit.ts` / `editor-drag.ts`）、`venue-renderer`（`viewer-labels.ts` / `viewer-hover.ts` / `viewer-overlays.ts` / `object-overlay.ts`）、`venue-core`（`stands.ts`）、`venue-three`（`editor.ts`）。
- **渲染器定制与性能**：新增 `drawSeatCanvas` 快路径钩子、`ViewerTheme` / `ViewerLabels` / `ViewerLodOptions` / `ViewerCameraOptions` / `ViewerGestureOptions`、`onHover` / `onHoverEntity` / `onDoubleClick` / `onContextMenu` / `getCustomLayer()`；`EditorHandleTheme` 与 `DraftingTheme` 主题化。
- **工程化与测试**：引入 `CONTRIBUTING.md`、ESLint + Prettier、并行测试脚本 `scripts/run-tests.mjs`、Vitest 2 + `@vitest/coverage-v8` 与浏览器 E2E 测试。
- **包命名空间与枚举重构**：内部包统一为 `@itagan/venue-*`；核心/交互/排布层枚举英文化；`VenueEntity.kind` 支持 `x-*` 自定义类型及带孔多边形 `holes`；新增 `createSolverRegistry` 与 Worker 池化。

## [0.11.0-alpha.0] — 首个 npm 预发布

- 发布前审查：CI 与发布流程改用 `npm ci`（按锁文件可复现安装）并启用 npm 缓存；CI 对同一分支的重复触发自动取消旧任务；`reviews/budgets.json` 基线版本与 `package.json` 对齐。
- 仅 `@itagan/venue-engine` 发布到 npm；`@itagan/venue-three` 与 `@itagan/venue-seating` 仍为 `private`，随仓库源码使用。
- 后续重构计划见 [路线图](/guide/roadmap)。

## [0.9.0-local.0] — 已合入主线（分支 `feat/sdk-spatial-decouple`）

- `packages/venue-engine/package.json` 与 `packages/venue-three/package.json` 升至 `0.9.0-local.0`。
- **I1 空间策略与能力解耦**：在 `./space` 与 `SpatialPolicy` 新增 `protected`、`stackable`、`pickable` 与辅助函数 `isProtected`、`canStackOn`、`isPickable`；移除 `session.ts`、`handles.ts`、`chunks.ts` 对 `kind` 的硬编码限制。
- **I2 破坏性重构**：`layout`（`"linear" | "arc" | "fan" | "ellipse"`）、`tableShape`（`"circle" | "rect"`）、`StadiumOptions.shape`（`"circle" | "ellipse" | "racetrack"`）及渲染器 `objectType`（`"platform" | "zone" | "panel"`）全部英文化；移除底层 SDK 硬编码中文默认业务名；`session.ts` 自定义对象校验仅按 `extension` + `outline` 能力判断。
- **I3 视线遮挡检查**：在 `./space`（并由 `./scene` 重导出）新增 2D/2.5D `checkSightlines(volumes, sightlines)`（支持多边形/圆柱体、高程区间与 `blocksSight`），附单元测试 `tests/sightlines.mjs`。
- **I4 轻量排座封装包**：新增 `packages/venue-seating`（`@itagan/venue-seating`），提供由宿主命名的预设工厂并重导出排座求解与检索 API，不依赖 Pixi/Three。
- **P1 空间几何下沉与体素桥接**：`separation` 下沉至 `solid.ts`，`./space` 与 `./scene` 新增 `checkClearance`、`toSpatialVolumes`、`checkEntitySightlines`；`objects.ts` 接入 `kind === "object"` 与 `pickable: false`；`@itagan/venue-seating` 新增米制 `VenueEntity` 预设构造器。
- **P2 通用文档模型演进**：`VenueDocument` 支持 `schemaVersion: 1 | 2`、`layers`、`underlays`、`VenueEntity.layerId` 与 `migrateVenueDocument`；`render.ts` 支持 `kind === "object"` 绘制；`project.ts` 尊重图层显隐与 `zIndex`；`viewer.ts` 新增 `isSelectableArea` 解耦硬编码 `standing`。
- **P3 结构化错误码**：新增 `VenueError extends RangeError` 与 `isVenueError(err, code?)`，覆盖核心校验、会话锁定、修订不匹配与资源释放异常。
- **P4 多场景最小集成示例**：新增仅消费公开 ESM 入口的 `examples/performance-ticketing/`（演出选座购票）与 `examples/exhibition-booths/`（非座位展位图）并接入单元测试。
- 完成 0.2–0.8 七轮迭代的正式 VitePress 开发文档体系梳理。

## [0.8.0-local.0] — 第七轮迭代（`reviews/sdk-0.8.md`）

- **移动端与 GPU 恢复**：`textureBudget()` 增加绘制次数、丢失/恢复计数与分项字节估算；新增 `textureWarningBytes`、`onTexturePressure`、`onContextLost`、`onContextRestored`。
- **总览回切优化**：复用席位投影坐标与受限离屏背景画布；紧凑模式详情预绘边距由 192 缩至 96 px；详情期间最多合并 2,048 个总览变更。
- **长驻留压力测试**：模拟移动 10 万席连续运行 60 分钟（215,680 帧），P95 18.4 ms，纹理估算峰值 22.25 MiB。
- **碰撞与本地检查点**：支持 `roomMargin`（`center` / `northwest-floor`）、`seatRadius` + `seatClearance`、`continuous: true` 扫掠检测；新增 `openSceneCheckpoints()`（IndexedDB 单事务双修订乐观锁）。
- **排座与诊断**：新增 `adjacentRun(ids)`、多人连座窗口下界匹配（`runs.ts`）、`diagnoseAllocation`、`solveWithDiagnostics`。
- **3D 手柄与修订核对**：`createTransformHandles` 支持固定枢轴与批量共轴旋转；新增 `reviewSceneCommand`。

## [0.7.0-local.0] — 第六轮迭代（`reviews/sdk-0.7.md`）

- 紧凑模式总览纹理长边上限由 1536 降至 1280 px（理论占用 9 → 6.25 MiB）；新增 `trimCaches()` 与 `textureBudget()`；页面隐藏时暂停紧凑模式绘制并释放缓存。
- 紧凑模式纯排座引入 4 px 脏区筛选网格与按脏块读回上传，10 万席首屏由 ~670 ms 降至 ~114–116 ms，总览增量色阶差 ≤ 1。
- 碰撞索引支持实体/组合/多选、旋转桌面子件逐件检测、等直径圆桌精确检测、独立 `obstacle`/`corridor` 与 `avoid()` 有限方格避让。
- 新增 `serializeScene` / `restoreScene`；新增互斥双座整数拍卖算法（`pair-matching.ts`）。
- `createTransformHandles` 支持 `entities` / `seats` / `parts` 多目标与多选共同中心旋转。

## [0.6.0-local.0] — 第五轮迭代（`reviews/sdk-0.6.md`）

- 查看器新增 `renderProfile: "auto" | "quality" | "compact"`；支持曲排与旋转看台行栅格缓存，总览统一使用世界坐标方形标记消除裁剪色差。
- 新增组合森林 `VenueGroup` 与 `createAssemblyIndex`（网格吸附、边缘/中心对齐、凹多边形/旋转矩形碰撞、`rejectCollisions`）。
- 求解器增加二人块下界剪枝。
- `@itagan/venue-three` 新增 `createTransformHandles`（X/Y/Z 平移、水平旋转、步进吸附、取消与提交）。

## [0.5.0-local.0] — 第四轮迭代（`reviews/sdk-0.5.md`）

- 总览新增 WebGL 2 `texSubImage2D` 128×128 分片上传（像素上传减少 99.3%–99.5%）；新增直排行栅格缓存（`row-raster.ts`）。
- 5 万 / 10 万席桌面直排持续平移及批量改色 P95 均低于 20 ms（17.6–18.8 ms）。
- `SceneCommand` 支持 `objects`（`add`/`replace`/`remove`）与结构历史。
- 排座规则新增 `adjacent` / `nonadjacent`（需显式 `neighbors`）及并查集分治。
- `createThreeEditor.beginDrag(ray, "component")` 支持单席与带稳定 `id` 桌面子件局部编辑。

## [0.4.0-local.0] — 第三轮迭代（`reviews/sdk-0.4.md`）

- 总览选中席位改为独立图层绘制，不再重画整座看台矢量座位；新增同帧合并与按矩形裁剪。
- `/scene` 新增多边形绘制扩展工具（`ObjectTool`，上限 512 顶点，支持凹形，拒绝重复/退化/自交）。
- 排座规则新增桌组配额 `limits`；提供本机参考服务 `examples/solver/server.mjs` 与 `createRemoteSolver`。
- `@itagan/venue-three` 新增 `createThreeEditor`、异形轮廓拉伸与可选射线遮挡过滤 `occlusion`。

## [0.3.0-local.0] — 第二轮迭代（`reviews/sdk-0.3.md`）

- `/scene` 新增 `createSceneSession`、`createVisualFeed` 与扩展注册表强化。
- `/viewer` 引入可见分块绘制、标签/样式扩展与 `onPaint` 诊断。
- `/core` `Plan` 历史改为完整栈顶 + 前后缀差量（80 步与字符串预算上限）。
- `/seating` 新增 `priority` 优先名单、桌组 `together` / `apart` 约束、`createWorkerSolver`、`solveWorkerJob`。
- `@itagan/venue-three` 支持默认座椅/圆桌、外部实例化资产与屏幕可见标签投影。

## [0.2.0-local.0] — 第一轮迭代（`reviews/sdk-next.md`）

- 修复旋转站区重叠检测（按楼层网格初筛 + 世界轮廓/圆边距离复判），输出 `seatIds`。
- 统一 `parseVenueDocument` 错误结构、修正 `color`/`alpha` 覆盖与空间查询裁剪。
- 新增 `@itagan/venue-engine/scene`、`@itagan/venue-engine/seating`、`@itagan/venue-three` 三大模块。
- 受控编辑器在仅修改选择/锁定时跳过几何重投影。

## [0.1.0-alpha.0 ~ 0.1.0-alpha.2]

- 拆出独立 `@itagan/venue-engine` 仓库，建立 VitePress 文档站与 Playground。
- 新增 `./core` 纯入口、小地图投影辅助函数、`diffSeatStates` 与 `viewer.moveCenter`。
