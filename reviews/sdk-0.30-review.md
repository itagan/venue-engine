# Venue Engine 架构与代码质量审查

> 本文保留 0.28 评审时的状态和数据。后续修复、实测和发布限制见 [0.30.0-rc.1 验证记录](sdk-0.30-rc-validation.md)。探针已更新到 RC 接口，旧版不支持实例档位，历史复现请使用下方存档数据。

**结论**　适合做通用场馆 SDK，建议保留三包分工和现有编辑方式。小中型场景有可执行的接入证据。高密度查看、万人批量编辑和万人规则排座有不同瓶颈，尚不能合并为一个容量承诺。0.30 首要目标是让宿主能判断一次操作是否可以安全复用身份、局部更新或发布。

审查基线为 SDK `cb4bad7`、EasyEvents `d509ca8`、Smart Seating Platform `44e12f4`，三方依赖均为 0.28.0。历史 [0.3.0-local.0](sdk-0.3.md) 已有记录，本次“0.3”按下一阶段 **0.30.0** 规划。以下“候选”指工作区源码构建，包号未变。应用路径相对各自仓库。审查覆盖 9 个源码包、14 个公开入口，重点跟踪两个应用实际使用路径，非逐行形式化验证。

- [迭代范围、破坏性变更与验收](../docs/plan-0.30-iteration.md)
- [可执行复现](sdk-0.30-probe.mjs) · [前后原始数据](sdk-0.30-metrics.json)
- 在 SDK 根运行 `npm run build && node reviews/sdk-0.30-probe.mjs`。探针打印诊断和采样，不会更新预算。基线使用同一份脚本和 EasyEvents 锁定的 0.28.0 包，候选解析到 SDK 本地 workspace。脚本只在独立进程注册测试档位。

## 1. 风险排序

P0 表示可能导致错座、发布错误或已确认数据不一致，P1 表示影响规模、隔离或集成可靠性，P2 表示长期维护问题。状态区分运行复现和静态判断。

