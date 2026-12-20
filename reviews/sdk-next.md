# 0.2.0-local.0 迭代与联调

当前 SDK 位于 `feat/sdk-next`，未发布。临时应用工作树在 SDK 同级的 `.sdk-local/easy-events` 和 `.sdk-local/smart-seating-platform`，各自使用 `test/sdk-local-02` 分支。原应用的依赖、主分支和锁文件保持原状。两个 tgz 位于 `.sdk-local/`，只解包到验证工作树的 node_modules。重新安装宿主依赖会恢复线上版本。

## 升级内容与使用方式

| 阶段 | 已落地 | 使用约束 |
|---|---|---|
| I0 | 站区按楼层网格初筛，世界轮廓和圆到边距离复判，输出 seatIds。空间查询裁剪、非有限坐标拒绝。颜色、透明度和状态清除 | 自建站区需提供正整数 capacity。parseVenueDocument 首个错误返回 code、path、severity 和可用的标识。alpha 控制填充，标注与选择仍独立 |
| I1 | `/scene` 运行时不带布局、UI、Pixi 或 Three。独立场景类型、快照与按实例组合的规则、样式、标签 | 发布时传普通可克隆数据。保留原编辑源。删除已引用席位前检查 orphaned。扩展由宿主调用和释放 |
| I2 | 只改选择或锁定时跳过几何投影。单席变更定位私有投影，保留命中索引。状态批次取各 ID 最终值。历史按步数和字符串大小限额 | geometryRevision 同值必须代表同一图形、标签和比例。Pixi 绘制仍会重画脏块。撤销仍序列化快照，每栈最多 80 步、约 32 MiB UTF-16 载荷，至少保留最新一步 |
| I3 | `/seating` 连座滑窗、精确及包含查座、锁定和代价分配。无竞争最低代价走直接路径，其余用残量图最小费用最大流 | 候选必须显式提供，锁定也要有合法候选。超时和取消拒绝 Promise。人员间耦合、独立服务、权限和原子写入由宿主负责 |
| I4 | `@itagan/venue-three` 使用 Three peer，楼层与空间分块实例化、组合桌面、拾取、焦点、颜色更新和释放 | 只读简化盒体代理，未实现真实模型、精确异形轮廓、3D 标签、透明度或编辑。宿主负责渲染循环、上下文恢复及 2D 回退 |

### 接入示例

```ts
import { sceneSnapshot, compareSeats, createExtensions } from "@itagan/venue-engine/scene"
import { createPixiViewer } from "@itagan/venue-engine/viewer"
import { createLookup, solveAllocation, validatePreview } from "@itagan/venue-engine/seating"

const current = sceneSnapshot(documentData, revision)
const changes = compareSeats(previous, current, referencedSeatIds)
if (changes.orphaned.length) throw new Error("须先迁移被引用的席位")
const extensions = createExtensions([{
  key: "availability",
  style: (_, state) => (state.flags ?? 0) & 1 ? { alpha: 0.4 } : {}
}])
const view = createPixiViewer(current.document, { style: extensions.style })
await view.mount(host)
const index = createLookup(current.document.seats, s => [s.seatLabel, s.rowLabel])
const matches = index.exact("０１")
if (matches.length === 1) view.focusSeat(matches[0].id)
// 卸载时调用 view.destroy() 与 extensions.dispose()

const request = {
  revision: JSON.stringify([geometryRevision, rosterRevision, rulesRevision, assignmentRevision]),
  people: ["p1"], seats: ["s1", "s2"],
  candidates: [{ personId: "p1", seatId: "s1", cost: 1 }]
}
const preview = await solveAllocation(request, { signal, timeoutMs: 2000 })
validatePreview(latestRequest, preview) // 使用当前修订，服务端提交前仍需重验

const { createThreeVenue } = await import("@itagan/venue-three")
const adapter = createThreeVenue(current.document)
scene.add(adapter.group)
adapter.switchFloor(current.document.floors[0].id)
const hit = adapter.pick(raycaster)
if (hit?.seatId) view.focusSeat(hit.seatId)
// 退出三维时调用 adapter.dispose()
```

## 本地验证

在 SDK 根目录执行以下命令。刷新脚本仅适用于上述已建好的临时工作树，校验分支和路径，保留上次安装。首次克隆需先安装工作区依赖并构建。

```sh
npm run verify
node tests/architecture-probe.mjs
bash tests/refresh-local.sh
(cd ../.sdk-local/easy-events && npm run typecheck && npm run test:core && npm run test:scenarios && npm run test:http && npm run test:contract && npm run test:h5 && npm run test:pc)
(cd ../.sdk-local/smart-seating-platform/apps/admin-web && npm run check && npm test && npm run build && npm run test:sites && npm run sdk:check)
```

- SDK 验证包含 60 组稀疏排座图与穷举比较、20 组旋转矩形与局部距离算法比较、跨层拾取、状态清除、选择不重投影、独立包离线安装、浏览器 Pixi 和 Three WebGL 绘制。
- Easy Events 临时改动位于 `apps/scenarios/performance.ts`。保留场次相邻与可选判定，调用 SDK 滑窗。核心、五类场地 1–8 人推荐、HTTP、契约、PC 编辑和票务、H5 360/390/430 像素端到端通过。原仓库和临时工作树均在 test:docs 的 README 旧路径及 test:data 的 App.vue 直接访问 localStorage 处失败。未跳过断言或改变业务数据边界，完整 verify 仍为失败。
- 会议端临时改动为 `src/seating/seat-lookup.ts`、`sdk-validation/src/production-pixi.ts` 和 `tests/sdk-local.test.ts`。53 个测试文件、298 项通过，涵盖 47 席同源身份、查座、预览隔离与三维坐标。浏览器验证覆盖六类桌椅、双向选择、错误恢复、会场编辑和万人场景。使用合成数据和软件渲染，未接真实求解服务。
- Node v22.22.1、darwin arm64 单次采样。1/5/10 万席无界面 Viewer 九次中位数 2.002/11.228/20.872 ms。1 万人每人三个候选且各自最优席位互不冲突的预览约 12.69 ms。此结果不能外推到密集冲突或多人组合约束。
- 浏览器回归使用仓库 Playwright 脚本。会议截图、万人场景指标位于临时管理端 `test-results/sdk-*.png` 和 `test-results/sdk-10000.json`。未验证真实移动设备、生产并发、五万席浏览器帧率和长时间显存占用。

## 后续验收顺序

1. 在两端加入真实脱敏场图，围绕几何修订、已售席位迁移和失效分配建立服务端事务回归。先治理 Easy Events 两项既有门禁。
2. 按真实脏块大小决定是否继续拆分绘制批次。补跨块状态洪峰、快照内存和多轮挂载基线，再决定逆命令历史与 Worker 的优先级。
3. 在会议独立求解服务接入同桌、互斥与区域限制，校验不可行和超时原因。3D 在简化代理基础上继续实现资产注册、材质、标签和视图回退。
