import Vue from "vue2";
import { attach } from "./frameworks";
import { hall } from "./venue";
export function vue2(host: HTMLElement) {
  let stop: (() => void) | undefined;
  const vm = new Vue({
    render: (h) => h("div", { style: { height: "360px" } }),
    mounted() {
      stop = attach(this.$el as HTMLElement, hall().doc);
    },
    beforeDestroy() {
      stop?.();
    },
  }).$mount();
  host.appendChild(vm.$el);
  return () => {
    vm.$destroy();
    vm.$el.remove();
  };
}
