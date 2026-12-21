# @itagan/venue-three

基于 Three.js 的轻量 3D 场馆视图适配器，与 `@itagan/venue-engine` 共用 `VenueDocument`（`schemaVersion: 2`、世界米制 `XZ` 平面、`Y` 轴朝上、顺时针角度）。

## 2D / 3D 能力矩阵

| 能力 | 2D (`@itagan/venue-engine/viewer`) | 3D (`@itagan/venue-three`) | 说明 |
| :--- | :---: | :---: | :--- |
| 多楼层切换（`switchFloor`） | 支持 | 支持 | 3D 按楼层分组管理 `InstancedMesh` 与实体网格 |
| 图层显隐过滤（`layers[].visible`） | 支持 | 支持 | 隐藏图层不渲染、不参与拾取 |
| 不可拾取继承（`spatial.pickable: false`） | 支持 | 支持 | 射线检测自动跳过 |
| `x-*` 自定义实体与孔洞（`outline` + `holes`） | 支持 | 支持 | 3D 自动通过 `THREE.Shape` + `holes` 拉伸；支持 `assetKey` + `assets` 注入外部模型 |
| 增量改色（`patch` / `patchSeatStates`） | 支持 | 支持 | 仅更新 `instanceColor`，不重建几何 |
| 底图叠加（`underlays`） | 支持 | 支持 | 按楼层平面纹理贴图 |
| 自定义 2D 绘制钩子（`drawEntity` / `drawSeat`） | 支持 | — | 3D 侧通过 `assets`（`ThreeAsset`）替换实体模型 |
| `text` / `boundary` 实体 | 支持 | 暂不支持 | 3D 默认跳过 `text` 与 `boundary` 实体 |
| 旋转自由度 | 平面旋转 | 仅绕 Y 轴单轴旋转 | 与 `VenueDocument.rotation`（顺时针度）保持一致 |
| 幂等销毁（`dispose`） | 支持 | 支持 | 重复调用安全无副作用 |
