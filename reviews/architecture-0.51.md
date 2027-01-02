# 0.51.0 开发复核与后续验收

基线为已发布的 0.50.0（cfd6c31）。分支 feat/0.51-editor 继承 7deca1f，建议跳过独立的 0.50.1 发版。两宿主仍用 0.50.0，本次增加公开命令、编辑状态和持久字段，统一在小版本中做迁移与验收。开发包保留原版本号。

## 实施顺序与依据

1. **复用与所有权（REQ-031 至 035）**。继承 ccaecad、1e78541、9eecbac。Smart Seating 在 Three 挂载层更新相机和标记，公开标签查询与切层可避免宿主重建场景。EasyEvents 已用 boundaryStyle 和 projectFloorOverview，补独立描边，保留业务过滤与 SVG 排版。fitFanArc 在改变草稿前检查座距。保留 Vue 响应式引用，新增写入走命令，公开声明基线覆盖新增契约。
2. **依赖与预算（REQ-036）**。23247fc 将增量文档投影从编辑器依赖中分离，ff1bba9 调整压缩。Editor 阶段测量从 62,591 B 降至 61,966 B，加入功能后最终 62,579 B，上限 62,615 B。下批先分析入口依赖和可独立加载的功能，避免继续依赖压缩参数。Geometry 6,741 B。预算保持原值。
3. **几何锁（REQ-038）**。1ce7187 统一交互、历史、命令和跨楼层保护，关联锁按组推导。菜单、快捷键和权限留给宿主。旧 SDK 不保证遵守锁，直接改实时 Plan 仍绕过编辑入口。后续优先替换真实宿主中的直接几何写入。
4. **身份校验（REQ-036）**。f2deed8 保留槽位上限、隐藏席和对象冲突检查。唯一命名空间下省去默认 ID 构造，出现重复命名空间或可能碰撞的斜杠 ID 时完整扫描。未缓存可变 Plan 的校验结果。
5. **高倍短座号（BUG-002）**。04b0087 限定 ASCII 字符及混合串长度以约束图集。两种 Viewer 配置在 Chrome 8 倍聚焦核对 2-2 的 BitmapText 路径、中文回退和表面预算。独立画布统计不含图集显存。中文、长文本和混合排号仍需单独评估。

## 验证记录

e4dcfb0 的 npm run verify:release 通过，含 29 组脚本、77 文件 572 项 Vitest、覆盖率门禁、离线包、浏览器、单轮默认场景、文档构建及打包。另通过 Webpack 5 + Vue 2.7、投影与入口预算。三包 SHA-1 与隔离宿主使用的包一致。

Apple M4，Node 22.22.1，运行 `node scripts/editor-cost.mjs --all`，1000 块各 100 席，两次预热后 11 次中位数，单位 ms。自定义样本每块仅首席映射无斜杠 ID。独立校验与命令分别计时。

| 操作 | 7deca1f | e4dcfb0 |
| --- | ---: | ---: |
| 自定义 ID，移动单块 | 33.358 | 7.402 |
| 自定义 ID，独立校验 | 26.640 | 4.237 |
| 默认 ID，移动单块 | 2.984 | 3.236 |
| 默认 ID，独立校验 | 0.097 | 0.099 |

默认 ID 移动本轮增加 0.252 ms，需多轮交替采样判断变化。数据只覆盖本机编辑核心，不能外推到移动端恢复或全量自定义 ID。

## 联合验收与排期

