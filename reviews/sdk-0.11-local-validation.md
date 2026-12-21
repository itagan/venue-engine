# 0.11 审查整改与本地联调

三个仓库的任务分支均为 `feat/venue-audit-local`。SDK 构建修订 `2cb2e81571`，演出端 `3348377`，会务端 `41ce61f`。临时版 `0.11.0-audit.g2cb2e81571` 只用于本地联调，未发布、合并或推送。演出基于 main 995e01d，原 feat/backlog-polish 仍保留。会务基于本地 main f757a7a。

## 变更与验证

| 范围 | 落地内容 | 验收结果 |
|---|---|---|
| SDK 可见性 | 2D 与 3D 复用 visibleEntities，覆盖层和定位校验可见座位，3D 座位继承父级拾取策略 | 隐藏层旧版可返回 private 和 hidden-seat，现仅返回 public，3D 中心射线不再命中。逻辑查询保留全量数据 |
| SDK 交互 | 路线默认归属设置时的楼层，也可显式指定。主题颜色参与缓存。大座位、圆形和旋转命中使用相应几何 | Chrome 像素检查红线变绿后切层恢复蓝色座位。小集合和 501 座索引命中断言通过 |
| 标记与编辑 | 按楼层、512 画布单位网格保留可见标记块。补丁只失效相关块，座位文本优先投影。响应式编辑器复用 Plan 序列化结果 | 5 万徽标单点更新 P95 从 91.1 ms 降至 18.6 ms。仍会检查当前层分块，缩放改变会重建可见块。历史继续保留快照 |
| 演出 | PC、H5、场景、服务端、Vue 2.7 统一临时包。Vue 2.7 示例迁至公开 editor 入口 | PC 绘排、编号、拆合、库存、订单及 HTTP 模式通过。H5 360/390/430 宽度回归通过。内置浏览器用 demo-a 两连座模拟被抢，移除冲突后保留 E 排 9 座。Vue 2.7 创建 66 座、刷色、历史、导出和重挂通过 |
| 会务 | 生产三维及空间错误适配器移入 src，查座索引随投影刷新。H5 增量更新标记、绑定路线楼层、忽略过期挂载 | 管理端 56 文件 306 项，Sites 4 项，H5 5 文件 14 项通过。双画布 47 席六类桌椅、四态、切换、历史、键盘定位与错误恢复通过。H5 390×844 个人和换座标记、点选、清除、连续切图通过。连座求解与预览校验在 SDK 适配器测试中通过 |

## 测量范围

同一探针的 5 万座创建为 31.1 ms，挂载加两帧 47.1 ms，单座改色 P95 18.4 ms，满场徽标改一项中位数 16.6 ms。更新计时截至下一动画帧回调。含图形依赖的独立 Viewer gzip 从 198,861 到 199,194 字节。原预算未放宽。演出 H5 合成 6 万座挂载 47.3 ms，20 次小图挂载销毁后画布残留 0。会务 1 万席编辑验证在 1440×900 SwiftShader 上记录加载 358 ms、预览提交 P95 0.5 ms、动画帧回调 54.4 次/秒。各基准口径不同。

桌面浏览器及合成数据覆盖本地功能，不代表真机 WebView、真实库存或生产排座服务。未执行真实发布、支付和 Java/MySQL 全链路。宿主 Vite 构建仍报告较大分块。通用任意坐标标记、标记避让、底图和 3D 文本能力、键盘逐座导航以及大文档历史增量化仍是后续设计项。

## 复验

