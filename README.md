# venue-engine

独立维护的场馆空间模型、几何、布局、交互与 PixiJS 渲染引擎仓库，对外以单包 `@itagan/venue-engine` 发布。

- **文档站点**：https://itagan.github.io/venue-engine/
- **在线 Playground**：https://itagan.github.io/venue-engine/playground/

## 目录结构

- `packages/venue-engine`：对外发布的聚合包，构建产出 7 个 ESM 入口与 `.d.ts` 类型声明。
  - `.`：纯数据模型、校验与无界面 Viewer（无 DOM、无 PixiJS）
  - `./geometry`：纯数学计算、旋转换算、视口裁剪与空间索引
  - `./layout`：座位生成、排块拆分/合并、看台与边界填充
  - `./interaction`：手势状态机、框选、对齐与吸附参考线
  - `./viewer`：基于 PixiJS 的只读查看器
  - `./objects`：无状态受控对象编辑器（推荐新业务与多端协作使用）
  - `./editor`：有状态离线编辑器
- `packages/venue-geometry`、`venue-placement`、`venue-interaction`、`venue-model`、`venue-core`、`venue-renderer`：内部 workspace 模块，不单独发布。
- `tests/`：单元回归与 `npm pack` 离线安装/浏览器挂载验证。
- `docs/`：`sdk.md`、`model.md`。

## 本地开发与验证

```bash
npm install
npm run verify      # 构建 SDK + tsc 类型检查 + 单元测试 + npm pack 离线安装与浏览器验证
```

单独运行：

```bash
npm run build       # 构建 packages/venue-engine/dist
npm run typecheck   # 构建 + packages 目录严格类型检查
npm run test:unit   # 运行纯 Node 单元测试
npm run test:pack   # 打包并在临时目录离线安装验证 exports、TS 与 Chrome 挂载
npm run pack:sdk    # 生成本地 .tgz 包，便于联调验证
```

## 依赖约定

- 唯一的外部可选运行期依赖：`pixi.js >=8.14.0 <9`（`optional peerDependencies`），同时兼容 `easy-events`（`^8.22.0`）与 `smart-seating-platform`（`^8.14.0`）。
- 构建时会校验边界：禁止引入业务应用代码或 UI 框架（Vue / React / Element Plus / Vant）；纯入口禁止引入 `pixi.js` 与渲染器。

## 发布到 npm / GitHub Packages

1. 在 GitHub 创建独立仓库并绑定 remote：
   ```bash
   git remote add origin <your-repo-url>
   git push -u origin main
   ```
2. 发布前确认 `packages/venue-engine/package.json` 中的：
   - `name`（最终 scope 与包名）
   - `version`
   - `publishConfig`（若发布到 GitHub Packages 或私有源，请修改 `registry` 与 `access`）
   - `license`、`repository` 字段
3. 执行发包前门禁并发布：
   ```bash
   npm run verify
   npm publish -w @itagan/venue-engine
   ```

## 自动发包（GitHub Actions）

已配置 `.github/workflows/publish.yml`。只需在 GitHub 仓库 **Settings → Secrets and variables → Actions** 添加名为 `NPM_TOKEN` 的 npm Automation / Granular Access Token（需有 `@itagan/venue-engine` 发布权限）。

发版流程：

```bash
# 1. 更新 packages/venue-engine/package.json 的 version（例如 0.1.0-alpha.1 或 0.1.0）
# 2. 提交并打 tag 推送（tag 必须与 version 一致）
git tag v0.1.0-alpha.1
git push origin main --tags
```

- 含 `-alpha.` / `-beta.` / `-rc.` 的版本会自动发布到对应的 dist-tag（`alpha` / `beta` / `rc`），正式版发布到 `latest`。
- 发布前会自动运行 `typecheck`、`test:unit`、`test:pack` 全部门禁，并附带 `--provenance` 来源证明。
