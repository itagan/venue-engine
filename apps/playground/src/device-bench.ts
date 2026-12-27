import { toVenueDocument } from "@itagan/venue-engine";
import type { Block } from "@itagan/venue-engine";
declare const __DEVICE_ROW__: Block;
import {
  createSceneViewer,
  type ScaleProfile,
} from "@itagan/venue-engine/profiles";

export const sizes = [500, 2000, 5000, 10000, 30000, 60000];
export const scales = [3, 1.65, 1.1, 0.8];
export interface Config {
  seats: number;
  scale: number;
  profile: ScaleProfile;
  policy: "auto" | "settle" | "never";
  placement: "auto" | "compact" | "stack";
  defer: boolean;
}
export const round = (n: number) => Math.round(n * 100) / 100;
const now = () => performance.now();
export const frame = () =>
  new Promise<number>((r) => requestAnimationFrame(() => r(now())));
export function stats(values: number[]) {
  if (!values.length) return null;
  const list = values.slice().sort((a, b) => a - b);
  const q = (p: number) => round(list[Math.ceil(list.length * p) - 1]);
  const count = (t: number) => list.filter((n) => n > t).length;
  return {
    frames: list.length,
    fps: round((list.length * 1000) / list.reduce((a, b) => a + b, 0)),
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    max: q(1),
    over16_7: count(16.7),
    over33_3: count(33.3),
    over50: count(50),
    over100: count(100),
  };
}
function scene(n: number) {
  // Same geometry and focus target as the release transition benchmark.
  const blocks = Array.from({ length: n / 500 }, (_, i) => ({
    ...__DEVICE_ROW__,
    name: "看台 " + (i + 1),
    x: (i % 5) * 560,
    y: Math.floor(i / 5) * 520,
    band: String(i % 3),
    id: "b" + i,
    seatNamespace: "s" + i,
    overrides: {},
  }));
  return toVenueDocument({
    version: 1,
    id: "device-" + n,
    name: "真机测试",
    metersPerUnit: 0.03,
    bands: ["#137e72", "#3975ad", "#df8140"].map((color, i) => ({
      id: String(i),
      name: String(i + 1),
      color,
    })),
    areas: [{ id: "hall", name: "主厅", elevation: 0, blocks }],
  });
}
export function createSession(
  host: HTMLElement,
  c: Config,
  fail: (msg: string) => void,
) {
  const start = now();
  const doc = scene(c.seats);
  const modelMs = round(now() - start);
  const target = doc.seats[Math.floor(c.seats / 2)];
  const events: { ms: number; action: string; id: string }[] = [];
  const paint = {
    calls: 0,
    first: 0,
    last: 0,
    firstTargetEntity: 0,
    measuring: false,
    trace: undefined as undefined | (() => void),
  };
  const init = now();
  const viewer = createSceneViewer(doc, {
    profile: c.profile,
    theme: { background: "#edf3f3" },
    minHitRadiusPx: 12,
    lod: {
      seatLabelPolicy: c.policy,
      detailLabelMinScale: 1.65,
      deferDetailDuringTransition: c.defer,
    },
    markers: { seatPlacement: c.placement },
    onPaint(id, count) {
      if (!count) return;
      paint.calls++;
      paint.trace?.();
      if (paint.measuring) {
        paint.last = now();
        paint.first ||= paint.last;
        if (id === target.entityId && !paint.firstTargetEntity)
          paint.firstTargetEntity = paint.last;
      }
    },
  });
  const initMs = round(now() - init);
  viewer.onRenderError((e) => fail(String(e)));
  viewer.onContextLost(() => fail("渲染上下文丢失"));
  const selected = new Set<string>();
  function select(ids: string[]) {
    selected.clear();
    for (const id of ids) selected.add(id);
    viewer.select(ids);
    viewer.setMarkers(
      ids.map((id, i) => ({
        id: "pin-" + id,
        label: String(i + 1),
        anchor: { kind: "seat", id },
        interactive: true,
        priority: -i,
      })),
    );
  }
  function focus(id = target.id) {
    viewer.focusSeat(id, { minScale: c.scale, durationMs: 260 });
  }
  function log(action: string, id: string) {
    events.push({ ms: round(now() - start), action, id });
  }
  viewer.onPickTarget((t) => {
    const seat = t.kind === "marker" ? t.anchor : t;
    if (seat.kind !== "seat") return;
    const id = seat.id;
    if (selected.has(id)) {
      selected.delete(id);
      log("取消", id);
    } else {
      selected.add(id);
      log("选中", id);
      if (viewer.getViewportMetrics().scale < c.scale) focus(id);
    }
    select([...selected]);
  });
  viewer.onInteraction("longPress", (e) => {
    const seat = e.target?.kind === "marker" ? e.target.anchor : e.target;
    if (seat?.kind === "seat") {
      log("长按", seat.id);
      focus(seat.id);
    }
  });
  let mountMs = 0;
  return {
    viewer,
    paint,
    target,
    events,
    focus,
    pair() {
      const ids = doc.seats.slice(7, 9).map((s) => s.id);
      select(ids);
      focus(ids[0]);
      log("连座", ids.join(","));
    },
    async mount() {
      const t = now();
      await viewer.mount(host);
      await frame();
      await frame();
      mountMs = round(now() - t);
    },
    info() {
      const m = viewer.getViewportMetrics();
      return {
        modelMs,
        initMs,
        mountMs,
        backend: viewer.getRenderBackendInfo(),
        screen: m.screen,
        scale: m.scale,
        baseScale: m.baseScale,
        texture: viewer.textureBudget(),
        events: [...events],
        selected: [...viewer.selection],
      };
    },
  };
}
export type Session = ReturnType<typeof createSession>;
export function phase(name: string, values: number[], calls: number[]) {
  // Use the exported precision for thresholds so reports can be independently recomputed.
  const intervalsMs = values.map(round);
  return {
    name,
    stats: stats(intervalsMs),
    intervalsMs,
    paintCalls: calls,
  };
}
interface FrameTiming {
  renderPasses: number;
  actionEndMs: number;
  rafMs: number;
  callbackMs: number;
  firstPaintMs: number | null;
  lastPaintMs: number | null;
  viewportRenderedMs: number | null;
}
export type Phase = ReturnType<typeof phase> & { timing?: FrameTiming[] };
export async function measure(
  s: Session,
  host: HTMLElement,
  scale: number,
  check: () => void,
) {
  const { viewer, paint, target } = s;
  let end: number | undefined;
  const phases: Phase[] = [];
  // All timestamps below share the focus request origin. The viewport notification
  // follows app.render(), but does not imply the GPU has presented the frame.
  let start = 0;
  const viewportRenderedMs: number[] = [];
  const animationRafMs: number[] = [];
  const animationCallbackMs: number[] = [];
  async function sample(
    name: string,
    action: (i: number) => void,
    done: (i: number) => boolean,
  ) {
    const values: number[] = [],
      calls: number[] = [];
    const timing: FrameTiming[] = [];
    let current: FrameTiming | undefined;
    const trace = phases.length >= 2;
    const off = trace
      ? viewer.onViewportChange(() => {
          if (current) current.viewportRenderedMs = round(now() - start);
        })
      : undefined;
    if (trace)
      paint.trace = () => {
        if (!current) return;
        current.lastPaintMs = round(now() - start);
        current.firstPaintMs ??= current.lastPaintMs;
      };
    try {
      let last = now();
      for (let i = 0; !done(i); i++) {
        check();
        if (i > 600 || now() - last > 5000) throw Error("采样超时");
        const before = paint.calls;
        const draws = trace ? viewer.textureBudget().draws : 0;
        if (trace)
          current = {
            renderPasses: 0,
            actionEndMs: 0,
            rafMs: 0,
            callbackMs: 0,
            firstPaintMs: null,
            lastPaintMs: null,
            viewportRenderedMs: null,
          };
        action(i);
        if (current) current.actionEndMs = round(now() - start);
        const stamp = await new Promise<number>((resolve) =>
          requestAnimationFrame(resolve),
        );
        const t = now();
        if (current) {
          current.renderPasses = viewer.textureBudget().draws - draws;
          current.rafMs = round(stamp - start);
          current.callbackMs = round(t - start);
          timing.push(current);
        }
        if (!phases.length) {
          animationRafMs.push(round(stamp - start));
          animationCallbackMs.push(round(t - start));
        }
        check();
        values.push(t - last);
        calls.push(paint.calls - before);
        last = t;
      }
      phases.push({
        ...phase(name, values, calls),
        timing: trace ? timing : undefined,
      });
    } finally {
      off?.();
      paint.trace = undefined;
    }
  }
  await frame();
  check();
  const unsubscribe = viewer.onViewportChange(() =>
    viewportRenderedMs.push(round(now() - start)),
  );
  try {
    start = now();
    await sample(
      "定位动画",
      (i) => {
        if (!i)
          viewer.focusSeat(target.id, {
            minScale: scale,
            durationMs: 260,
            onComplete() {
              end = now();
              paint.measuring = true;
            },
          });
      },
      () => end !== undefined,
    );
    await sample(
      "详情恢复",
      () => {},
      (i) => i >= 32,
    );
  } finally {
    unsubscribe();
    paint.measuring = false;
  }
  const rect = host.getBoundingClientRect();
  const hit = viewer.hitTest({
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }).placeId;
  const actualScale = viewer.getViewportMetrics().scale;
  await sample(
    "往返拖动",
    (i) => viewer.panBy(i < 12 ? 8 : -8, 0),
    (i) => i >= 24,
  );
  await sample(
    "连续缩放",
    (i) => viewer.scale(i < 12 ? 1.04 : 1 / 1.04),
    (i) => i >= 24,
  );
  await sample(
    "缩放停稳",
    () => {},
    (i) => i >= 20,
  );
  // A round trip reuses the starting density. Stay at 2x to force a new one.
  await sample(
    "单向放大",
    () => viewer.scale(2 ** (1 / 12)),
    (i) => i >= 12,
  );
  await sample(
    "放大停稳",
    () => {},
    (i) => i >= 32,
  );
  const zoomHit = viewer.hitTest({
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }).placeId;
  const elapsed = (t: number) =>
    t && end !== undefined ? round(t - end) : null;
  return {
    phases,
    actualScale,
    focusTiming: {
      animationRafMs,
      animationCallbackMs,
      viewportRenderedMs,
      completeMs: round(end! - start),
      firstPaintMs: paint.first ? round(paint.first - start) : null,
    },
    zoomScale: viewer.getViewportMetrics().scale,
    zoomHit: zoomHit ?? null,
    zoomHitMatches: zoomHit === target.id,
    zoomRecoveryBusy: phases[6].paintCalls.at(-1)! > 0,
    expected: target.id,
    hit: hit ?? null,
    hitMatches: hit === target.id,
    firstTargetEntityPaintMs: elapsed(paint.firstTargetEntity),
    lastObservedPaintMs: elapsed(paint.last),
    recoveryWindowBusy: phases[1].paintCalls.at(-1)! > 0,
  };
}