- SDK 运行 `npm run verify`、`npm run test:viewer-e2e`、`node reviews/sdk-0.11-probe.mjs`。本地包由 `node scripts/pack-local.mjs` 在干净的 SDK 修订上构建到同级 .sdk-local，已有版本目录不会被覆盖。三个包的私有版本和 peer 依赖同步，manifest.json 记录提交与 SHA-256。
- 已在临时目录仅复制清单和锁文件，链接同一 .sdk-local 后对三个安装根分别执行 `npm ci --offline --ignore-scripts --no-audit --no-fund`。安装文件与压缩包逐字节对照，重新构建的 JS 也与压缩包一致。独立重建 core.d.ts 存在联合类型顺序差异，已安装声明与压缩包完全一致。
- 从 SDK 根目录执行 `python3 scripts/check-local.py ../.sdk-local/0.11.0-audit.g2cb2e81571/manifest.json` 校验五处安装。消费端使用 file 依赖，禁用 VITE_LOCAL_VENUE_ENGINE 别名。换机器需携带对应临时包，正式合入前需更新为可分发版本并重新生成锁文件。
- easy-events 运行 `npm run verify`、`npm run bench:h5`、`npm run build -w @ep/vue27-example && node examples/vue27/test.mjs`。会务两个应用各运行 `npm run check && npm test && npm run build`，管理端追加 `npm run test:sites && npm run sdk:check`，H5 追加 `node tests/sdk-canvas.mjs`。管理端 test-results 中保留 sdk-comparison.png、sdk-edit.png、sdk-10000.json、sdk-h5-markers.png 等本地证据。

## 第二轮 · 场景预设与虚拟标记

本轮三个应用安装根使用 `0.11.0-audit.gcbaa070fd9`，在脚本参数中使用 `../.sdk-local/0.11.0-audit.gcbaa070fd9/manifest.json`。SDK 修订 cbaa070，三处离线干净安装及五处实际安装校验通过。旧临时包保留。

- SDK 的 `npm run verify`、`npm run test:viewer-e2e` 和 `npm run docs:check` 通过。新增 profiles 入口含共享 JS 逐文件 gzip 合计 36,657 字节，基础 viewer 为 32,730 字节。覆盖锚点投影、隐藏层、楼层、缩放、避让、点选穿透、优先级、批次失败回滚、局部配置合并及销毁。额外以一万条合成点、两层、20 个相机状态验证布局边界与无重叠，未测一万条同时可见的绘制性能。
- 演出使用 performance 预设。首次全量流程在编辑器退出阶段等待过长，独立重新运行 `npm run verify` 与 Vue 2.7 示例构建及浏览器验证均通过。演出 H5 双座显示 1、2，清空后无序号，内置浏览器模拟被抢移除冲突后剩余座位重排为 1。运行 `node apps/h5/tests/bench.mjs`，390×844 无头 Chrome、6 万座合成场地、两条外部标记，单标记更新至下一帧 P95 为 18.6 ms（32 次，不含 Vue DOM 绘制）。20 次挂载销毁无残余画布。截图位于 apps/h5/test-results/sdk-order.png。
- 会务管理端 306 项、Sites 4 项、双画布 47 席和万人编辑验证通过。会务 H5 使用 meeting 预设，类型检查、14 项测试、构建、390×844 组件浏览器测试通过。覆盖个人和换座来源同席避让、入口坐标、桌名去重、个人点击、主题热更新和连续切图。截图位于管理端 test-results/sdk-h5-markers.png。
- 预设和新标记当前作用于二维 Viewer。旧覆盖层仍用于密集色环，3D 标记和生产后端未纳入本轮。两个宿主的 Vite 构建仍有分块体积告警。

## 第三轮 · 底图、文字和跨端标记

最终临时包为 `0.11.0-audit.g7c8ae695bc`。SDK 运行时修订 7c8ae69，安装校验参数 `../.sdk-local/0.11.0-audit.g7c8ae695bc/manifest.json`。三处离线干净安装和五处包内容校验通过。SDK 全量校验、浏览器回归和文档校验通过。原有 gzip 预算不变，viewer 32,758 字节，profiles 37,600 字节，scene 24,974 字节，口径为各入口传递依赖逐文件 gzip 求和，不含外部框架。

