import { defineConfig } from "vitepress";

export default defineConfig({
  base: "/venue-engine/",
  outDir: "../_site",
  lang: "zh-CN",
  title: "@itagan/venue-engine",
  description: "通用场馆空间模型、几何算法、排座布局、交互状态机与 PixiJS 2D 渲染引擎",
  cleanUrls: true,
  themeConfig: {
    nav: [
      { text: "指南", link: "/guide/getting-started" },
      { text: "API 参考", link: "/guide/api" },
      { text: "契约文档", link: "/sdk" },
      {
        text: "Playground ↗",
        link: "https://itagan.github.io/venue-engine/playground/",
        target: "_self",
      },
    ],
    sidebar: [
      {
        text: "快速入门",
        items: [
          { text: "快速开始", link: "/guide/getting-started" },
          { text: "核心概念与架构边界", link: "/guide/concepts" },
          { text: "Playground 与性能测试", link: "/guide/playground" },
        ],
      },
      {
        text: "参考文档",
        items: [
          { text: "API 入口速查", link: "/guide/api" },
          { text: "SDK 设计与契约", link: "/sdk" },
          { text: "数据模型说明", link: "/model" },
        ],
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