- EasyEvents 0b95215 的类型、核心、场景和 PC/H5 构建通过。用 PC 的 Vue ref/computed 模式额外验证混选移动、撤销重做和 JSON 回读。升级时在快捷键和右键菜单接 selectAll 与锁命令，复查真实草稿往返和跨版本编辑。
- Smart Seating 966ccb0 的管理端 346 项、站点 4 项、H5 30 项及两端检查和构建通过。接入挂载标签后复查相机运动、分层和区域开关，真机以原图同倍率对照座号和 GPU 压力。以上均为隔离副本，未更改应用仓库。
- REQ-029 单独设计开放线类型、旧读端门控、线段拾取、端点事务。现有闭环包含填充、孔洞与面积语义，放宽最少点数会误闭合。REQ-030 待真实弧排轮廓样本，尺寸框不足以恢复弧线。
- REQ-025、027 保留中文排号及超大标题纹理限制，待真机有显存和停稳数据后决策。REQ-008、014、018、BUG-001 与 EasyEvents 两项移动端记录仍缺设备证据。REQ-009 在隔离数据库验证并发，SDK 不承担宿主保存策略。

## 第二轮硬化（feat/0.51-hardening）

基于 `main@3a9efb4`（三包元数据保持 `0.50.0`），分 5 个主题提交推进依赖解耦、锁可靠性、受控命令、BUG-005 与稀疏 ID 校验性能：

1. **`a96ddfb` 依赖解耦与构建边界**：将仅 Viewer 使用的增量修补拆分为 `overview-patch.ts`，并在 `vite.config.ts` 增加 `BOUNDARY_RULES` 禁止 `editor`/`objects` 引用 `upload.ts` 与 `overview-patch.ts`；精简 `alignment.ts`。
2. **`916d32a` 几何锁可靠性（REQ-038）**：`assertLocks` 拒绝挂载到锁定边界，`editor-history` 将锁检查提前至 `synchronizeFills` 之前；修复 `editable()` 选席判断、`moveArea()` 跳过锁定块并保留未锁定关联组移动、扇区手柄与拆合排锁校验；新增 `isLocked` / `isBlockLocked` / `selectAll`。保留既有 `interaction.cancel()` 契约测试行为。
3. **`291e4be` 受控命令与只读快照（REQ-031～035）**：新增 `op: "block"` 命令与扩展 `op: "rows"` 参数校验；新增深冻结 `getBlock(blockId)` 与 `VenueEditor.pickTarget(event)`；将 `model`/`engine`/`renderer`/`three` 的只读文档参数统一放宽为 `VenueDocumentView`（并在 `/viewer`、`/profiles` 再导出），同步契约与公共导出基线。
4. **`687e5c1` 同尺寸选中态与快路径保留（BUG-005）**：新增 `ViewerTheme.seat.selection`（`"outline"` 默认 / `"fill"` / `"inset"`），支持旋转圆角对勾；收窄 `layer.ts` `splitNumbers` 与 `viewer-draw.ts` `prepareDigits` 条件，使 `"fill"`/`"inset"` 及仅传入 `drawSelection` 钩子的场景继续保留原生 `rowRaster` 快路径；在 `viewer-camera.ts`、`viewer-overlays.ts`、`overview-patch.ts` 去重以保持 `./viewer` 预算达标。Chrome E2E（`tests/viewer-customize-e2e.mjs`）实测：`outline` 外包盒 `60×60 → 72×72`，`fill` `60×60 → 60×60`（`mixed`，`rowRasterChunks: 3`），`inset` `60×60 → 60×60`，仅 `drawSelection` 钩子 `mixed`（`rowRasterChunks: 3`）。
5. **`71883c2` 稀疏自定义 `seatIds` 直接键校验（REQ-036）**：在 `disjoint` 快路径下仅按 `Object.getOwnPropertyNames(b.seatIds)` 遍历自有键（保留非枚举键检测，非普通原型回退完整扫描），校验规范 `r-c` 格式、范围与斜杠碰撞回退。

### 包体变化（gzip 字节，`tests/budgets.mjs`，预算未上调）

