# SDK 0.30.0 定版检查

本版冻结在 RC.3 的运行时代码（1af30c8）。三包版本与精确 peer 依赖统一为 0.30.0。保留 14 个入口及原预算门槛。安装方式见[入门指南](../docs/guide/getting-started.md)，升级风险见[迁移说明](../docs/guide/migration.md)。

## 应用反馈

应用侧反馈安装测试未发现阻塞问题。SDK 侧只读核对了以下提交、安装版本和锁文件中的完整性值。7 处均匹配 RC.3 的 manifest.json。本轮未代替应用团队执行数据库、真机和业务端到端测试。

| 仓库 | 受测提交 | 已核对的包 |
|---|---|---|
| EasyEvents | 2f104e5 | 根工作区 engine、seating |
| Smart Seating Platform | dcde177 | 管理端 engine、seating、three，H5 engine、three |

应用仍指向候选包。npm 发布后各宿主需一次性切换所有已使用的同版本包，更新锁文件并在干净环境复验。遇到异常需保留原始输入与旧锁文件，避免旧客户端覆盖新草稿。

## SDK 复核

- 执行 `npm run verify:release`，23 组脚本与 327 项 Vitest 测试通过，行覆盖率 52.49%。另执行 `npm run test:playground`。保留两处 no-console 警告与示例构建大分块提示。
- 使用 `npm run pack:all -- --out ../.sdk-local/0.30.0`。逐包核对 SHA-512 和解包内容，预期仅 package.json 中的版本与精确 peer 约束变化。将 [RC.2 反例脚本](sdk-0.30-rc2-check.mjs) 复制到独立安装目录执行，避免误用工作区依赖。
- [RC.1 高密度与双宿主实测](sdk-0.30-rc-validation.md) 和 [RC.2 评审](sdk-0.30-rc2-readiness.md) 为历史记录。RC.3 已修复跨分支投影、视觉流重入、状态值别名和回调接收者问题。精确核对块输入增加了计算和快照存储成本。万席投影样例保留 999 个实体和 9,990 个席位。
- 不承诺真机长期内存稳定、任意 GPU 十万席稳定 60 FPS 或真实万人竞争分配性能。版本定版与公开分发分开，npm 发布结果以注册表三包版本与完整性核对为准。
