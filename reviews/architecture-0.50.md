# 0.50 架构复核与分阶段验收

基线为远端 main 3a8b790，三包 0.49.0。EasyEvents 0609fbb，Smart Seating 83bebb6，后者包含现场未提交的 PC/H5 适配，仅作使用证据。阶段号描述依赖顺序，不预定发版号。

## A　所有权与契约（031、034、036）

- EasyEvents 的 apps/pc/src/editor.ts 用 plan.value 身份判断异步保存结果。保持 Vue ref 与 edit(fn) 的同步编辑能力。plan、area、selected、current、shapes 仍是活借用，禁止交给不受信任的扩展。读取独立草稿用 exportPlan。受控批量写优先 execute(commands, editBase)，数字修订无法替代跨 open 的令牌身份。服务端 CAS 归宿主。
- 实测 select 接收数组后保留别名，add 还会在避让时改入参并将其存为内部块。复制输入，隔离历史栈，保留取消手势时对编辑器内旧块的恢复。策略回调嵌套提交能令 preview 写入修订，改用每会话同步防重入，异常后释放。保留旧 snapshot/document 类型供旧消费者，新增 view 共享冻结快照。旧类型仍可写是迁移债务。
- 纯 querySeats 返回新数组，元素和 predicate 借用原席。createViewer.getSeat 已在构建时隔离并冻结。避免每次过滤十万席做深拷贝。渲染回调中的嵌套引用仍需按借用只读使用，Graphics 和宿主图层按各自生命周期可写。
- [逐入口名称](public-api-surface.json)、[声明摘要及跨入口等价性](api-contracts.json)、[带声明的索引](../docs/guide/api.md) 已存在。保留 geometry 的通配兼容，新增导出必须审阅两份差异。layout 直接以 placement 为入口，也要检查新增内部 helper。运行 tests/api-surface.mjs、tests/api-contracts.mjs 和 tests/docs-reference.mjs，确认后以 --write 同步。真实消费者负类型测试防止嵌套只读回退。另用 node tests/webpack-vue2.mjs 在构建后隔离安装主包、webpack 5、Vue 2.7，以 Chrome 运行响应式编辑和撤销，依赖 npm 缓存或网络。

## B　几何查询（032、030）

- EasyEvents apps/pc/src/scene.ts 对 shapes.list 再镜像有重复变换风险。placement/base.ts 已对座位 x 乘方向，geometry.polygonPoints 对归一化环也已镜像，world 只旋转平移。先 world 再乘 metersPerUnit，或直接消费 document 的世界米制 XZ。H5 map/pixi.ts 的影院优选规则和包络留在应用。Smart Seating apps/shared/meeting-geometry.ts 将 U 形桌拆为多个局部矩形，按组件投影，不能填满中央空隙。
- 优先复用 assembly 的 solids、space 的 footprint 与 contains，显式保留圆、孔洞、组件、隐藏层和空层语义。范围筛选为包围盒粗筛。展开文档可能缺弧排精确轮廓，不能把包围盒称为扇形。座位中心用 querySeats，屏幕坐标用当前相机，避免向纯入口泄漏渲染器。
- splitRows、joinWithAisle、numberingPreview、fillBoundary 已有 core 入口，rebuildEntityFromParametric 在根入口。结构编辑需核对 seatId、禁用槽与外部引用，预览不要提交。保留现有 pick、行轨和标签投影，暂不开放缓存或渲染索引。

## C　外观与编辑策略（033）

边界色、透明度零、描边与概览通过 Chrome 颜色断言。make 仅开放行列与宽高。额外复现 add 绕过快速编辑校验可插入重复 ID，现已在避让与事件前校验整图，成本随槽位数增加。保留主题既有 tableFill、tableStroke、standingLabelColor。交互中 3 是拼接触发位移，14 是屏幕吸附半径，另有 48 绘图单位上限，不宜改成统一拖拽开关。后续按输入设备复验 Alt、轴锁、缩放、快捷键和锁定。参数化 15000、文档槽位和 512 顶点为输入保护，历史 80 步与 16M UTF-16 单元为内存策略。业务只收紧阈值。

