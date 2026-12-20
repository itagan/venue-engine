# `@itagan/venue-seating`

面向会场排座场景的轻量封装包，依赖 `@itagan/venue-engine`，不引入 Pixi.js 或 Three.js。

## 能力范围

- **预设工厂**：`createRowBlock`、`createRoundTable`、`createRectTable`、`createStandingZone`、`createStage`。所有业务显示名称由宿主通过 `name` 显式传入，底层 SDK 不再内置默认业务名称。
- **排座与检索**：重导出 `@itagan/venue-engine/seating` 中的 `solveAllocation`、`solveWithDiagnostics`、`diagnoseAllocation`、`contiguousRun`、`createLookup` 等能力。
- **空间策略默认值**：
  - `createStage` 默认 `protected: true`、`occupiesSpace: true`、`blocksSight: false`
  - `createStandingZone` 默认 `reserveFootprint: true`、`occupiesSpace: false`、`blocksSight: false`
  - `createRowBlock` / `createRoundTable` / `createRectTable` 默认 `occupiesSpace: true`、`blocksSight: false`、`pickable: true`
