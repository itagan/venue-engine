import { createApp, h, onMounted, onBeforeUnmount, ref } from "vue";
import { attach } from "./frameworks";
import { hall } from "./venue";
export function vue3(host: HTMLElement) {
  const app = createApp({
    setup() {
      const el = ref<HTMLElement>();
      let stop: (() => void) | undefined;
      onMounted(() => {
        stop = attach(el.value!, hall().doc);
      });
      onBeforeUnmount(() => stop?.());
      return () => h("div", { ref: el, style: { height: "360px" } });
    },
  });
  app.mount(host);
  return () => app.unmount();
}