## D　扩展贯通（035、021、029）

| 能力 | Viewer | Plan Editor | Object Editor | Three |
| --- | --- | --- | --- | --- |
| 状态 | 读展开文档和视觉状态 | 编辑参数、撤销和投影 | 宿主快照、意图和预览 | 展开文档、会话和手柄 |
| 外观 | 主题、LOD、绘制钩子 | 主题、编辑手柄、独立概览 | 对象选区与预览 | 材质、几何及释放 |
| 刷新 | 相机和视觉增量 | change 与重绘 | update 与修订 | 场景更新与释放 |
| 限制 | 可见不等于可命中 | 无 Viewer 过渡恢复调度 | 保存和权限在宿主 | 尚缺 features 通路 |

Three 的实体 outline 不能替代 features。先独立实现按楼层显示的闭合参考区，验透明填充、线宽单位、虚线、showLabel 与销毁。开放线另建有判别字段的模型，先约定旧读者降级、无面积命中容差和端点事务，再贯通序列化和多端。registry 有订阅、异常回滚与防重入。viewer.ts 已订阅并验证、清缓存，objects.ts 已订阅并重新 update。Chrome 复现 sdk.ts 的 VenueEditor 只组合钩子，挂载后注册舞台未重绘。D 阶段补齐挂载成功后的订阅、外观失效与销毁注销。Plan 包装类仍接受未消费的 seatLabelPitch，保留旧类型并明确说明。x-* 可展示不代表 Plan 工具能创建和往返。避免给 Plan 暴露无效的 Viewer LOD 选项。

## E　性能与失败路径（036）

保留 edit(fn) 的序列化兜底。先分别测大 Plan 单块 execute、dirty 读取、手势取消和历史内存，再评估可逆 patch。session 索引和策略检查先以重入回归保护。后续按职责拆分 viewer 调度、objects 预览、Three 资源所有权，覆盖初始化失败、并行实例、注销和重复销毁。沿用 VenueError、SceneIssue、parseVenueDocument，逐步增加稳定路径与多问题编码，翻译留给 formatter。REQ-025、027 继续按真机数据观察，短测不能覆盖 GPU 或真实持久化。

## 2027-01-02 验收记录

代码提交依次为 c764014、d89fa46、b8ed32c、ae308f1。开发树保留三包 0.49.0 元数据，未发布。按 commit 区分基线和开发包。未修改预算或 CI 规则。

- npm run verify:release 通过，含 29 组脚本、73 个文件 531 个 Vitest 用例、覆盖率、三包离线联装与类型断言、真实浏览器、文档构建及示例、打包。另跑 node tests/webpack-vue2.mjs，webpack 5.110.3 与 Vue 2.7.16 通过。Geometry gzip 6,758 / 6,806 字节，Editor 62,441 / 62,615。最初复用限制常量时意外带入整块参数化实现，改为私有 rows 原语并经 model 向 core 复用，保留依赖约束。
- 使用 npm pack 产物，逐个替换临时副本内已安装的对应包，EasyEvents PC、H5、Smart Seating admin-web、h5-web 的 vue-tsc --noEmit 均通过。使用当前源码和本机依赖，含 Smart Seating 在改的复合桌适配。未联调真实业务、数据库、真机 WebView 和服务端并发，不代表 UI 验收通过。
- Chrome 159.0.8154.113，Apple M4 ANGLE Metal。比较 main 3a8b790 与 ae308f1，交替运行，每组五对，10 万数字排号追加十对。test:scenarios 使用 --baseline ../sdk-050-base，分别选择 --only mixed-landscape-10000 与 --full --only numeric-60000,numeric-100000。保留初测和复测，座距和排号数量一致。下表为毫秒中位数，按基线 → 开发版排列。