| 等级与状态 | 复现链或源码依据 | 影响与处置 |
|---|---|---|
| P0 已复现，待处理 | [Plan 投影](../packages/venue-model/src/document.ts) 的 `parametricOf` 与 [重建](../packages/venue-model/src/parametric.ts) 的 `buildRows`。2 排 × 4 座，比例 0.05、过道 "2"、单号、升高 0.3。直接重建后 ID 保留 8/8，但 8 席全部位移，过道标记从 2 变 0，首排 1/3/5/7 变 1/2/3/4 | [旧生成器](../packages/venue-placement/src/base.ts) 行中心对齐、过道为字符串，rise 直接加在高度上。新生成器从首排起算、读数值数组，投影还把 rise 乘比例。现有单向查看可继续用。禁止把该重建当作无损编辑回读或发布迁移。待版本化生成器与差分样本通过 |
| P0 已复现，待处理 | `syncVenueDocumentFromPlan` 只看传入脏块。令 B1 首席显式复用 B0 首席 ID，传对脏块也会返回重复 ID。后续 `validateVenueDocument` 能拒绝。空集快路只刷新元数据，漏报结构变化时可保留旧座 | 增量结果只用于已知来源的预览。发布前从 Plan 全量投影、校验和检查受保护位置。只校验增量结果无法发现未投影的修改或隐藏槽冲突 |
| P0 静态风险，待处理 | 会务 `apps/admin-web/src/venue/venue-sdk-three-engine.ts` 的 `buildSignature` 只列房间尺寸、数量、对象 ID、状态与部分位姿。对照 `meeting-sdk-bridge.ts`，同数换座、改尺寸、同数改空间要素可能不触发 `mount.update` | 3D 仍可引用旧几何，而视觉状态已按新 ID 发送。以几何修订和预览序号替换签名，加入同数替换测试。未断言生产已发生错座 |
| P0 已修复提交路径 | [编辑历史](../packages/venue-core/src/editor-history.ts) 浅快照共享嵌套引用。预热 B1 几何后同时移动 B0、原地标记 B1 首席 removed。原先只报 B0，缓存仍有 8 席，增量 16、全量 15。回调抛错还会残留位移 | 候选提交报告 B0 和 B1，缓存 7、两投影均 15。宿主 edit、snapshot/commit、调用 preview 后的提交核对独立快照。edit/preview 回调抛错恢复 Plan、区域索引和当前样式并发送 cancel。**帧内混合原地写入**仍可能被 preview 的浅比较漏报，预览应替换嵌套引用，不能用来持久化 |
| P0 已修复 | [命中](../packages/venue-renderer/src/viewer-space.ts) 将热区扩大到 24 世界单位后，相距 15 的两席点击第二席中心仍可能命中第一席，旧逻辑取遍历首项 | 扩大时比较中心距离，跨块、跨分片、线性和索引分支均测试。等距保留原有顺序，普通命中和站区层序保留。应用仍复核该位置是否可选 |
| P1 已修复 | [Session](../packages/venue-engine/src/session.ts) 对每个变动实体、部件和座位逐项 find 源实体。即便无锁层也扫描 | 已复用随结构更新的 ID 索引，无锁层直接跳过。目标层、撤销重做和策略检查保留。仍有实体数组及变座时座位数组浅拷贝 |
| P1 已修复 | [Worker](../packages/venue-seating/src/worker.ts) 在释放保护前调用 factory，抛错后并发为 1 时后续作业排队不出。获得槽位与派发之间可取消。公开包装类型只声明 poolSize | 槽位覆盖构造与销毁，派发前复查 signal。公开包装复用 WorkerSolverOptions，打包消费者直接编译 maxConcurrency/maxQueue。默认并发与队列仍无界，超时从派发阶段计 |
| P1 已修复 | [状态同步](../packages/venue-model/src/seat-state.ts) 首帧提前记录 applied，目标抛错后重试被吞。[对象编辑器](../packages/venue-renderer/src/objects.ts) 只向绘制传注册表，投影遗漏 defaultPickable | 投递完成后确认首帧。浏览器验证注册默认不可选、实体显式覆盖后仍可拖动。绘制 hook 在挂载时组合 |
| P1 部分修复 | [档位](../packages/venue-renderer/src/profiles.ts) 返回注册对象本身，修改返回值使原 limit 8 变 9。另有模块级 customProfiles、[错误字典](../packages/venue-geometry/src/errors.ts) 及覆盖式同名注册 | 候选返回独立解析结果。进程内同名写入仍互相影响。多租户优先传实例 config、独立 registry、显式 formatVenueError 字典 |
| P1 静态风险 | `checkStructure` 校验整数后 `identityError` 枚举槽位。Plan 导入未统一限制工作量。内置参数化重建限制 15,000 座，但零列大行数不能只看乘积。自定义 builder 在返回后才检查长度 | 分开限制输入、单块、整图、候选、纹理和队列。自定义代码由宿主信任和隔离。上一轮变更记录中的分配前保护不能外推到任意扩展 |
| P2 已定位 | [API 快照](../tests/api-surface.mjs) 锁定运行时与类型名称，签名变化仍可漏检。Vitest 运行通过也可存在失效 TS fixture，例如旧 Worker 请求使用函数 cost、空间测试使用未声明的 obstacle 类型、Viewer 模拟对象缺少必要字段 | 导出清单保留，补包外类型用例、负例和声明差异审查。已修正失效样例并把 [Vitest 严格类型检查](../tests/tsconfig.json) 纳入 typecheck。core 的 changeset 改为显式导出，内部辅助函数未新增为公开符号 |

## 2. 架构判断与保留项

| 维度 | 可复用基础 | 主要边界 |
|---|---|---|
| 包与依赖方向 | [Vite 构建边界](../packages/venue-engine/vite.config.ts) 约束框架、应用、纯计算与渲染依赖。engine 12 个入口，three / seating 各 1 个。Pixi 可选，Three 独立 | 公开快照合计 323 个值和 373 个类型导出位置，按名称分别去重 217 和 242。根、scene、profiles 多处重导出。应给每个能力指定首选入口，避免新建聚合包 |
| 模型与事务 | Plan 参数编辑、VenueDocument 展开几何、SceneSession 冻结快照和逆操作、VisualFeed 按 scope/revision 拒绝旧批次并要求断档重同步。IndexedDB checkpoints 保留两版 | Plan JSON 历史仍有序列化开销。SceneSession 的结构命令限制无座自定义对象，不能直接承担排块拓扑。宿主存储版本、视觉流版本和几何修订需要分开 |
| 交互和定制 | StateFactory、工具描述、交互 toolkit、x-*、createExtensions、EntityRegistry、主题与外置标签、3D 资源 hook 已存在 | 工具栏描述和处理器分开。扩展的版本验证、2D 拾取和 3D 资源没有统一生命周期。注册后更新绘制与已投影的拾取默认值可能不同步 |
| 渲染与资源 | Pixi 分片、空间索引、概览和行纹理预算、RAF 合并，Three 实例合批、lazyFloors、patch 和 overlayGroup | auto 在 Viewer 默认依次尝试 WebGL、Canvas。WebGPU 需指定。Plan 和对象编辑器仍直接请求 WebGL。ViewerRenderAdapter 只有类型，挂载路径没有工厂注入点。3D mount.update 先销毁旧实例再构造，异常恢复需验证 |
| 空间和寻路 | geometry、placement、space、assembly 与 routing 分层。后者按楼层建网格、缓存 A* 边，默认每层 maxCells 40,000 | 未标定图不能宣称米制结果。跨层连接、通行规则与结果合法性由宿主提供和复核。静态与动态障碍应分别计入缓存失效 |
| 求解与宿主 | seating 分离连座、规则、诊断、注册后端和 Worker，validatePreview 可复查候选 | candidateBlocks 减少传输，展开仍有内存成本，展开上限 500 万，不能据此证明万人宽候选域性能。会务当前规则候选只复用了部分统计与冲突函数 |
| 工程质量 | TypeScript strict、lint、体积、离线包及真实浏览器测试均有独立入口 | 大文件风险集中在 viewer.ts、objects.ts、interaction/editor.ts、session.ts 的生命周期与状态协调。按错误恢复和可独立测试的职责拆分。Vitest 覆盖排除了 index.ts，不能当作全部入口的覆盖率 |