- `node tests/three.mjs` 在 500×500 CSS 像素、50 像素/米下对照正交俯视相机和二维布局。501 条输入覆盖两层、边缘裁剪、优先级、样式和同点避让。首次发现浮点误差导致视口边缘标记缺失，加入裁剪容差并将坐标统一到百万分之一 CSS 像素后，两端完整输出严格相等。另测隐藏层、相机后方、拖动、取消、提交、撤销和纹理释放。透视相机不承诺和二维位置相等。
- `node reviews/sdk-0.11-marker-probe.mjs` 使用 6 万座合成场地、1280×720 透视相机、10 次预热和 100 次相机移动。2、100、10,000 条候选限显 100 条，CPU 投影 P95 分别为 0.029、0.135、3.747 ms。首次建立座位索引计入第一批设置，1 万条整批替换本次耗时 47.11 ms。高频更新建议用 patchMarkers。数据不含 GPU、宿主绘制或真机开销。
- 会务管理端 `npm run check`、306 项单测、构建、Sites 4 项、`npm run sdk:check`、`node sdk-validation/three-markers.mjs` 通过。桌位选择、相机跟随、清空、销毁使用真实 SDK 适配器和合成桌位，截图位于 test-results/sdk-three-markers.png。会务 H5 类型、14 项测试、构建、390×844 查座组件浏览器回归通过。
- 底图由宿主按 URL 提供已解码资源，不改变自动取景。SDK 不下载图片，不提供底图上传或校准工具。3D 文字与标记由宿主绘制，过滤视锥和楼层，不检测建筑遮挡。管理端业务消费选中对象投影，现有大屏材质和会务 H5 三维页面未迁移。实际场次底图及真实人员数据未接入。
- 演出端在 5c2d8c0 临时包执行完整 `npm run verify`。边缘修复后的最终包重新执行类型、文档、核心、场景、H5、Vue 2.7、PC 构建与小地图测试，PC 主入口产物哈希仍为 ONHczfI8。内置浏览器通过本地 54117 端口走查 `/#/shows/demo-a/seats`，双人推荐合计 1,760 元，模拟冲突后移除 A 排 5 座，保留 A 排 6 座 880 元。最终包移动端 E2E 覆盖 360、390、430 像素，截图位于 apps/h5/test-results/sdk-order.png。390×844 Chrome 压测检查适配器底图像素和移除后选座标记，6 万座两条标记中单条补丁至下一帧 P95 为 18.6 ms，20 次挂载卸载无残余画布。两业务端仍有大分块警告。

## 第四轮 · 标记空间索引、增量更新和统一点选

运行时修订 87eb9bb，临时包 `0.11.0-audit.g87eb9bb5db`。三个安装根离线重装通过，`python3 scripts/check-local.py ../.sdk-local/0.11.0-audit.g87eb9bb5db/manifest.json` 核对五处安装内容及锁文件通过。SDK 的 `npm run verify`、`npm run test:viewer-e2e` 和 `npm run docs:check` 通过。原预算不变，构建末段压缩 ESM 空白，逐文件传递 gzip 为 viewer 28,523、profiles 34,422、scene 23,363 字节。打包后仅导入 diffMarkers 的独立构建通过未使用代码消除检查。未改变 Pixi 或 Three 外部依赖策略。

### 性能与边界

- `node reviews/sdk-0.11-marker-patch.mjs [上一版本解包目录/package/dist/scene.js]` 在同一 Node 进程中比较本轮与 7c8ae69。5 万个均匀分布的点，1280×720 局部视口，100 条显示上限，每次改一个中心标签再投影。10 次预热，100 次采样，110 帧输出均严格一致。首次设置耗时从 19.60 ms 到 20.25 ms，单条更新与投影的 P95 从 4.047 ms 降至 0.133 ms。
- `node reviews/sdk-0.11-marker-probe.mjs` 的 6 万座透视场景，2、100、10,000 个候选，限显 100。一次复测投影 P95 分别为 0.013、0.225、0.469 ms。1 万条全量设置仍耗时 24.73 ms。以上是本机 CPU 测量，不含 WebGL、文字绘制或宿主刷新。演出 H5 6 万座的两条外部标记中更新一条到下一帧 P95 为 18.7 ms，上轮为 18.6 ms，未观察到明显改善。
- 8 米分块是当前实现参数。密集重叠在同一块时仍需逐条判断可见性和避让。视口内标记调整可能牵动其他标签位置，仍需重新布局可见标记。diffMarkers 比较两个完整快照，已知变更 ID 时宜直接调用 patchMarkers。结构编辑仍会重建索引。统一事件覆盖点选，悬停、双击、右键和键盘导航继续沿用各自接口。

### 场景验收

