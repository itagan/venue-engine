import type { createPixiViewer } from "@itagan/venue-engine/viewer";
export const frame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
function stats(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.ceil(sorted.length * q) - 1];
  return { p50: at(0.5), p95: at(0.95), samples };
}
export async function measure(
  viewer: ReturnType<typeof createPixiViewer>,
  host: HTMLElement,
  target: string,
) {
  async function sample(update: (i: number) => void) {
    const times: number[] = [];
    await frame();
    for (let i = 0; i < 36; i++) {
      const start = performance.now();
      update(i);
      await frame();
      if (document.hidden) throw Error("页面进入后台，测试中止，请重新运行");
      times.push(performance.now() - start);
    }
    return stats(times);
  }
  viewer.fit();
  const pan = await sample((i) =>
    viewer.panBy(i < 18 ? 9 : -9, i < 18 ? 3 : -3),
  );
  const scale = await sample((i) => viewer.scale(i < 18 ? 1.065 : 1 / 1.065));
  viewer.focusSeat(target);
  await frame();
  await frame();
  const rect = host.getBoundingClientRect();
  const p = {
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  };
  const picks = [];
  for (let b = 0; b < 30; b++) {
    const start = performance.now();
    for (let n = 0; n < 100; n++) {
      if (viewer.pick(p) !== target) throw Error("定位结果与目标座位不一致");
    }
    picks.push((performance.now() - start) / 100);
  }
  return {
    pan,
    scale,
    pick: stats(picks),
    viewport: [rect.width, rect.height],
    pixelRatio: devicePixelRatio,
  };
}
