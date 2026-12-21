/** One pending frame per surface. Invalidation during paint requests the next frame. */
export function createFrameQueue(paint: () => void) {
  let id: number | undefined;
  let disposed = false;
  function cancel() {
    if (id !== undefined) cancelAnimationFrame(id);
    id = undefined;
  }
  return {
    request() {
      if (disposed || id !== undefined) return;
      id = requestAnimationFrame(() => {
        id = undefined;
        if (!disposed) paint();
      });
    },
    cancel,
    destroy() {
      disposed = true;
      cancel();
    },
  };
}