| 场景 | 创建至挂载 | 动画后停稳 | 帧间隔 P95 |
| --- | --- | --- | --- |
| 1 万旧图横屏混排 | 27 → 26.7 | 153 → 136 | 16.7 → 16.7 |
| 6 万数字 | 51 → 50.8 | 170.5 → 168.8 | 16.7 → 16.8 |
| 10 万数字初测 | 69.4 → 66.2 | 170.1 → 203.5，触发复测 | 16.8 → 16.8 |
| 10 万数字复测 | 67.95 → 67.8 | 172 → 168.85 | 16.8 → 16.75 |

复测未重现停稳差异，不能据此认定提速。联合工作空间原始记录在 .sdk-local/0.50-dev/ae308f1 下的 cmp10k、cmp100k、recheck100k 目录，版本数组先基线后开发版。

### 编辑成本与下一轮决策

构建后执行 node scripts/editor-cost.mjs。Node 22.22.1、plainState、每块 10×10，无覆盖项。预热两次，测十一轮，取中位数。历史为十三次提交后的字符串总 UTF-16 单元，不等于堆占用。

| 席位 / 块 | 单块位姿 execute | 读取 dirty | 开始并预览 | 取消 | 独立 identityError | 历史单元 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 万 / 100 | 1.773 ms | 0.051 ms | 0.321 ms | 0.203 ms | 1.338 ms | 44,123 |
| 10 万 / 1,000 | 23.463 ms | 0.559 ms | 2.952 ms | 1.842 ms | 17.092 ms | 439,818 |

独立身份扫描与命令成本量级相近，不能直接相减推算各阶段耗时。先给 execute 中的结构校验和身份扫描分别计时。仅在能够证明身份集合未变化且没有外部写入时评估按修订复用。旧响应式宿主仍可能直接改嵌套引用，不能按命令名称跳过校验。保留任意 edit、导入和结构调整的完整回归，再决定是否引入逆向 patch。

## F　同类问题复查与优化

从 337dcf9 逐项复查输入、借用、回调、异常退出和大图成本。后续改动对应 7ab7a04、b2ada76、0117f55、4f02595，消费端类型样例修订见 6e11db8。

- **读写边界**。选区数组、集合的普通写操作已受限，更新统一使用 select。patchSeats 独立调用走完整编辑事务，嵌入已有编辑或预览时保持原撤销粒度。每个席位各自复制嵌套覆盖值。参考区手柄、拖动起点、默认尺寸和工具描述不再共享外部可变对象。旧 Plan 活引用和插件 validate 的文档借用仍需宿主遵守约定，不能作为不可信脚本的隔离措施。
- **复用与扩展**。visibleEntities 保留输入的可写性约束，getSeatPitchStats 可读 view。投影、会话和扩展共用冻结逻辑。绘制与校验共用 describeObject，检查字段及外观，避免回调重入使顶点和包围盒不一致。工具注册表在构造时确定，绘制和订阅使用同一实例。手势异常会解除忙碌，清理异常经 onError 上报。工具元数据集中生成，和 3a8b790 的内置描述逐项比对一致。
- **身份检查**。每次调用重新核对全图。自动 ID 的最后一个斜杠之后是物理行列号，之前是命名空间。命名空间互异且块 ID 不含斜杠时，自动 ID 与其他槽位及块 ID 均不会碰撞。存在显式映射、共享命名空间或带斜杠的块 ID 时整图回退逐槽校验，包含隐藏席位。始终检查行列合法性、块和文档上限。没有跨修订缓存，不依赖外部写入通知。对照 3a8b790 的 identityError，固定种子生成 10,000 份双楼层样本，4,699 份通过，5,301 份拒绝，返回值逐项一致。

同机同脚本比较 7ab7a04 与 6e11db8，每格为两次运行的中位数，单位毫秒。

| 席位 | 单块 execute | 独立 identityError | dirty | 开始并预览 | 取消 |
| --- | --- | --- | --- | --- | --- |
| 1 万 | 1.863 → 0.542 | 1.308 → 0.049 | 0.051 → 0.059 | 0.313 → 0.332 | 0.193 → 0.198 |
| 10 万 | 23.844 → 3.078 | 17.662 → 0.098 | 0.559 → 0.584 | 2.927 → 3.117 | 1.861 → 1.900 |

