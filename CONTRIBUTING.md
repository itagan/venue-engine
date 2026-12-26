# 开发流程约定

## 分支

- 为保持 `main` 可发布，合并前必须通过 `npm run verify`（源码与 Vitest 用例类型检查、单测、打包、预算）。其中 `tsc -p tests` 检查测试代码。lint 和格式检查单独运行，完整发布检查使用 `npm run verify:release`。
- 每个独立主题一条分支，命名：`feat/*`、`fix/*`、`refactor/*`、`docs/*`、`chore/*`、`release/*`。
- **主题无关时，先把当前分支合并到 `main`，再从最新 `main` 切新分支**，不要在同一分支上堆叠无关改动。
- 同一主题的连续步骤（例如同一文件的分步拆分）可留在同一分支，但每步独立提交。
- 合并使用 `--no-ff`，保留分支历史。

## 提交

- 提交信息：`type(scope): 说明`，例如 `refactor(interaction): split pointer move handler`。
- 格式化、重构、行为变更分开提交；全量格式化提交需登记到 `.git-blame-ignore-revs`。
- 纯重构不得改变行为：同一提交内测试不应需要修改。

## 提交前检查

```bash
npm run lint
npm run format:check
npm run verify
npm run test:viewer-e2e   # 涉及渲染或交互时
```

## 发布

- 预发布版本（`-alpha`/`-beta`/`-rc`）必须带 `--tag`，不得占用 `latest`。
- 版本号变更单独走 `release/<version>` 分支；本机发布后不要再推同名 `v*` 标签。
- 详见 README「发布」一节。

## 推送

- 合并到 `main` 后再推送；未经确认不使用 `--force`。