## 3. 两个宿主的实际成本

| 调用点 | 已经接入 | 下一步由谁负责 |
|---|---|---|
| EasyEvents `apps/pc/src/editor.ts`、`scene.ts`、`App.vue` | Vue StateFactory、保存点、事件重绘、live-edit 事务均在用。restoreSeats 原地删除覆盖字段，能实际触发缓存问题 | SDK 保证提交差量和缓存一致。PC 改为不可变覆盖并用内置批量命令，继续持有图库、弹窗、保存失败与冲突 |
| EasyEvents `apps/server/src/routes/plans.ts`、`apps/pc/src/tickets/Buyer/useBuyerViewer.ts` | 服务器全量投影、修订锁、票种配额、已售／预留及站区容量检查。PC 试选用状态同步 | 用 diffVenueDocuments 并行核对几何影响。保留临时锁、价格、额度和事务校验。不能用 SDK diff 直接替代旧检查 |
| EasyEvents `apps/h5/src/map/pixi.ts`、`pages/Seats/useInventorySync.ts` | compact、12 px、SceneSync、选中标记和列表降级。库存事件常触发刷新，styles 变化仍转整张 Map | 事件缺少权威状态时合并刷新。只有连续且值完整的增量才走 patch。宿主负责补拉、购物车和可售校验 |
| Smart Seating `apps/admin-web/src/venue/{pixi-runtime,meeting-sdk-document,dispatch-object-edit}.ts` | 受控对象编辑、meeting.place、锁定与批量意图。snapshot 每次生成 meetingDocument，转换尾部还临时 createViewer(doc).destroy() | 宿主复用几何投影并传已有 geometryRevision，用 validateVenueDocument 做纯校验。仅选区和锁变化时 onProject 增量为 0。领域 session 保留提交权 |
| 同项目 `venue/venue-sdk-three-engine.ts`、`seating/SeatingCanvas2D.vue` | 3D 每次先投影，再判断是否更新并同步颜色。2D 拖过一个座位也遍历全部座位并 setSeatOverlays 清空重建 | 2D 状态、覆盖、选择分开，拖过只改前后两席。3D 先判断修订，再取几何，切文档后重放本版本状态 |
| Smart Seating `apps/h5-web/src/lib/venue-sdk-viewer.ts`、`components/H5SdkCanvas2D.vue`、`lib/venue-routing.ts` | 自有设备注册、覆盖与标记增量、导航。与管理端 pixi-equipment.ts 有同类设备绘制 | 两端可共享宿主设备定义与测试样本，按端各建实例。SDK 提供扩展和重放契约，保留宿主的设备名称、分配规则、人员可见范围 |

## 4. 性能与验证

Apple M4，Node 22.22.1，npm 10.9.4。单楼层每块 10 席，基线与候选交替在独立进程各跑 5 轮。每项预热 3 次后取 11 次中位数，表中为 5 轮中位数，单位 ms。全体平移的 session 已构建，计时不含创建、绘制和网络。颜色测试含 100 席修改与恢复，两次同步共用已准备好的输入。

| 实体 / 席位 | 整批 preview 基线 → 候选 | 宿主 edit 基线 → 候选 | 候选内置 nudge | 候选快照 diff / 直接 patch |
|---|---:|---:|---:|---:|
| 100 / 1,000 | 1.749 → 0.625 | 0.370 → 0.501 | 0.392 | 0.308 / 0.035 |
| 500 / 5,000 | 29.750 → 3.176 | 1.802 → 2.297 | 1.774 | 0.620 / 0.033 |
| 1,000 / 10,000 | 114.410 → 6.467 | 3.550 → 4.422 | 3.475 | 1.457 / 0.033 |

