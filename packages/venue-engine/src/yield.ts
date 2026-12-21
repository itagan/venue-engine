/**
 * 协作式让出：长循环每隔约 `sliceMs` 毫秒把控制权交还事件循环，避免阻塞主线程。
 * 返回的函数在实际让出后返回 `true`，调用方可据此重新检查取消与超时。
 */
export function createYielder(sliceMs = 8): () => Promise<boolean> {
  let last = performance.now();
  return async () => {
    if (performance.now() - last <= sliceMs) return false;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    last = performance.now();
    return true;
  };
}
