import sdk from "../../packages/venue-engine/package.json";
import { defineConfig } from "vitepress";

export default defineConfig({
  base: "/venue-engine/",
  outDir: "../_site",
  lang: "zh-CN",
  title: "Venue Engine",
  description: `数字场馆空间引擎 · 空间建模、分层渲染、2D / 3D、选座与排座 · ${sdk.version}`,
  cleanUrls: true,
  head: [["link", { rel: "icon", type: "image/svg+xml", href: "/venue-engine/venue-mark.svg" }]],
  locales: {
    root: { label: "简体中文", lang: "zh-CN" },
    en: {
      label: "English",
      lang: "en-US",
      link: "/en/",
      themeConfig: {
        nav: [
          { text: "Get started (中文)", link: "/guide/getting-started" },
          { text: "API (中文)", link: "/guide/api" },
          { text: "Playground", link: "https://itagan.github.io/venue-engine/playground/", target: "_self" },
          { text: "Changelog", link: "/changelog" },
        ],
      },
    },
  },
  themeConfig: {
    logo: "/venue-mark.svg",
    sidebarMenuLabel: "目录",
    returnToTopLabel: "返回顶部",
    darkModeSwitchLabel: "深色模式",
    nav: [
      { text: "快速入门", link: "/guide/getting-started" },
      { text: "架构", link: "/guide/architecture" },
      { text: "API 参考", link: "/guide/api" },
      { text: "案例与性能", items: [
        { text: "演出选座", link: "/guide/show" },
        { text: "会议编排", link: "/guide/meeting-case" },
        { text: "空间搭建与展位图", link: "/guide/exhibition-case" },
        { text: "性能与诊断", link: "/guide/performance" },
      ] },
      { text: "版本记录", items: [
        { text: "更新记录", link: "/changelog" },
        { text: "迁移说明", link: "/guide/migration" },
      ] },
      {
        text: "Playground ↗",
        link: "https://itagan.github.io/venue-engine/playground/",
        target: "_self",
      },
    ],
    sidebar: [
      {
        text: "开始使用",
        items: [
          { text: "定位与能力", link: "/guide/overview" },
          { text: "安装与最小示例", link: "/guide/getting-started" },
          { text: "接入配方", link: "/guide/quick-integration" },
          { text: "核心概念", link: "/guide/concepts" },
          { text: "框架接入", link: "/guide/frameworks" },
          { text: "Playground", link: "/guide/playground" },
        ],
      },
      {
        text: "架构与数据",
        items: [
          { text: "架构与职责", link: "/guide/architecture" },
          { text: "模块与依赖", link: "/guide/modules" },
          { text: "数据模型与坐标系", link: "/model" },
          { text: "数据流与修订", link: "/guide/data-flow" },
          { text: "状态机与恢复", link: "/guide/state-machines" },
          { text: "接口契约索引", link: "/sdk" },
        ],
      },
      {
        text: "编辑与空间计算",
        items: [
          { text: "二维设计器", link: "/guide/editing" },
          { text: "命令、事务与历史", link: "/guide/commands" },
          { text: "持久化与并发修订", link: "/guide/persistence" },
          { text: "自定义对象", link: "/guide/custom-objects" },
          { text: "插件生命周期", link: "/guide/scene" },
          { text: "组合、吸附与碰撞", link: "/guide/assembly" },
          { text: "空间策略与寻路", link: "/guide/space" },
        ],
      },
      {
        text: "渲染与交互",
        items: [
          { text: "二维查看器", link: "/guide/viewer" },
          { text: "图层与文字自绘", link: "/guide/label-design" },
          { text: "三维场景", link: "/guide/three" },
          { text: "二维三维协同", link: "/guide/sync-2d-3d" },
          { text: "性能与资源管理", link: "/guide/performance" },
        ],
      },
      {
        text: "业务接入",
        items: [
          { text: "演出选座", link: "/guide/show" },
          { text: "宿主数据示例", link: "/guide/host-model" },
          { text: "会议编排", link: "/guide/meeting-case" },
          { text: "空间搭建与展位图", link: "/guide/exhibition-case" },
          { text: "排座与约束", link: "/guide/seating" },
          { text: "查座与定位", link: "/guide/lookup" },
          { text: "Worker 与异步求解", link: "/guide/worker" },
        ],
      },
      {
        text: "参考与维护",
        items: [
          { text: "公开 API", link: "/guide/api" },
          { text: "故障排查", link: "/guide/troubleshooting" },
          { text: "当前能力与验收边界", link: "/guide/roadmap" },
          { text: "升级与回退", link: "/guide/migration" },
          { text: "版本记录", link: "/changelog" },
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