收益集中在常规图的提交校验。预览、取消、dirty 未见同类收益，历史长度不变。自定义 ID 大图仍有逐槽成本。本次不引入逆向补丁或缓存。Editor gzip 62,593 字节，余 22 字节，Geometry 余 48 字节。下一批扩展前优先审查入口依赖和可选模块拆分。

6e11db8 的 verify:release 通过，29 组脚本、538 项 Vitest、实际三包、Chrome 和文档样例通过。另验 Webpack 5 + Vue 2.7 和两个宿主四端的隔离类型检查。M4 Metal、Chrome 159 下与 3a8b790 做五对十万席数字排号对照，挂载 70.2 → 70.4 ms，停稳 152.9 → 151.1 ms，无告警。原始记录在联合工作空间 .sdk-local/0.50-dev/6e11db8。未覆盖真机 WebView、宿主业务流程、持久化与并发。

## G　第三轮复核（031～036）

基线 6aa2ac6。对照三包 exports、reviews/public-api-surface.json、构建声明、实现和消费端。14 个入口有 332 个运行时导出项，按名称去重为 225 个。此次新增公开类型 SpatialVolumeOptions，运行时导出项数量不变。以下按调用者可获得的写入能力归类。同一入口可以同时提供查询和命令。

| 入口和运行时项数 | 可获得的能力与边界 | 复核结论 |
| --- | --- | --- |
| 根 24 | 文档转换、按 ID 查询、视觉状态存储、参数化重建 | createViewer 和 validateVenueDocument 接受 view。生成器与 ID 回调不再共享可改写的坐标 |
| core 73 | Plan 编辑、命令、投影、历史、手柄 | plan、selected、shapes 等保留活引用。只读面板传 view。不要向插件传整个 Editor |
| editor 14 | 独立设计器、底层场景、注册表和绘图 | tools.include 只裁剪元数据。VenueEditor 补传 maxResolution 与 snapping。未开放私有 scene 或缓存 |
| geometry 41 | 几何、索引、视口、标尺、底图 | 空间索引返回的业务载荷仍由调用者拥有。索引绑定输入版本，几何变化后重建 |
| interaction 15 | 手势、命中、对齐与布局提示 | align 会修正传入的 delta，调用方提供临时量。Plan 的 createInteraction 从 core 或 editor 使用 |
| layout 44 | 构造、拆合、编号、填充 | placeFan、resetSeatIds 直接写块，synchronizeFills 更新目标方案。操作草稿，持久化修改须进事务 |
| objects 3 | 受控对象交互、注册表、虚线绘制 | enabled 与 locked 约束输入，宿主接收意图时按当前修订和权限复核 |
| profiles 9 | 场景预设、查看器和标记同步 | 预设是显示策略。隐藏图层不移除原始文档中的数据 |
| routing 2 | 提取路径布局与寻路 | cellSize、agentRadius、corridorWeight 和 maxCells 已可配置，楼层与业务可通行性由宿主确定 |
| scene 50 | 场景命令、装配、同步、扩展、检查点 | 补齐结构锁和分组锁。装配索引生成的建议仍须经会话检查。parseVenueDocument 成功时借用原输入，发布快照用 sceneSnapshot |
| space 15 | 碰撞、轮廓、视线与净距 | footprint 复制已有轮廓。contains 和 footprintBounds 可接只读点列。空间标签回调放在 scene 的实体转换层 |
| viewer 6 | 视觉补丁、相机、选座和绘图扩展 | 可改显示与选区。筛选、标签和绘制回调按只读借用，运行时仅在已有快照或明确复制处隔离 |
| seating 27 | 预设、求解、注册、诊断、结果校验 | adjustGroupCount 写调用者的 Map。注册表和自定义诊断隔离插件工作数据。采纳及授权仍归宿主 |
| three 9 | 模型、相机、手柄、编辑器 | 编辑器公开 view、hasUndo、hasRedo。编辑操作复用场景策略。Group 是可写渲染对象，不应作为保存来源 |

### 实证与修复