- 会务管理端类型检查、306 项单测、构建、Sites 4 项、SDK 双画布和万人场景、三维提示浏览器验证通过。3D 选中对象提示点击只提交一次稳定业务 ID，禁用选择和拖动后返回起点不会触发选择。会务 H5 检查、14 项单测、构建及 390×844 浏览器验证通过。个人标记和清空后直接点座各产生一次座位事件，无所属桌事件。两端截图保存在管理端 test-results/sdk-three-markers.png 和 sdk-h5-markers.png。
- 演出内置浏览器本地 54117 端口的 `/#/shows/demo-a/seats` 使用模拟数据。点击“找2座”得到 A 排 5、6 座，点击序号 1 仅移除 5 座，6 座重排为 1，金额从 1,760 元降至 880 元。模拟被抢后移除冲突，金额和标记均清零。390×844 Chrome 压测核验底图、序号命中及 20 次卸载无残余画布。360、390、430 像素移动端 E2E 通过，截图在 apps/h5/test-results/sdk-order.png。
- 演出 `npm run verify`、Vue 2.7 示例构建及浏览器测试完成。PC 编辑器用例在全部断言完成后退出等待过长，向该测试进程发送 TERM 后主流程继续并以 0 退出。另用独立 Vite 预览和 PC_URL 单独重跑 editor.mjs，断言通过，Chrome 正常退出，进程返回 0。两个业务项目仍有 Vite 大分块提示，未验证真机、真实库存或生产排座服务。

## 第五轮 · 统一交互事件与渲染模块解耦

三个项目保留在 feat/venue-audit-local。SDK 运行时代码 c49819e4cd，演出 4ffccff，会务 ee5ceea。使用 node scripts/pack-local.mjs 生成 0.11.0-audit.gc49819e4cd。三个依赖树在临时目录用 npm ci --offline --ignore-scripts 复装成功，scripts/check-local.py 校验五处安装通过。临时包仅保存在工作区 .sdk-local，未发布、合并或推送。

### 设计与兼容性

- 2D 场景查看器和 Three 适配器共用 createSceneInput。由端口提供命中、方向导航和确认，保留相机手势和底层 Viewer 回调。onInteraction 覆盖 hover、doubleClick、contextMenu、longPress、focus 和 activate。业务选择通过 onPickTarget 处理一次。双击保留浏览器的两次轻点，不用于提交业务操作。
- 订阅 focus 启用键盘，宿主绘制焦点。首次方向键从视口中心定位，之后按方向移动，确认时复核目标。2D 查询可见分块，3D 按键时投影当前楼层候选，未对每个对象做遮挡判断。大规模密集场景的连续按键延迟还需单独测量。
- viewer-space 管理空间索引、命中和可见目标枚举，viewer-cache 管理可见块、图集增量刷新与回收。viewer.ts 从 1154 行缩至 940 行，仍管理挂载、镜头、绘制调度和上下文恢复。按 tests/budgets.mjs 的传递依赖 gzip 口径，viewer 29070 字节，profiles 37075 字节，interaction 9578 字节，scene 23584 字节，均在原预算内。

### 验证与边界

- SDK 通过 npm run verify、npm run test:viewer-e2e 和 npm run docs:check。追加 Chromium 触摸模拟后单独复跑 node tests/viewer-customize-e2e.mjs，验证触摸取消、双指、长按抬起、拖动、悬停、右键、双击、键盘确认和取消订阅。
- 演出通过 npm run verify、Vue 2.7 示例构建与测试、node apps/h5/tests/bench.mjs。内置浏览器使用 http://127.0.0.1:54117/#/shows/demo-a/seats 模拟场次，方向键从 E 排 6 座移到 7 座，确认提示不可售，返回 6 座后选择全价票仅增加 1 张，金额 580 元。随后补充票种弹层输入隔离并由移动端 E2E 验证。360、390、430 像素回归通过，截图在 apps/h5/test-results/sdk-order.png。390×844 无头 Chrome 的 6 万座样本中，更新两条标记中的一条到下一帧 P95 为 17.6 ms。20 次挂载销毁后残留画布为 0。
- 会务管理端通过 npm run check、npm test（306 项）、npm run build、npm run test:sites（4 项）、npm run sdk:check，以及 node sdk-validation/three-markers.mjs。三维模式移除宿主的指针与射线代码，验证禁用选择、拖动回原点、键盘选桌和释放。截图在 apps/admin-web/test-results/sdk-three-markers.png。H5 通过检查、14 项单测、构建和 node tests/sdk-canvas.mjs，验证长按不选座、键盘确认只派发一次以及连续切图。python3 docs/scripts/check_docs.py 通过。
- 两个宿主仍有 Vite 大分块提示。浏览器测量使用本机和模拟数据，未覆盖真机多点触控、生产库存或真实排座服务。演出 PC 编辑器与会务 2D 编辑工具仍使用原有编辑手势，本次统一输入接入集中在两端 H5 和会务管理端 3D。

