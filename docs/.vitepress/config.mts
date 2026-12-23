import sdk from "../../packages/venue-engine/package.json";
import { defineConfig } from "vitepress";

export default defineConfig({
  base: "/venue-engine/",
  outDir: "../_site",
  lang: "zh-CN",
  title: "@itagan/venue-engine",
  description: `通用场馆空间引擎开发文档 · ${sdk.version}`,
  cleanUrls: true,
  themeConfig: {
    nav: [
      { text: "快速入门", link: "/guide/getting-started" },
      { text: "架构与指南", link: "/guide/architecture" },
      { text: "API 参考", link: "/guide/api" },
      { text: "场景案例", link: "/guide/show" },
      { text: "CHANGELOG", link: "/changelog" },
      { text: "迁移说明", link: "/guide/migration" },
      {
        text: "Playground ↗",
        link: "https://itagan.github.io/venue-engine/playground/",
        target: "_self",
      },
    ],
    sidebar: [
      {
        text: "总览与架构",
        items: [
          { text: "1. SDK 整体架构设计", link: "/guide/architecture" },
          { text: "2. 模块划分与依赖关系", link: "/guide/modules" },
          { text: "迭代路线图与重构计划", link: "/guide/roadmap" },
          { text: "3. 快速入门与安装指南", link: "/guide/getting-started" },
          { text: "5. 数据模型与坐标系", link: "/model" },
          { text: "核心概念与边界", link: "/guide/concepts" },
          { text: "Playground 与性能测试", link: "/guide/playground" },
        ],
      },
      {
        text: "二维与扩展开发",
        items: [
          { text: "6. 二维场馆设计器开发指南", link: "/guide/editing" },
          { text: "7. 二维选座查看器开发指南", link: "/guide/viewer" },
          { text: "8. 自定义对象与组件开发", link: "/guide/custom-objects" },
          { text: "9. 插件系统及扩展开发指南", link: "/guide/scene" },
          { text: "10. 组合、嵌套、吸附与碰撞", link: "/guide/assembly" },
          { text: "11. 命令系统、撤销重做与历史", link: "/guide/commands" },
        ],
      },
      {
        text: "排座、查座与持久化",
        items: [
          { text: "12. 智能排座算法与规则配置", link: "/guide/seating" },
          { text: "13. 查座、搜索与空间定位", link: "/guide/lookup" },
          { text: "14. 持久化、迁移与并发修订", link: "/guide/persistence" },
          { text: "18. Worker 与异步计算指南", link: "/guide/worker" },
        ],
      },
      {
        text: "三维协同与性能调优",
        items: [
          { text: "15. 三维 SDK 开发指南", link: "/guide/three" },
          { text: "16. 二维三维协同开发指南", link: "/guide/sync-2d-3d" },
          { text: "17. 高性能调优与 GPU 管理", link: "/guide/performance" },
        ],
      },
      {
        text: "实战案例与框架接入",
        items: [
          { text: "19. 娱乐演出场景完整案例", link: "/guide/show" },
          { text: "20. 会议会场与智能排座案例", link: "/guide/meeting-case" },
          { text: "21. Vue 2.7 / 3、React、原生 TS", link: "/guide/frameworks" },
          { text: "22. 常见问题及故障排查", link: "/guide/troubleshooting" },
        ],
      },
      {
        text: "API 手册与版本记录",
        items: [
          { text: "4. 完整公共 API 参考手册", link: "/guide/api" },
          { text: "23. CHANGELOG 版本变更记录", link: "/changelog" },
          { text: "24. 破坏性变更及迁移说明", link: "/guide/migration" },
          { text: "SDK 设计与契约", link: "/sdk" },
          { text: "宿主业务数据示例", link: "/guide/host-model" },
        ],
      },
      {
        text: "逐入口 API 声明（自动同步）",
        collapsed: true,
        items: [
          "root",
          "core",
          "geometry",
          "layout",
          "interaction",
          "viewer",
          "profiles",
          "objects",
          "editor",
          "scene",
          "seating",
          "space",
          "routing",
          "presets",
          "three",
        ].map((id) => ({
          text:
            id === "root"
              ? "主包根入口"
              : id === "three"
                ? "@itagan/venue-three"
                : id === "presets"
                  ? "@itagan/venue-seating"
                  : "./" + id,
          link: "/reference/" + id,
        })),
      },
    ],
    socialLinks: [
      { icon: "github", link: "https://github.com/itagan/venue-engine" },
    ],
    search: {
      provider: "local",
    },
    outline: {
      label: "本页目录",
      level: [2, 3],
    },
    docFooter: {
      prev: "上一页",
      next: "下一页",
    },
    footer: {
      message: "MIT Licensed",
      copyright: "Copyright © 2026 itagan",
    },
  },
});