- ecce3a4 前，组件锁无法拦住整件替换，嵌套组合可改变锁定图层成员的归属，ObjectEdit 可插入 rows。三个反例均已复现。结构命令同时记录新旧组件 ID，逆操作复用同一集合。分组递归检查变更的子树。由于整件替换涉及稳定身份，含锁定组件的对象即使只改名称也整体拒绝。覆盖重试、动态上锁、失败后历史保留。
- 97f0af3 前，自定义后端清空工作请求的 locked 后，返回违反原锁定关系的分配竟能通过验证。现在按原始请求检查，select 返回冻结的方法描述，支持类方法接收者。supports、solve 与返回值各有隔离。远程结果也先复制再验证。不能把可行性检查当成最优性证明。
- 6cead45 保护了被插件保留的草稿和扩展回调的嵌套类型。每席单独复制生成点。存在自定义生成器或 ID 工厂时冻结实体副本。校验、标签与过滤回调按深只读声明。宿主传入的任意 metadata 仅浅冻结，嵌套资源仍属宿主。旧 SceneSnapshot.document 类型保持兼容，实际已冻结。
- EasyEvents 9557dc3 在 PC 用 createEditor + createScene，在 H5 用 profiles 和场景同步。Smart Seating e2bcc90 管理端使用 objects、几何吸附和 nudgeDelta，H5 使用 routing 与相机插值。不能让 Plan 的行排拼接参数改变对象编辑器或查座页手势。四端已在隔离副本按实际依赖安装三包并通过 vue-tsc。未修改两宿主。

### 配置分级和后续次序

| 处置 | 位置与默认值 | 理由 |
| --- | --- | --- |
| 已开放 | venue-interaction 的 editor、editor-drag。对齐 6 px，拼接 14 px、最大 48 绘图单位、起步 3 px | 分开校验和传递。覆盖非默认缩放、Alt、Shift、零半径和无效参数 |
| 已开放 | feature-tool 的顶点 10 px、缩放最小边 0.001 m，assembly 的标签回退，VenueEditor 的倍率上限默认 2 | 米制半径优先，标签可返回空串。渲染倍率复用已有实现 |
| 继续评估 | editor 的单席拖动 3 px、避让触发 3 px、点击 4 px、闭合 10 px。join 的端部角度 35° 和最大转向 120° | 判定时机不同。下一步先复验触摸、笔、键盘修饰键和缩放，再按动作配置。不能把角度和像素合并 |
| 继续评估 | editor-drag 的圆桌宽 32～500、其他尺寸 24～5000，stands 的扇区拖动行列上限 100 和 150 | 创建、手柄、输入框及导入限制需一起定义。当前可出现创建尺寸合法但拖动后跳变 |
| 继续评估 | history 的 80 步和 16M UTF-16 单元，Three 挂载相机 45°、近远裁面 0.05 和 10000 | 场景已有 historyLimit。Plan 保留压缩栈顶语义。相机需同步取景和裁剪测试 |
| 保留限制 | 参数化 15000 席、单块 10 万及文档 100 万槽位、对象 512 顶点、扩展字段深度及键数、候选展开 500 万 | 保护输入与资源。宿主可预先收紧，不开放任意放大开关 |

后续优先隔离 Editor 可选依赖，再处理尺寸一致性。Plan 原始编辑权限和 setFeature 锁不能替代服务端校验。保留几何及布局入口现有名称，新增导出必须审查声明和用途。029 开放线与 021 三维参考区不在本轮实现。

### 验收与成本

6cead45 的 verify:release 通过，29 组脚本、545 项 Vitest、实际包声明、Chrome 159 与默认场景、覆盖率、文档站和示例通过。Webpack 5 + Vue 2.7 单独通过。Editor 62609 字节，剩 6 字节，Seating 20259 字节，剩 235 字节。没有提高预算。未测真机 WebView、宿主 UI 流程、真实持久化或并发。