万席全体预览在此样本约快 17.7 倍，候选 5 轮为 5.753–6.737 ms，基线为 113.140–115.615 ms。**代价**是允许任意原地写入的宿主 edit 为保证提交正确性多花约 0.87 ms（25%）。这个样本没有全量 seatIds 和高比例覆盖，复杂图需要另测。内置 nudge 走浅比较。优先提供显式变更命令，避免在每次指针移动时调用 edit。状态 diff 仍扫描整图，直接 patch 的优势取决于宿主能否提供可信变动 ID。

万席的单块投影中位数从 0.222 增至 0.309 ms，直接 patch 加恢复从 0.017 增至 0.033 ms。候选单块投影各轮为 0.220–0.513 ms。这两条路径绝对耗时短，混合测试包含前序操作带来的进程状态影响。

追加独立长循环，每项单独启动进程，交换基线和候选顺序，共 5 对。预热计时次数的 20%，取各轮单次均值的中位数。探针末尾传 `projectOne`（1,000 次）或 `patch100AndRestore`（10,000 次）。单块投影 0.2274 → 0.2188 ms，100 席补丁加恢复 0.01667 → 0.01675 ms。每轮 GC 次数中位数分别为 79 → 78 与 26 → 26。独立测试未重现上述幅度的回退。原始数据中 heapDelta 是堆净变化，受回收时点影响，不能据此推算总分配量。

浏览器分开计量。EasyEvents 的 `node apps/h5/tests/bench.mjs` 在无头 Chrome 390×844、390×620 容器运行，规则排块每块 500 席，compact，单轮诊断。挂载含等待两帧，patch 是提交 100 席到下一 RAF，不能当 GPU 完成时间。多组测试共用浏览器，首组包含冷启动。

| 席位 | 投影 ms | 挂载 ms | 标记 P95 ms | 初始概览字节 |
|---|---:|---:|---:|---:|
| 500 | 1.8 | 75.4 | 17.6 | 0 |
| 2,000 | 1.4 | 28.3 | 17.4 | 1,228,800 |
| 10,000 | 4.2 | 28.3 | 17.5 | 2,309,688 |
| 30,000 | 11.0 | 39.6 | 17.6 | 1,921,024 |
| 60,000 | 17.1 | 68.0 | 17.4 | 974,848 |

20 次挂载销毁后剩余 canvas 为 0，仅能说明 DOM 回收。管理端 SDK 验证页 SwiftShader 1440×900 帧间隔 P95 16.7 ms。软件渲染和小样本交互不替代原生 GPU 性能资格。项目 `docs/planning/技术迭代路线.md` 的 PERF-GMIX-VENUE-200、PERF-B5、PERF-B10 状态保持原样。

### 复验范围

- SDK 基线 lint、format:check、verify、test:viewer-e2e 通过。候选 `npm run verify:release` 通过，脚本测试 23/23，Vitest 49 文件均通过 `tsc -p tests`，309 项运行通过，行覆盖率 50.83%，含离线安装、API 快照、三项浏览器脚本、文档和打包。入口传递 gzip 根 24,610 → 24,689 B，viewer 44,111 → 44,262 B，editor 54,747 → 54,979 B，未放宽预算。外部 peer 需另算。另跑 `npm run test:playground` 通过鼠标、撤销、移动点击、缩放和取消检查。
- 应用先核对锁定版本，再用 git archive 导出各自 HEAD，在临时目录复制其本地依赖，清空副本中对应 @itagan 包目录并解开候选 npm pack 产物。双宿主使用的三份压缩包与最终发布检查打出的包逐一核对，校验和一致。未改任一应用源码、锁文件或实际安装。会务副本需同时带上 contracts 与 docs/planning/venue-gates.json。
- EasyEvents 候选副本 `npm run verify` 通过，含类型、文档、五类场馆、数据和 HTTP 适配、契约、PC 编辑及票务回归、H5 模拟库存并发和 360/390/430 px Playwright。另执行上方 H5 性能脚本。
- Smart Seating 管理端 `check`、`test`（316）、`build`、`test:sites`（4）、`sdk:check` 通过，双画布 47 席、六类桌椅、错误恢复和受控编辑。H5 的 `check`、`test`（18）、`build`、`node tests/sdk-canvas.mjs`、`node tests/view-mode.mjs` 通过。
- 未覆盖生产后端、真实订单、真人名单、真实手机、原生 GPU 长时间稳定性和实际万人排座。打包出现部分大于 500 kB 的 chunk 提示，需区分宿主 UI、渲染依赖和 SDK 自身。