## 第六轮 · 编辑输入与渲染管线

三个仓库继续使用 feat/venue-audit-local。SDK 运行时 cc716fe6b0，演出 2ee4aab，会务 0562fdc。本地版本 0.11.0-audit.gcc716fe6b0 由 node scripts/pack-local.mjs 构建。三个依赖树在临时目录执行 npm ci --offline --ignore-scripts 成功，scripts/check-local.py 核对五处安装通过。没有发布、合并或推送。

### 实现与取舍

- interaction 提供 editorCommand、constrainDrag 和可配置步长的 nudgeDelta。演出端每步 1 或 10 个绘图单位，会务端每步 0.1 或 1 米。拖动开始后按 Shift 约束主轴，吸附不改变另一轴。拖动中撤销取消预览，不再追加一次历史操作。两端的框选几何、旋转基准和业务提交仍各自保留，避免改变演出弧排与会务锁定、权限、修订语义。
- 两类 Pixi 编辑器和查看器共用 frame.ts 处理同帧合并、重入和销毁。viewer-camera.ts 管理适配、滚轮和容器尺寸变化。viewer-pipeline.ts 管理可见性、上下文和渲染通知。恢复后成功绘制才增加 restores。viewer.ts 从 940 行降至 847 行，仍负责组织图层和选择细节级别。
- npm run verify、npm run test:viewer-e2e、npm run docs:check 通过。新增模拟帧队列和恢复失败测试，打包测试继续覆盖 WebGL 丢失和恢复。传递依赖 gzip 口径为 viewer 29377、profiles 37382、editor 43269、objects 28055、interaction 9894 字节。均在既有预算内，viewer 和 profiles 各增加 307 字节，interaction 增加 316 字节。

### 两端验证

- 演出使用内置浏览器打开 http://127.0.0.1:54116/ 的模拟星河剧院。正厅全选得到 13 件，Shift 加右方向键后可撤销，撤销一次后仅重做可用，全场保持 470 座。PC 自动化在 50 座拖动过程中按 Ctrl+Z，松手仍为 50 座，原位旋转手柄可转到 90 度。npm run verify、Vue 2.7 示例构建与测试、node apps/h5/tests/bench.mjs 通过。H5 390×844 的 6 万座样本中，两条标记更新一条到下一帧 P95 为 16.7 ms，20 次卸载残留画布为 0。截图在 apps/pc/test-results/measure.png 与 apps/h5/test-results/sdk-order.png。
- 会务管理端 npm run check、npm test（306 项）、npm run build、npm run test:sites（4 项）与 npm run sdk:check 通过。双画布验证覆盖 47 席、六类桌椅以及双向切换。PixiJS 预览撤销不改变修订，双选斜拖锁轴后保持原 X。用实际起点核对 X，消除像素映射到米的舍入误差。SVG 初次布局完成后，键盘重复两次松键一次，从 X 15.00 到 14.80 只增加一次修订，快速步长再到 13.80。切换画布时发生的首轮布局会取消旧预览，测试等待布局后再按键并检查预览状态。
- 管理端万人场景 1440×900 SwiftShader 的一次采样中，预览 CPU 提交 P95 为 0.6 ms，帧间隔 P95 为 16.8 ms。截图在 apps/admin-web/test-results/sdk-edit.png 和 sdk-10000.png。回归发现轨道惯性会在定位后清除键盘焦点，修复后 node sdk-validation/three-markers.mjs 连续三次通过，包括连续五帧的位置检查。H5 检查、14 项测试、构建与 node tests/sdk-canvas.mjs 通过。python3 docs/scripts/check_docs.py 通过。
- 测试使用本地模拟数据，未接入真实库存、排座服务或隔离 Java/MySQL 的在线场景。真机触摸和硬件 GPU 未专项测试。Vite 仍有大分块提示。单次浏览器数据用于回归观察，不能据此判定性能提升。

