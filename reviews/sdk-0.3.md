# 0.3.0-local.0 第二轮 SDK 重构与验证

本轮继续使用 SDK 的 `feat/sdk-next` 和两个临时应用的 `test/sdk-local-02` 分支。包版本均为 0.3.0-local.0。应用位于父目录 `.sdk-local/`，安装仅发生在临时工作树，未发布，未修改原应用的依赖。

## 本轮的公共接口

| 模块 | 用途 | 关键边界 |
|---|---|---|
| `/scene` | 不可变快照、批量位姿命令、预览、历史、单调版本状态流 | 以 documentId 和 geometryRevision 为准，显示名称、座号和实例下标不参与身份判断 |
| `/viewer` | 按层空间查询，可见分块绘制，标签和样式扩展，onPaint 诊断 | 只拆分 rows 的绘制投影，原始命中、轮廓与座位顺序不变。总览仍使用整层纹理 |
| `/core` | Plan 历史以完整栈顶和前后缀差量保存 | 80 步及字符串预算，删除最旧项不破坏恢复链。编辑前后仍有 JSON 序列化开销 |
| `/seating` | 人席分配、桌组约束、优先名单、Worker 客户端和执行入口 | 同一时刻只给一个请求分配一个独占 Worker。超时、取消及异常均释放。宿主决定并发上限 |
| `@itagan/venue-three` | 默认座椅与圆桌模型、外部实例化模型与材质、可见标签投影、稳定拾取 | 使用同一空间快照，宿主提供相机、交互和渲染循环。SDK 释放内建几何，外部 assets 由持有方释放 |

### 场景编辑与投影

```ts
import { createSceneSession, sceneSnapshot, createExtensions } from "@itagan/venue-engine/scene"

const extensions = createExtensions([{
  key: "host",
  validate: doc => checkBounds(doc),
  label: seat => seat.seatLabel,
  style: (_, state) => state.flags === 1 ? { color: "#047857" } : {}
}])
const session = createSceneSession(sceneSnapshot(input, revision), {
  locked: id => lockedIds.has(id),
  validate: extensions.validate
})
const cmd = {
  documentId: input.id, baseRevision: revision,
  edits: [{ entityId, position: { x: 2, y: 0, z: 1 }, rotation: 90 }]
}
const draft = session.preview(cmd)
const accepted = session.commit(cmd)
const restored = session.undo(accepted.geometryRevision)
```

输入应为可克隆的普通文档。位姿是绝对米制坐标和顺时针角度。编辑时移动实体及所属席位、轮廓，历史仅保存被修改对象的引用，快照仍需复制实体和座位数组。撤销、重做重验锁定与规则，并生成新修订。调用方使用同一份 draft 或 accepted.document 更新不同渲染器。预览只用于临时展示。跨客户端持久化还需服务端校验、幂等和授权。

将 extensions 作为 createPixiViewer 或 createThreeVenue 的第二个参数即可复用校验、样式与标签。扩展由宿主调用 dispose，逆序释放，即使一个清理回调失败也继续清理其他扩展。三维模型使用居中单位几何，按 assetKey 和空间分块批量实例化。labels(camera,width,height,limit) 返回按视锥和屏幕格筛选的可见候选，宿主负责文字绘制和遮挡处理。

### 实时变更

```ts
const feed = createVisualFeed(scope, viewer)
feed.push({scope,revision:12,changes:initialEntries}, true)
const status = feed.push({scope,revision:13,changes:deltaEntries})
```

scope 应同时包含文档、几何版本与场次。首包使用全量快照，增量必须连续。stale 表示迟到或重复，resync 需要重新读取不低于缺口最高版本的全量数据。切换场次或几何版本时新建 feed。视觉状态不会自动获得售票或分座权限。

### 排座策略与线程

```ts
// solver.worker.ts
import { solveWorkerJob } from "@itagan/venue-engine/seating"
self.onmessage = async event => self.postMessage(await solveWorkerJob(event.data))

// 宿主入口
import { createWorkerSolver, validatePreview } from "@itagan/venue-engine/seating"
const solve = createWorkerSolver(() =>
  new Worker(new URL("./solver.worker.ts", import.meta.url), {type:"module"}))
const result = await solve({
  ...request,
  priority: ["p1"],
  rules: {
    tableBySeat: { s1:"A", s2:"A", s3:"B" },
    pairs: [
      {left:"p1",right:"p2",kind:"together"},
      {left:"p1",right:"p3",kind:"apart"}
    ]
  }
}, {signal,timeoutMs:5000})
validatePreview(latestRequest,result)
```