| 入口 | `3a9efb4` | `71883c2` | 变化 | 上限 | 剩余 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `./editor` | 62,579 | 62,009 | −570 | 62,615 | 606 |
| `./objects` | 50,256 | 48,475 | −1,781 | 51,284 | 2,809 |
| `./viewer` | 51,080 | 51,538 | +458 | 51,545 | 7 |
| `./profiles` | 59,810 | 60,269 | +459 | 60,729 | 460 |
| `./geometry` | 6,741 | 6,736 | −5 | 6,806 | 70 |
| `./core` | — | 50,390 | — | — | — |

说明：第 1 步拆出 `overview-patch.ts` 后 `./editor` 曾降至 `60,529 B`（−2,050 B），为第 3 步新增命令与 `getBlock` 留出空间，代价是 `./viewer` 跨分块 gzip 上升约 238 B，第 4 步通过 `viewer-camera.ts`/`viewer-overlays.ts` 去重保持在上限内（余 7 B）。

### 稀疏自定义 ID 交替基准（3 组交替 × 11 次中位数，ms）

Apple M4，Node 22.22.1，对比已重新构建的 `3a9efb4` 与 `71883c2`（`node scripts/editor-cost.mjs --all`）：

| 场景 | 指标 | `3a9efb4` | `feat/0.51-hardening` | 变化 |
| --- | --- | ---: | ---: | ---: |
| `custom 100000` | `execute` | 7.483 | 3.344 | −55.3% |
| `custom 100000` | `identity` | 4.356 | 0.212 | −95.1% |
| `custom 10000` | `execute` | 0.818 | 0.487 | −40.5% |
| `custom 10000` | `identity` | 0.410 | 0.074 | −82.0% |
| `auto 100000` | `execute` | 3.185 | 3.100 | −2.7% |
| `auto 100000` | `identity` | 0.100 | 0.097 | −3.0% |
| `auto 10000` | `execute` | 0.537 | 0.556 | +3.5%（噪声内） |
| `auto 10000` | `identity` | 0.056 | 0.049 | −12.5% |

### 遗留与后续排期

- `REQ-025`、`REQ-027`、`REQ-029`、`REQ-030` 维持延后/单独设计状态。
- `REQ-039` ②（`boundaryStyle.strokeColor` / `strokeAlpha`）已由 `1e78541` 支持；`REQ-039` ①③（无底框文字、圆形舞台）、`REQ-040`（矩形桌仅长边排座）、`REQ-041`（`Block.showRowLabels` 透传）保持 `待 SDK 评估`，留待后续批次。
- 移动真机、微信 WebView、宿主新 UI 接入及隔离 MySQL 并发仍待对应环境验收。

## 联调反馈与 `BUG-006` 修复

双应用基于 `0.51-dev/a466622` 完成定向隔离验收，均给出**不阻断 `0.51.0` 定版**结论：
- **Smart Seating**（`2e28c4a`）：`admin-web`（66/66 文件、346 项、`test:sites` 4/4）与 `h5-web`（9/9 文件、32 项）通过；`REQ-037`/`REQ-021`（Three 挂载 `labels(40, "feature")` 与 `switchFloor`）与 `BUG-002`（`4×/8×` 高倍短座号 `2-2`/`A1`/`VIP-1`）桌面 Chromium 验收通过；新诉求 `REQ-042` 顺延至 `0.52.0`。
- **EasyEvents**（`40ba410`）：全量基础回归、`BUG-005`（`demo-arena` 4 组组合均保持 `mixed` / `rowRasterChunks: 28`）与 `REQ-031～038` 通过；同意 `REQ-039` ①③、`REQ-040`、`REQ-041` 顺延至 `0.52.0`；报出边缘缺陷 **`BUG-006`**。

**`BUG-006` 修复**：`packages/venue-placement/src/placement.ts` 的 `synchronizeFills` 改为仅在边界或关联排发生位移或重排时才写回 `grid` 位姿（`if (bMoved || gMoved || reshaped)`），且仅在 `!grid.locked` 时清理悬空 `boundaryId`。不影响 `./viewer` 预算（保持 `51,538 B`），回归测试见 `tests/vitest/block-lock.test.ts`。