## 第七轮 · 渲染图层与大场景局部更新

三个项目均保留在 feat/venue-audit-local。SDK 运行时 efbd600bfe，演出 c19eee4，会务 603078c。由 node scripts/pack-local.mjs 生成 0.11.0-audit.gefbd600bfe。本地三个依赖树通过 npm ci --offline --ignore-scripts 复装，scripts/check-local.py 核对五处安装通过。未发布、合并或推送。

### 架构与约束

- 2D 查看器的 viewer-layers.ts 统一装配底图、网格、会场、路线、自定义内容和座位覆盖层。registerLayer 可在内置层前插入世界坐标绘制，返回容器、失效与注销接口。layerOrder 可查询顺序，setLayerVisible 控制辅助层和扩展层。layers 支持预设和 patchAppearance 热更新。保留 getCustomLayer 兼容入口。会场主体、概览和选择反馈一起切换细节级别，屏幕标记始终在上方。自定义绘制层不接管点选。
- 视口不变时只更新脏瓦片，屏外改动只保留逻辑数据，进入视口时再绘制。座位标签按瓦片查询并保持插入顺序，稀疏全景可回退扫描。可见分块集合按需建立并随视口缓存复用。按楼层分组路线。对象编辑器按稳定 ID 更新当前预览并恢复上次预览的物体，复用概览下的绘制列表。密集重叠仍需处理同一瓦片中的全部项，移动镜头及结构变化仍可能重算。
- npm run verify、npm run test:viewer-e2e、npm run docs:check 通过。覆盖注册顺序、非法配置、隐藏与恢复、注销、标记命中、WebGL 恢复重画和屏外瓦片更新。原包体预算不变。传递 gzip 字节数 viewer 30992（增加 1615）、profiles 38891（增加 1509）、objects 28141（增加 86）。

### 对照测量

用 tsx reviews/sdk-0.11-overlay-probe.mjs 对比 4f6c3bf 的 viewer-overlays.ts 与当前实现。基线文件置于能解析同版 theme.ts 和 pixi.js 的本机临时目录。合成 6 万条覆盖记录，800×600 局部视口，5 次独立进程内各先测旧版再测新版，各预热 20 次、采样 100 次。每次都核对 120 帧的可见标签、顺序和活动瓦片数。以下取 5 次 P95 的中位数，单位 ms，仅测 Node CPU，不含 GPU、宿主布局及文字栅格化。

| 操作 | 上一轮 | 本轮 |
| --- | ---: | ---: |
| 静止视口覆盖层检查 | 0.0440 | 0.0030 |
| 单条提示补丁与瓦片更新 | 0.1345 | 0.0770 |
| 局部标签候选与范围过滤 | 1.9618 | 0.0465 |

### 场景验证

- 演出 H5 使用内置浏览器访问 http://127.0.0.1:54117/#/shows/demo-a/seats 模拟场次。找 2 座选中正厅中区 A 排 5、6 座，从 244% 放大到 317%，切到楼座再返回，仍为 2 张 1,760 元。node apps/h5/tests/bench.mjs 验证同一底图可隐藏、恢复、移除，画布和序号保持稳定。390×844 Chrome 的 6 万座用例给所有座位设置角标，更新屏外首座新增绘制 0 帧，更新可见末座新增 1 帧、底层 onPaint 0 次，切回首座读到新标签。20 次卸载残留画布为 0。两条选座标记中更新一条到下一帧 P95 为 17.6 ms，上一轮为 16.7 ms，未见端到端提速。npm run verify、360/390/430 像素移动端 E2E 和 Vue 2.7 示例通过，截图在 apps/h5/test-results/sdk-order.png。
- 会务 H5 通过类型检查、14 项单测、构建及 node tests/sdk-canvas.mjs。分别关闭路线和座位提示，画面各有变化，重新打开后截图字节与初始一致，4 个外部标记及原画布保持。管理端通过检查、306 项单测、构建、4 项 Sites 测试、npm run sdk:check 和 3D 标记测试。万人场景 1440×900 SwiftShader 预览 CPU 提交 P95 为 0.5 ms，帧间隔 P95 为 16.8 ms。截图在 apps/admin-web/test-results/sdk-h5-markers.png 和 sdk-10000.png。文档检查通过。
- 本轮使用本机模拟数据，未验证真机、独立硬件 GPU、在线库存或排座服务。宿主仍有 Vite 大分块提示。图层扩展入口限 2D 查看器，未改造 Three 的场景图。

