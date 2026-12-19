---
layout: home

hero:
  name: "@itagan/venue-engine"
  text: 通用场馆空间引擎
  tagline: 面向演出选座、会务排座与多场景场地编排的空间模型、几何、布局、交互与 PixiJS 2D 渲染底座
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/getting-started
    - theme: alt
      text: 在线 Playground
      link: https://itagan.github.io/venue-engine/playground/
    - theme: alt
      text: GitHub
      link: https://github.com/itagan/venue-engine

features:
  - title: 框架无关与边界隔离
    details: 零 Vue / React / UI 框架依赖。根入口与 geometry / layout / interaction 可直接在 Node.js 运行，不加载 DOM 或 PixiJS。
  - title: 统一空间快照（VenueDocument）
    details: 采用米制世界坐标（XZ 平面、Y 向上），支持 2D 顺时针角度与 3D 右手系偏航角无损换算，天然兼容 2D/3D 双视图联动。
  - title: 十万级席位渲染性能
    details: 内置均匀网格空间索引、视口剔除与远景 LOD 纹理合成，单页可流畅浏览、缩放和点选 10,000～100,000 座场馆。
  - title: 静态几何与动态状态分离
    details: 通过 SeatStateStore 与 patchSeatStates 增量更新已售、锁定、已分配、停用等状态，避免改写几何文档。
  - title: 双编辑入口
    details: 提供受控无状态对象编辑器（./objects，推荐多端协作与服务端历史裁决）和内置撤销栈的离线编辑器（./editor）。
  - title: 7 个按需子入口
    details: 通过 package exports 拆分模型、几何、布局、交互、Viewer、Objects 与 Editor，支持 Tree-shaking 按需引入。
---