M4 上 Node 22.22.1，固定 2000 人、2000 席、每人 3 个候选，注册一个直接返回预制结果的后端。对照 main 3a8b790 和 6cead45，交替运行，预热各两次后各 11 次。registry.solve 中位数 2.707 → 7.325 ms，含克隆和校验，不含真实搜索。每个 supports 探测都要复制一次请求。下轮优先测多后端和稀疏块，评估只读路由摘要。原始记录见联合工作空间 .sdk-local/0.50-dev/6cead45。

### H 第四轮复核与优化（7444b3b）

- 先保留求解器的完整探测接口。已有插件可按候选内容判断适用性，改用摘要会丢失信息。标准候选仅含 personId、seatId、cost 三个标量时逐行复制，其余请求内容仍深拷贝。出现扩展行时整份请求走深拷贝。覆盖探测器改写嵌套字段、异步调用后修改输入和锁定数据隔离。14 个入口公开导出保持一致，更新内部 backends 声明基线。
- 命令、补丁和结构校验复用单席覆盖检查，增加非法写入回滚用例。几何缓存统一比较形状参数，按 ID 建索引时省去临时键值对。
- 区分交互默认范围与数据容量限制。先复现零位移把 200 列压成 150 列，再统一按手势初值约束增量。Chrome 159 加载构建出的 core 入口，用模拟指针调用公开交互接口，矩形宽度和中心横坐标从 (12.5, 0) 到 (16.5, 2)，取消后恢复。扇区调角仍有列数拟合上限，放开前需验证席位标识及过道布局。

Apple M4、Node 22.22.1，运行 `node scripts/registry-cost.mjs <旧版绝对路径>/dist/index.js`。同进程交替测量 0fbef73 与本轮构建，各预热 2 次、采样 11 次。固定 2,000 人和 2,000 席，后端直接返回预制分配，包含路由、复制和校验，排除搜索与网络。

| registry.solve 场景 | 旧中位数 ms | 新中位数 ms |
| --- | ---: | ---: |
| 6,000 条标准候选 | 7.09 | 1.49 |
| 相同输入，第四个探测器命中 | 12.41 | 1.77 |
| 2,000 个 1×3 候选块 | 4.72 | 4.70 |
| 每条候选含嵌套元数据 | 13.06 | 13.25 |

后两类没有明显收益。后续若宿主采样显示这两类占主导，再评估可选路由摘要。单独运行 editor-cost，1 万席和 10 万席 execute 中位数分别为 0.534、3.051 ms，仅记录当前值。

verify:release 通过，29 组脚本、549 项 Vitest、覆盖率、离线包、Chrome、默认场景及文档检查通过。另测 Webpack 5 + Vue 2.7 通过。gzip 字节数 Editor 62555/62615，Seating 20438/20494。预算余量仅 60 和 56 字节，后续新增能力需复核入口依赖。原始数据见联合工作空间 .sdk-local/0.50-dev/7444b3b。未跑两个宿主 UI、真机、数据库或并发验收。

### I 第五轮推进（feat/0.50-dev）

基线为本地 main 52d2074，三包元数据仍为 0.49.0（未发版、未推送）。

1. **入口体积与契约治理（034、036）**：
   - `@itagan/venue-seating` 由 `tsc` 散文件输出改为与 `@itagan/venue-three` 一致的 `vite build && tsc --emitDeclarationOnly` 单文件 ESM 打包，保留全部 `.d.ts` 声明不变。gzip 体积由 **20,438 → 11,573 B**（释放 **8,865 B**，余量由 56 B 升至 8,921 B）。
   - `packages/venue-engine/src/geometry.ts`、`packages/venue-placement/src/index.ts`、`packages/venue-interaction/src/index.ts` 全面移除 `export *` 通配导出，改为显式具名值与类型导出，14 个公开入口实现零通配导出，防止内部辅助函数意外泄漏；`api-surface`（14 入口 / 332 运行时导出）与 `api-contracts`（27 份声明）零破坏变更。
   - 收敛 `venue-renderer/src/index.ts` 重复的缩放倒数与圆形手柄绘制逻辑，Editor gzip 由 62,555 → 62,551 B（不放宽预算、未将体积转移至 Geometry，Geometry 维持 6,758 / 6,806 B）。实测将 `ruler.ts`/`rotation.ts` 强行拆出 `geometry-tools` 会令 Geometry 增加分块头开销达 6,924 B（超限 118 B），且 Editor 仍通过 `editor-drag` 依赖 `rotation.ts`，故保持现有分块边界。

