import DefaultTheme from "vitepress/theme";
import { h } from "vue";
import { useData } from "vitepress";
import HomeLanding from "./HomeLanding.vue";
import "./site.css";

export default {
  extends: DefaultTheme,
  Layout: () => {
    const { frontmatter } = useData();
    return h(DefaultTheme.Layout, null, {
      "home-hero-before": () =>
        frontmatter.value.layout === "home" ? h(HomeLanding) : null,
    });
  },
};
