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
  probe?: "threshold" | "pitch";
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
function scene(n: number, mixed: boolean) {
  // Same geometry and focus target as the release transition benchmark.
  const blocks = Array.from({ length: n / 500 }, (_, i) => ({
    ...__DEVICE_ROW__,
    ...(mixed
      ? { gap: i === Math.floor(n / 1000) ? 20 : i % 2 ? 16 : 22 }
      : {}),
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
  const doc = scene(c.seats, c.probe === "pitch");
  const modelMs = round(now() - start);
  const target = doc.seats[Math.floor(c.seats / 2) + (c.probe ? 12 : 0)];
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
    diagnostics: !!c.probe,
    theme: {
      background: "#edf3f3",
      ...(c.probe ? { seat: { labelColor: "#000000" } } : {}),
    },
    minHitRadiusPx: 12,
    lod: {
      seatLabelPolicy: c.policy,
      detailLabelMinScale: 1.65,
      ...(c.probe === "pitch"
        ? { seatLabelPitch: { showPx: 32, hidePx: 28 } }
        : {}),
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
  let mountHitMs: number | null = null;
  return {
    viewer,
    probe: c.probe,
    policy: c.policy,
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
      const canvas = host.querySelector("canvas")!;
      // Probe a known seat at its projected center on the fitted camera,
      // independently of the later animated focus and glyph readback.
      const probeHit = () => {
        const { content, screen, scale } = viewer.getViewportMetrics();
        const box = canvas.getBoundingClientRect();
        const px = scale / doc.presentation!.metersPerUnit!;
        const x =
          content.screenBounds.minX +
          (target.position.x - content.worldBounds.minX) * px;
        const y =
          content.screenBounds.minY +
          (target.position.z - content.worldBounds.minZ) * px;
        if (
          viewer.hitTest({
            clientX: box.left + (x * box.width) / screen.width,
            clientY: box.top + (y * box.height) / screen.height,
          }).placeId === target.id
        )
          mountHitMs = now() - t;
      };
      probeHit();
      for (let i = 0; i < 2; i++) {
        await frame();
        if (mountHitMs === null) probeHit();
      }
      mountMs = round(now() - t);
    },
    info() {
      const m = viewer.getViewportMetrics();
      return {
        modelMs,
        initMs,
        mountMs,
        mountHitMs,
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
    p95RawMs: values.length
      ? values.slice().sort((a, b) => a - b)[
          Math.ceil(values.length * 0.95) - 1
        ]
      : null,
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
  const canvas = host.querySelector("canvas")!;
  const pixels = s.probe
    ? document
        .createElement("canvas")
        .getContext("2d", { willReadFrequently: true })
    : null;
  if (pixels) pixels.canvas.width = pixels.canvas.height = 8;
  // The fixed fixture uses black labels on saturated seats. A blank or
  // uniformly black drawing buffer proves neither visibility nor absence.
  function readInk(pixels: CanvasRenderingContext2D) {
    pixels.clearRect(0, 0, 8, 8);
    pixels.drawImage(
      canvas,
      canvas.width / 2 - 4,
      canvas.height / 2 - 4,
      8,
      8,
      0,
      0,
      8,
      8,
    );
    const rgba = pixels.getImageData(0, 0, 8, 8).data;
    let ink = 0,
      color = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (
        rgba[i + 3] > 200 &&
        Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) -
          Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) >
          40
      )
        color++;
      if (rgba[i + 3] > 200 && Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) < 90)
        ink++;
    }
    return color >= 3 ? ink : null;
  }
  const expectedVisible =
    s.policy !== "never" && scale >= (s.probe === "pitch" ? 1.6 : 1.65);
  let settledInk: number | null = null;
  let validFrames = 0;
  let firstHitMs: number | null = null;
  let centerNumberMs: number | null = null;
  let fullDetailMs: number | null = null;
  let sampledFrames = 0;
  const unsubscribe = viewer.onViewportChange(() => {
    const stamp = now();
    viewportRenderedMs.push(round(stamp - start));
    if (end === undefined) return;
    if (firstHitMs === null || pixels) {
      const box = canvas.getBoundingClientRect();
      if (
        viewer.hitTest({
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2,
        }).placeId === target.id
      )
        firstHitMs ??= stamp - start;
      else return;
    }
    // Read the rendered surface only in dedicated probe runs. Capture before
    // the browser discards the WebGL drawing buffer.
    if (!pixels || fullDetailMs !== null) return;
    const diag = viewer.getRenderDiagnostics();
    if (!diag) return;
    sampledFrames++;
    if (Math.abs(viewer.getViewportMetrics().scale - scale) > 1e-6) return;
    const ink = readInk(pixels);
    if (ink === null) return;
    validFrames++;
    if (ink >= 3) centerNumberMs ??= stamp - end;
    if (
      diag.pendingChunks === 0 &&
      diag.detailMode !== "overview" &&
      diag.seatLabels !== "deferred"
    ) {
      settledInk = ink;
      fullDetailMs = stamp - end;
    }
  });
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
      () => {
        if (s.probe && fullDetailMs === null) viewer.invalidate();
      },
      (i) => i >= 32 && (!s.probe || fullDetailMs !== null || i >= 120),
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
  const zoomScale = viewer.getViewportMetrics().scale;
  const sweep: {
    targetScale: number;
    actualScale: number;
    ink: number;
    expected: boolean;
    hitMatches: boolean;
  }[] = [];
  // Outside timed phases. Keep the same camera and glyph cache throughout.
  if (pixels && scale === 1.65) {
    const pitch = s.probe === "pitch";
    let shown = true;
    for (const z of pitch
      ? [1.35, 1.4, 1.5, 1.6, 1.7, 1.6, 1.5, 1.4, 1.35]
      : [1.7, 1.65, 1.64]) {
      check();
      viewer.scale(z / viewer.getViewportMetrics().scale);
      const actual = viewer.getViewportMetrics().scale;
      if (Math.abs(actual - z) > 1e-6) throw Error("相机未达到目标倍率 " + z);
      shown = pitch ? z >= (shown ? 1.4 : 1.6) : z >= 1.65;
      const since = now();
      let ink: number | null = null;
      const off = viewer.onViewportChange(() => {
        const diag = viewer.getRenderDiagnostics();
        if (
          now() - since >= 120 &&
          diag &&
          !diag.pendingChunks &&
          diag.detailMode !== "overview" &&
          diag.seatLabels !== "deferred"
        )
          ink = readInk(pixels);
      });
      try {
        for (let frameNo = 0; ink === null && frameNo < 180; frameNo++) {
          check();
          viewer.invalidate();
          await frame();
        }
      } finally {
        off();
      }
      if (ink === null) throw Error("中心像素不可用或详情未恢复 " + z);
      const hitMatches =
        viewer.hitTest({
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        }).placeId === target.id;
      sweep.push({
        targetScale: z,
        actualScale: actual,
        ink,
        expected: s.policy !== "never" && shown,
        hitMatches,
      });
    }
  }
  const passed =
    validFrames > 0 &&
    fullDetailMs !== null &&
    settledInk !== null &&
    settledInk >= 3 === expectedVisible &&
    (centerNumberMs !== null) === expectedVisible &&
    sweep.every((r) => r.hitMatches && r.ink >= 3 === r.expected);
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
    zoomScale,
    zoomHit: zoomHit ?? null,
    zoomHitMatches: zoomHit === target.id,
    zoomRecoveryBusy: phases[6].paintCalls.at(-1)! > 0,
    expected: target.id,
    hit: hit ?? null,
    hitMatches: hit === target.id,
    firstHitMs,
    labelProbe: s.probe
      ? {
          centerNumberMs,
          fullDetailMs,
          sampledFrames,
          settledInk,
          validFrames,
          expectedVisible,
          passed,
          sweep,
        }
      : undefined,
    firstTargetEntityPaintMs: elapsed(paint.firstTargetEntity),
    lastObservedPaintMs: elapsed(paint.last),
    recoveryWindowBusy: phases[1].paintCalls.at(-1)! > 0,
  };
}