2. **数据所有权与事务一致性（031、034）**：
   - 修复 `createEditor` 在活跃事务期间调用 `add()`（在 `avoid` 失败时静默 `notify`）及外部调用 `switchArea()` 绕过事务锁的问题；内部 `moveArea`/`newArea`/`dropArea` 在 `writing` 态继续正常切换。
   - 补齐消费者负类型测试（`tests/fixtures/public-contracts.ts`：`future`、`editBase`、`SavePointToken`、`session.view.document.seats/features`、`createEditorProjection().view`、`querySeats(view, { predicate })`）及运行时反例测试（`tests/vitest/ownership-transactions.test.ts`：跨 `open` 同 ID 旧令牌/旧 `editBase`、失败 `edit`/`execute` 回滚与通知次数、预览异常/提交校验失败、Vue 式 `plan.value` 身份保持、会话 `validate` 拒签/抛错回滚）。

3. **通用几何复用与宽扇区拟合（032、033、030）**：
   - 以两份匿名样本（`tests/vitest/floor-overview.test.ts`）验证 `projectFloorOverview`：镜像+旋转凹多边形带孔洞单次投影至米制 XZ（无双重镜像），以及旋转 3 件式 U 形桌保留中央空隙与独立 `partId`。确认无需重复新增几何投影 API。
   - 修复 `fitFanArc` 150 列硬截断：改用 `Math.max(150, base.cols)`，默认交互扇区仍维持 150 列上限，导入/定制宽扇区（如 180 列含过道、禁用席与稳定 `seatId`）在调角预览、提交、撤销中不再塌缩，同时保留 15,000 席安全上限与 16～200 座距保护。

4. **生命周期与大规模实测（035、036）**：
   - 新增 `tests/vitest/lifecycle-resilience.test.ts`，覆盖 Viewer / Plan Editor / Projection / Three / EntityRegistry 的并行实例隔离、初始化失败、注册表回滚与防重入、重复销毁幂等及 `onListenerError` 隔离。
   - `scripts/editor-cost.mjs` 新增 `--all` / `--custom-ids` 模式。Apple M4、Node v22.22.1、11 轮中位数如下：
     - 自动 ID（1 万 / 10 万席）：`execute` **0.528 / 3.110 ms**、`dirty` **0.057 / 0.561 ms**、`beginPreview` **0.318 / 3.183 ms**、`cancel` **0.198 / 1.818 ms**、`identity` **0.053 / 0.097 ms**，历史 44,123 / 439,818 UTF-16 单元。
     - 自定义 `seatIds`（1 万 / 10 万席）：`execute` **2.110 / 29.869 ms**、`identity` **1.665 / 23.063 ms**、`dirty` **0.058 / 0.619 ms**、`beginPreview` **0.353 / 3.336 ms**、`cancel` **0.226 / 2.093 ms**。
     - 结论：自动 ID 10 万席已足够快（3.1 ms），暂不引入逆向补丁或跨修订缓存，避免破坏旧响应式宿主直接改写 `plan.value` 的安全性。
   - Vite 打包后 `scripts/registry-cost.mjs` 中位数：`standard` **1.62 ms**、`four` **2.01 ms**、`blocks` **4.80 ms**、`nested` **12.79 ms**，无退化。