## 第八轮 · 通用编辑工具与单实例缓存预算

三个仓库都在 feat/venue-audit-local。SDK 运行时 6107732183，演出 3f86432，会务 72184de。node scripts/pack-local.mjs 生成 0.11.0-audit.g6107732183，三个依赖树均通过临时目录 npm ci --offline --ignore-scripts。scripts/check-local.py 核对五处安装通过。未推送、合并或发布。

### 接口与边界

- VenueEditor、createScene 和 mountObjectEditor 共用 toolkit。扩展工具提供楼层米制坐标和指针信息，支持注册、激活、取消、切回内置、注销与销毁。原有绘排、刷区、桌椅变换等内置操作仍走各自命令，宿主负责草稿权限、历史和提交。演出工具变化自动同步，会务适配器在工具或吸附改变时同步。
- cacheBudget 分项约束概览、座位行和紧凑模式静态图章，保留按模式设置的硬上限。行纹理不足时使用矢量路径。编辑器开启 releaseInactive，H5 保留预热能力。textureBudget().limits 可读取生效值，trimCaches() 用于主动清理。主画布、外部底图、文字、索引、JS 堆和驱动副本不在分项限额内。textureWarningBytes 仍仅监测概览和行纹理之和。
- SDK 的 npm run verify、npm run test:viewer-e2e 和 npm run docs:check 通过。覆盖指针丢失、Esc、注销、切换、禁用、过期松手和销毁。5 万座浏览器用例限制概览 1 MiB，行和图章为零，核对细节模式释放、跳过预热和返回概览重建。原 gzip 预算不变，editor 45033、objects 29892、viewer 31510、profiles 39458、interaction 9894 字节。

### 两端回归

- 演出 npm run verify、Vue 2.7 示例构建及浏览器回归通过，H5 覆盖 360、390、430 像素宽。使用内置浏览器在模拟剧院切换测距、绘排、选择并核对各自面板。PC 和会务管理端采用 16 MiB 概览与 12 MiB 行纹理。两端 H5 采用 4 MiB 概览、12 MiB 行纹理、2 MiB 图章上限，仍受实际渲染模式约束。
- 演出 node apps/h5/tests/bench.mjs 在 Chrome 390×844 运行 500 至 6 万座。最后一轮 6 万座挂载 74.5 ms，100 条状态补丁 1.6 ms，标记更新 P95 18.1 ms。首帧和操作后概览均为 974848 字节。屏外补丁绘制 0 帧，可见角标更新底层重绘 0 次。20 次挂载销毁残留画布 0。各分项均未超限。
- 会务管理端 npm run check、npm test（306 项）、npm run build、npm run build:pixi、npm run test:sites（4 项）、npm run sdk:check 和 node sdk-validation/three-markers.mjs 通过。验证页新增取点工具，Esc 取消后松手无提交，点击中心得到 X 9.0、Z 6.0 米并返回选择，修订仍为 1。原有双画布、锁定、吸附、批量移动及历史回归通过。万人场景 1440×900 SwiftShader 采样 57 个预览帧，CPU 提交 P95 0.4 ms，帧间隔 P95 16.8 ms。
- 会务 H5 检查、14 项测试、构建、node tests/sdk-canvas.mjs 与仓库 python3 docs/scripts/check_docs.py 通过。首次新增覆盖测试按请求字节数直接比较导致失败，改为按可容纳的整数边长断言。2 MiB 实例配置覆盖 1 MiB 场景配置后生效值为 724² × 4 字节，场景禁用行纹理仍然生效。
- 本轮基于模拟数据和本机浏览器，未测真实库存、线上排座、移动真机或硬件 GPU 专项。单次采样仅用于回归观察。Vite 仍提示部分分块超过 500 kB，管理端已有单测出现 Vue onScopeDispose 作用域警告。

