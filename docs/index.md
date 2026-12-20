---
layout: home

hero:
  name: "@itagan/venue-engine"
  text: 通用场馆空间引擎
  tagline: 0.8.0-local.0 基线梳理（0.11.0-local.0 本地开发中）· 场馆建模、二维与三维协同编辑、选座及智能排座
  actions:
    - theme: brand
      text: 快速入门
      link: /guide/getting-started
    - theme: alt
      text: 整体架构
      link: /guide/architecture
    - theme: alt
      text: API 手册
      link: /guide/api
    - theme: alt
      text: CHANGELOG
      link: /changelog

features:
  - title: 框架无关与边界隔离
    details: 零 Vue / React / UI 框架依赖。根入口与 geometry / layout / interaction / core / scene / seating 均可在 Node.js 22 直接运行。
  - title: 统一空间快照（VenueDocument）
    details: 采用米制世界坐标（XZ 平面、Y 向上、顺时针角度），提供 2D/3D 无损旋转角换算与单一数据源协同编辑。
  - title: 十万级席位渲染与 GPU 预算控制
    details: 支持分块渲染、WebGL 2 分片上传、renderProfile 紧凑档位、预热缓存及 WebGL 上下文丢失恢复。已通过无头 Chrome 模拟压力测试，低端真机待单独验证。
  - title: 智能排座、查座与 Worker 异步求解
    details: 提供连座滑窗、同桌/分桌/限额/相邻约束、互斥双座拍卖与多人连座窗口优化、冲突诊断及独占 Worker 客户端。
  - title: 组合嵌套、碰撞检测与命令历史
    details: 同楼层组合森林、网格与边缘吸附、房间边界、席位净距、连续扫掠碰撞、IndexedDB 双修订检查点及并发修订核对。
  - title: 独立三维适配包
    details: "@itagan/venue-three 基于 Three.js InstancedMesh 提供只读场景、三维编辑器、交互式变换手柄与二维回退策略。"
---