候选为显式允许的人席组合，禁用席和不合资格人员应先剔除。优化顺序为最大已排人数、最大优先名单已排人数、最低总成本。同桌与分桌仅在两人均分配时检查。求解器先解无耦合的最小费用最大流，再根据违反的桌组关系缩小候选集并剪枝。复杂耦合在最坏情况下呈指数增长。TimeoutError 不代表无可行分配，未排原因也不构成全局不可行证明。完整名单、几何、分配和规则版本须绑定到 request.revision，提交前用最新请求重验。

## 复验命令

```sh
npm run verify
VENUE_STRESS=1 node tests/sdk-pack.mjs
node tests/architecture-probe.mjs
bash tests/refresh-local.sh
(cd ../.sdk-local/easy-events && npm run typecheck && npm run test:core && npm run test:scenarios && npm run test:http && npm run test:contract && npm run test:h5 && npm run test:pc)
(cd ../.sdk-local/easy-events/apps/h5 && node tests/bench.mjs)
(cd ../.sdk-local/smart-seating-platform/apps/admin-web && npm run check && npm test && npm run build && npm run test:sites && npm run build:pixi && npm run sdk:check)
```

刷新脚本只适用于本轮已建立的两个验证工作树。宿主重装依赖后需再次刷新本地包。版本号相同时如需重新启动开发服务器，应清除 Vite 预打包缓存或携带 --force。

## 本地验收与结论

在 macOS arm64、Node 22.22.1、Chrome 合成场图上验证。数字均为本机样本。详细数值见[采样记录](sdk-0.3-metrics.json)。

| 测项 | 结果与解释 |
|---|---|
| SDK | npm run verify 通过。含 60 组基础排座和 40 组同桌、分桌、优先级及容量不足的穷举对照，历史恢复、锁定回滚、状态跳号、浏览器 Worker 取消、离线装包与 WebGL 绘制 |
| 五万席单看台 | 640×480 画布，配置最多 128 席一块。单席更新只重画 17 席，焦点处命中同一个 seatId。30 秒平移共 1,801 帧，300 批每批 100 席，交替更新集中和分散位置。帧间隔 p95 为 20.7 ms，含更新帧 p95 为 21.5 ms，最长 29.8 ms。持续负载尚未稳定达到 20 ms 目标 |
| 演出 H5 | 390×844 无头 Chrome，6 万席分块场图投影 17.3 ms、挂载 78.3 ms、100 席更新至下一次 RAF 14.4 ms。20 次挂载销毁后无残留画布。未测物理屏幕呈现时间与显存回收 |
| 会议 | 53 文件 299 项测试通过。管理端类型、普通及 Pixi 构建、Sites、sdk:check 通过。1440×900 软件渲染，万人场景加载 409 ms，55.4 FPS，帧间隔 p95 为 16.8 ms，编辑确认样本 119 ms |
| 排座 | 每人三个候选且最低代价席位互不冲突时，1 万人耗时 23.65 ms。1,000 人两两竞争同一首选时耗时 95.01 ms，总成本 500。未据此推断万人密集同桌规则性能 |
| 体积 | 单方法 Vite 消费样本 gzip，seatId 126 B、createViewer 1,729 B、createPixiViewer 13,177 B。PixiJS 外部提供，未计入下载体积 |

**绘制调优过程。** 首次用视口边缘做分块缓存键导致频繁重建，短测平移 p95 达 287.8 ms。最终限制每块的座位数量和跨度，用网格先裁可见块，移出视口的块释放节点，并为高密度数字席号使用 BitmapText。调整前一次 30 秒运行最长帧 382.9 ms，调整后该次最长帧 29.8 ms。两轮的后台负载和批次调度不同，不能把全部差值归因于字形缓存。

**两端接入范围。** Easy Events 的连座调用、H5 分块和选择标识仅在临时工作树生效。typecheck、core、scenarios、HTTP、contract、H5、PC 专项通过。H5 自动化覆盖 360、390、430 像素，内置浏览器另走 demo-b 的 105 看台模拟两连座，A 排 10、11 座共 2,360 元。模拟冲突后确认按钮禁用，一键移除后只保留 11 座、1,180 元。未触发真实交易。test:docs 的 README 旧路径和 test:data 的 App.vue 存储边界仍失败，与第一轮未修改应用的基线一致。

会议验证入口使用 `?allocation` 启动独立 Worker，为 3 个匿名样本按同桌、分桌和优先级试排，断言预览后 47 席画布仍可用。另用同一份快照和位姿命令核对 2D/3D 座位坐标、锁定回滚与撤销。程序化椅子、圆桌与外部资产注册已验证，未建设完整三维拖拽编辑器。

**下一轮重点。** 先在移动真机和目标桌面设备重复持续负载采样，跟踪堆和 GPU 内存。然后针对高冲突桌组增加候选剪枝和独立服务端求解，补齐跨用户锁定、修订、权限及发布事务。三维继续验证遮挡、异形轮廓和组件级交互。当前不会对真实系统写入或自动发包。