## 第九轮 · 现有问题修复与复测

继续使用 feat/venue-audit-local，暂缓插件架构。SDK 运行时 cb099bbc7a，演出 1638bdf，会务 3e3355d。由 node scripts/pack-local.mjs 生成 0.11.0-audit.gcb099bbc7a。三个依赖树离线复装及五处安装校验通过。未发布或推送。

### 已复现并修复

| 现象 | 原因及验证 |
| --- | --- |
| 演出编辑器空闲时持续清屏 | Pixi 默认时钟和编辑帧队列同时工作。关闭自动渲染后，四个空闲帧内 WebGL clear 次数从 4 降到 0。两种编辑器连续调用三次 fit 只清屏一次，忽略尺寸未变的首次观察通知。 |
| 容器缩放后取点偏移 | 客户区像素直接当作画布像素。按两轴分别投影，统一取点、滚轮锚点和相机平移。CSS 横向 50%、纵向 75% 下，演出水平 75 像素量得 3.000 米，会务中心为 X 9.0、Z 6.0 米。 |
| WebGL 丢失与按需重绘 | 两类编辑器在上下文丢失时取消手势，恢复后主动请求重绘。用 WEBGL_lose_context 验证丢失时没有工具提交，恢复后有清屏调用，且可以再次取点。演出编辑器初始化异常时清理挂载资源。 |
| 会务 H5 重复读取 | 登录或深链接和事件监听重复触发请求。发布列表和当前快照各从 2 次降至 1 次。验证链接切换和下拉选择会场。 |
| 会务 H5 连续切图丢失定位 | Vue 更新后 WebGL 还未就绪，旧逻辑直接忽略定位。按文档保存最后一次定位并补齐挂载期外观变化。连续切图后点击画布中心可命中目标席位。 |
| 默认二维页面加载三维依赖 | 首次切换才下载。构建入口 JS 从 1356.42 降至 771.14 kB，gzip 从 410.74 降至 261.57 kB。三维块 gzip 148.81 kB。验证下载中切回二维、重复切换、下载失败保留二维及错误提示。 |
| 会务测试作用域告警 | 三组单测为组合函数创建独立 Vue effectScope，在用例结束时停止。相同的 306 项管理端测试中 onScopeDispose 告警由 29 条降为 0。 |

### 验证与剩余风险

- SDK 的 npm run verify、npm run test:viewer-e2e、npm run docs:check 通过。原有体积限制未调整。传递 gzip 字节数 editor 45317、objects 30136、profiles 39519、viewer 31573。
- 演出 npm run verify、Vue 2.7 示例构建及浏览器测试通过。内置浏览器验证正厅放大 120% 后切至 90 座楼座，恢复 100% 并显示舞台与座位。H5 六万座基准单次挂载 75.8 ms、100 条状态补丁 1.5 ms，屏外补丁绘制 0 帧，20 次销毁无画布残留。
- 会务管理端 check、test、build、test:sites、sdk:check、build:pixi 和 3D 标记验证通过。万人会场 SwiftShader 预览提交 P95 0.4 ms，帧间隔 P95 16.8 ms。会务 H5 类型检查、14 项单测、构建、tests/sdk-canvas.mjs 和 tests/view-mode.mjs 通过。两仓库文档检查通过。
- 入口数据仅为构建产物体积。演出 PC 入口 928.21 kB，会务管理端默认构建 ProductionVenue 1003.81 kB，H5 入口和延迟加载的三维模块也仍有 Vite 大分块提示。后续可以评估首屏实际依赖和缓存复用。现有坐标修复针对正向轴对齐缩放，未覆盖旋转、倾斜或镜像。验证使用本机浏览器和合成会场，未覆盖线上服务、移动真机和硬件 GPU 长时间压力。
