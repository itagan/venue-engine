import type { VenueDocument } from "@itagan/venue-engine/scene";

// 一个实例只管理一个容器。动态导入或挂载过程中也可能卸载。
export function attach(host: HTMLElement, doc: VenueDocument) {
  let closed = false;
  let dispose: (() => void) | undefined;
  async function start() {
    const { createPixiViewer } = await import("@itagan/venue-engine/viewer");
    if (closed) return;
    const viewer = createPixiViewer(doc);
    dispose = () => viewer.destroy();
    await viewer.mount(host);
    if (closed) viewer.destroy();
  }
  void start().catch((error) => {
    dispose?.();
    if (!closed) host.textContent = String(error);
  });
  return () => {
    closed = true;
    dispose?.();
  };
}