5. **Three 闭合参考区（REQ-021）与开放线评审（REQ-029）**：
   - **REQ-021 已实现**：`@itagan/venue-three` 新增 `src/features.ts`，按楼层（兼容 `lazyFloors` 与 `switchFloor`）绘制 `doc.features` 闭合多边形与矩形回退，支持 `fillAlpha: 0`（跳过填充网格）、透明填充、描边色/宽、虚线（`LineDashedMaterial` + `computeLineDistances`）及 `showLabel` 屏幕投影，禁用射线拾取不遮挡座椅，全部几何与材质纳入 `owned` 在 `dispose()` 时确定性释放。`@itagan/venue-three` gzip 体积 17,229 / 22,722 B（余 5,493 B）。注：WebGL 驱动可能将 `gl.lineWidth` 限制为 1 px。
   - **REQ-029 开放线评审结论（暂缓实现，不放宽闭合多边形校验）**：
     - 数据判别：建议采用显式判别字段（如 `closed?: false` 或独立 `kind: "polyline"`），要求 ≥ 2 有限点、总长度 > 0，不复用有面积假设的 `polygonBounds` / `featurePolygon` 校验。
     - 旧读者降级：0.48/0.49 旧读者假定 `outline` 为闭合多边形（≥ 3 点、非退化面积），含 2 点开放线的文档会被旧校验拒绝；需在独立 schema 能力或宿主迁移期显式门控，避免污染现有持久化图。
     - 命中与事务：需基于点到线段距离的屏幕容差拾取（`edgeOnly` 语义，跳过填充与自交校验）及独立端点拖动事务，跨 2D/3D/序列化联调后再排期。

## 0.50.1 开发验证（9eecbac，未发版）

### 1. 参考区投影与切层（REQ-021、035、037）

Smart Seating 3e7de25 的 venue-sdk-three-engine.ts 和 H5Canvas3D.vue 都在 onRender 后处理 projectMarkers。标记、区域名是不同的数据，沿用各自的入口。挂载器从当前相机和容器读取参数，复用底层投影。只要区域名时可跳过座位遍历，不争用同一名额和网格。已有默认顺序及返回结构不变。隐藏区域仍由宿主通过 showZones 过滤，标签 DOM 由宿主管理。

先复现 limit=1 仅得到座位和挂载实例缺少方法，再验证单类查询、未知楼层、延迟加载、初始标记过滤及释放。真实离线包在 Chrome 验证 showLabel 开关、切层重绘、换图恢复初始楼层、销毁。切层不改变相机目标。WebGL 线宽限制、凹区锚点的视觉质量和真机仍需按场景核对。

### 2. 边界样式与编辑契约（REQ-031、033、034）

EasyEvents 0b95215 的 scene.ts 已使用 color、fillAlpha、strokeWidth，根据 objectType 为三种引导区分色。保留该行为。仅需覆盖外框时可改用 strokeColor 和 strokeAlpha。新增回归覆盖零值、非法透明度、孔洞、概览、选中后的矢量细节。无需重建应用旧叠加层。

App.vue 复制 original 生成 next，调用 fitFanArc 后再验证同圈关系。保留同步写草稿的契约。复现过小角度抛错前 cols 和 gap 被改写，现先校验再赋值。公开基准参数标记只读，core 和 layout 声明同步。没有新增顶层导出。

### 3. 验证范围与后续

- 对照 cfd6c31，verify:release 通过，29 组脚本、564 项 Vitest、覆盖率、14 入口、离线包、浏览器、默认场景、文档及示例。Webpack 5 与 Vue 2.7 实际包通过。Editor gzip 62,591 / 62,615 B，Geometry 6,758 / 6,806 B，Three 17,402 B。原预算未调整。
- Git 快照隔离替换实际开发包。EasyEvents 类型、核心、场景及 PC/H5 构建通过。Smart Seating 管理端 341 项、H5 30 项、两端检查与构建、管理端 Sites 打包测试通过。宿主现有路径兼容不代表已采用新 API。证据在联合工作空间 .sdk-local/0.50.1-dev/9eecbac。未跑宿主业务 E2E、真机、持久化或并发。
- 新增 REQ-038 另立迭代。Plan 几何锁需覆盖 editor.remove、nudge、align、命令、拖动预览及提交，统一处理 boundaryId 联动和混选，保持可选中与可解锁。建议先定义几何锁与非几何写入、复制、旧图、历史的关系，补齐约束及体积余量后再开放字段。客户端锁不能替代宿主权限。
