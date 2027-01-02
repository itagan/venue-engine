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
