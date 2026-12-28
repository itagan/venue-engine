import {
  createSession,
  measure,
  phase,
  frame,
  round,
  stats,
  sizes,
  scales,
  type Session,
  type Config,
  type Phase,
} from "./device-bench";

const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const btn = (id: string) => el<HTMLButtonElement>(id);
const field = (id: string) => el<HTMLSelectElement>(id);
const host = el("map"),
  start = btn("start"),
  progress = el<HTMLProgressElement>("progress");
const version = import.meta.env.VITE_SDK_VERSION;
const env = () => ({
  userAgent: navigator.userAgent,
  language: navigator.language,
  viewport: [innerWidth, innerHeight],
  dpr: devicePixelRatio,
  cores: navigator.hardwareConcurrency,
  touch: navigator.maxTouchPoints,
});
el("version").textContent = "v" + version;
el("device").textContent =
  innerWidth + " × " + innerHeight + "  ·  DPR " + round(devicePixelRatio);
for (const n of sizes)
  field("size").add(new Option(n.toLocaleString("en-US") + " 座", String(n)));
field("size").value = "10000";
function config(): Config {
  return {
    seats: +field("size").value,
    scale: +field("scale").value,
    policy: field("policy").value as Config["policy"],
    profile: field("profile").value as Config["profile"],
    placement: field("placement").value as Config["placement"],
    defer: el<HTMLInputElement>("defer").checked,
  };
}
type Result = {
  time: string;
  environment: ReturnType<typeof env>;
  mode: string;
  trial: number;
  config: Config;
  session?: ReturnType<Session["info"]>;
  phases: Phase[];
  leftoverCanvas?: number;
  transition?: Omit<Awaited<ReturnType<typeof measure>>, "phases">;
  error?: string;
};
const results: Result[] = [];
let session: Session | undefined,
  manual = false,
  running = false,
  stopping = false,
  failure = "",
  loading = false;
const hint = "轻点选座，长按定位，双指缩放或拖动画布";
const automatic =
  "每轮重新挂载，依次执行定位、拖动、缩放与命中检查。请保持前台，测试中不要触碰画布。";
function status(text: string, error = false) {
  el("status").textContent = text;
  el("status").classList.toggle("error", error);
}
function controls() {
  const busy = running || loading;
  document.body.classList.toggle("running", running && !manual);
  document.body.classList.toggle("active", running);
  el<HTMLFieldSetElement>("settings").disabled = busy;
  btn("manual").disabled = btn("auto").disabled = busy;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-manual]"))
    b.disabled = loading || !session || (!manual && running);
  btn("report").disabled = btn("clear").disabled = busy || !results.length;
  start.disabled = loading || stopping;
  start.classList.toggle("stop", running);
  start.textContent = running
    ? stopping
      ? "正在停止…"
      : manual
        ? "结束录制"
        : "停止测试"
    : manual
      ? "开始录制"
      : "开始测试";
  progress.hidden = !running || manual;
}
function mode(value: boolean) {
  manual = value;
  btn("auto").setAttribute("aria-pressed", String(!manual));
  btn("manual").setAttribute("aria-pressed", String(manual));
  el("suiteLabel").hidden = el("repeatLabel").hidden = manual;
  const suite = field("suite").value;
  field("scale").disabled = !manual && suite !== "quick";
  field("size").disabled = !manual && suite === "all";
  field("repeat").disabled = !manual && suite === "cycle";
  el("instructions").textContent = manual
    ? "录制最长 60 秒，包含静止时间。请连续操作，结束后查看帧间隔和实际座位 ID。"
    : suite === "cycle"
      ? "连续挂载并销毁当前场馆 20 次，逐次检查残留画布。"
      : automatic;
  controls();
}
btn("auto").onclick = () => mode(false);
btn("manual").onclick = () => mode(true);
function stop() {
  if (!running) return;
  stopping = true;
  controls();
}
function fail(reason: string) {
  failure = reason;
  status(reason, true);
  stop();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden && running) fail("页面进入后台，本轮作废");
});
window.addEventListener("orientationchange", () => {
  if (running) fail("屏幕方向变化，本轮作废");
});
function check() {
  if (failure) throw Error(failure);
  if (stopping) throw Error("已停止，本轮未完成");
}
function dispose() {
  const old = session;
  session = undefined;
  old?.viewer.destroy();
  return host.querySelectorAll("canvas").length;
}
function metrics(values: number[], name: string) {
  const m = stats(values);
  for (const [id, v] of Object.entries({
    fps: m?.fps,
    p95: m?.p95,
    max: m?.max,
    slow: m?.over33_3,
  })) {
    el(id).textContent = v === undefined ? "—" : String(round(v));
  }
  el("phase").textContent = name;
  const last = values.slice(-110);
  const top = Math.max(60, ...last);
  const y = (v: number) => round(49 - (48 * v) / top);
  el("limit").setAttribute("d", "M0 " + y(33.3) + "H320");
  el("trace").setAttribute(
    "d",
    last
      .map(
        (v, i) =>
          (i ? "L" : "M") +
          round((320 * i) / Math.max(1, last.length - 1)) +
          " " +
          y(v),
      )
      .join(" "),
  );
}
async function mount(c: Config) {
  if (dispose()) throw Error("上轮画布没有释放");
  const s = createSession(host, c, fail);
  session = s;
  await s.mount();
  if (failure) throw Error(failure);
  el("backend").textContent =
    c.seats.toLocaleString("en-US") + " 座 · " + s.viewer.getRenderBackend();
  el("zoom").textContent = round(s.viewer.getViewportMetrics().scale) + "×";
  s.viewer.onViewportChange((v) => {
    el("zoom").textContent = round(v.scale) + "×";
  });
  s.viewer.onPickTarget(() => {
    const e = s.events.at(-1);
    if (e)
      el("hint").textContent =
        e.action + " " + e.id + " · 已选 " + s.viewer.selection.length + " 座";
  });
  return s;
}
async function preview() {
  loading = true;
  failure = "";
  controls();
  status("正在加载场馆…");
  el("hint").textContent = hint;
  try {
    await mount(config());
    status("场馆就绪");
  } catch (e) {
    dispose();
    status(String(e), true);
  } finally {
    loading = false;
    controls();
  }
}
el("settings").onchange = (e) => {
  mode(manual);
  if (e.target !== field("suite") && e.target !== field("repeat"))
    void preview();
};
btn("focus").onclick = () => session?.focus();
btn("pair").onclick = () => session?.pair();
btn("fit").onclick = () => session?.viewer.fit({ durationMs: 240 });
function summary(r: Result) {
  const t = r.transition;
  const lines = [
    r.time +
      " · " +
      r.config.profile +
      " · " +
      r.config.policy +
      " · " +
      r.config.placement,
  ];
  if (r.error) lines.push(r.error);
  if (r.session) {
    const s = r.session;
    lines.push(
      "建模 " +
        s.modelMs +
        " ms · 初始化 " +
        s.initMs +
        " ms · 挂载含两帧 " +
        s.mountMs +
        " ms",
    );
    if (s.events.length)
      lines.push(...s.events.slice(-6).map((e) => e.action + " " + e.id));
  }
  for (const { name, stats: m } of r.phases)
    if (m)
      lines.push(
        name +
          "  " +
          m.fps +
          " FPS · P95 " +
          m.p95 +
          " · P99 " +
          m.p99 +
          " · 最长 " +
          m.max +
          " ms · 长帧 " +
          m.over33_3,
      );
  if (t)
    lines.push(
      "实际倍率 " +
        round(t.actualScale) +
        "× · " +
        (t.hitMatches ? "中心命中正确" : "中心命中异常") +
        " · 目标实体首绘 " +
        (t.firstTargetEntityPaintMs ?? "—") +
        " ms · 末次绘制 " +
        (t.lastObservedPaintMs ?? "—") +
        " ms" +
        (t.recoveryWindowBusy ? "（采样末帧仍在绘制）" : ""),
    );
  if (t)
    lines.push(
      "单向放大至 " +
        round(t.zoomScale) +
        "× · " +
        (t.zoomHitMatches ? "中心命中正确" : "中心命中异常") +
        (t.zoomRecoveryBusy ? "（采样末帧仍在绘制）" : ""),
    );
  if (t?.labelProbe) {
    const probe = t.labelProbe;
    lines.push(probe.passed ? "座号核验通过" : "座号或中心命中异常");
    if (probe.sweep.length)
      lines.push(
        probe.sweep
          .map((v) => v.targetScale + "× " + (v.ink >= 3 ? "显示" : "隐藏"))
          .join(" → "),
      );
    const ms = (v: number | null) =>
      v === null ? "未观察到" : round(v) + " ms";
    lines.push(
      "首屏命中 " +
        ms(r.session?.mountHitMs ?? null) +
        " · 中心座号 " +
        ms(probe.centerNumberMs) +
        " · 完整恢复 " +
        ms(probe.fullDetailMs),
    );
  }
  if (r.leftoverCanvas !== undefined)
    lines.push("销毁后剩余画布 " + r.leftoverCanvas);
  return lines.join("\n");
}
function label(r: Result) {
  return [
    r.mode,
    r.config.seats + " 座",
    r.transition ? r.config.scale + "×" : "",
    "第 " + r.trial + " 轮",
    r.error
      ? "未完成"
      : r.transition?.hitMatches === false ||
          r.transition?.zoomHitMatches === false ||
          r.transition?.labelProbe?.passed === false ||
          r.leftoverCanvas
        ? "异常"
        : "完成",
  ]
    .filter(Boolean)
    .join(" · ");
}
function save(r: Result) {
  if (!results.length) el("history").replaceChildren();
  results.push(r);
  const item = document.createElement("details"),
    title = document.createElement("summary"),
    desc = document.createElement("div");
  title.textContent = label(r);
  desc.textContent = summary(r);
  item.append(title, desc);
  el("history").prepend(item);
  el("count").textContent = String(results.length);
  if (r.phases.length) {
    metrics(
      r.phases.flatMap((p) => p.intervalsMs),
      r.error ? "未完成" : r.mode + " · 帧间隔 ms",
    );
  }
  if (r.session)
    el("texture").textContent =
      "纹理峰值 " + round(r.session.texture.peakBytes / 1048576) + " MiB";
}
function record(c: Config, mode: string, trial: number): Result {
  return {
    config: c,
    mode,
    trial,
    time: new Date().toISOString(),
    environment: env(),
    phases: [],
  };
}
async function capture(s: Session) {
  const samples: number[] = [],
    calls: number[] = [];
  let last = await frame(),
    updated = last;
  const begin = last;
  while (!stopping && last - begin < 60000) {
    const before = s.paint.calls;
    const t = await frame();
    calls.push(s.paint.calls - before);
    samples.push(t - last);
    last = t;
    if (t - updated > 300) {
      metrics(samples.slice(-90), "录制中 · 最近 90 帧");
      status("录制中 " + Math.floor((t - begin) / 1000) + " / 60 秒");
      updated = t;
    }
  }
  return phase("手动操作", samples, calls);
}
async function run() {
  if (running) {
    stop();
    return;
  }
  metrics([], "帧间隔 · ms");
  el("texture").textContent = "";
  failure = "";
  running = true;
  stopping = false;
  const c = config(),
    suite = field("suite").value;
  const cycle = !manual && suite === "cycle";
  const groups =
    manual || cycle
      ? [c]
      : (suite === "all" ? sizes : [c.seats]).flatMap((seats) =>
          (suite === "quick"
            ? [c.scale]
            : suite === "threshold" || suite === "pitch"
              ? [1.64, 1.65, 1.7]
              : scales
          ).map((scale) => ({
            probe:
              suite === "threshold" || suite === "pitch"
                ? (suite as "threshold" | "pitch")
                : undefined,
            ...c,
            seats,
            scale,
          })),
        );
  const repeats = manual ? 1 : cycle ? 20 : +field("repeat").value;
  progress.max = groups.length * repeats;
  progress.value = 0;
  controls();
  window.scrollTo(0, 0);
  let bad = 0;
  try {
    for (const group of groups)
      for (let i = 1; i <= repeats; i++) {
        const row = record(
          group,
          manual ? "手动" : cycle ? "稳定性" : "自动",
          i,
        );
        status(
          manual
            ? "准备录制…"
            : "测试中 " + (progress.value + 1) + " / " + progress.max,
        );
        el("hint").textContent = manual
          ? hint
          : cycle
            ? "连续挂载与销毁"
            : group.seats +
              " 座 · " +
              group.scale +
              "× · 定位 → 恢复 → 拖动 → 缩放";
        try {
          const s = manual && session ? session : await mount(group);
          check();
          if (manual) {
            s.events.length = 0;
            row.phases = [await capture(s)];
            if (failure) throw Error(failure);
          } else if (!cycle) {
            const { phases, ...transition } = await measure(
              s,
              host,
              group.scale,
              check,
            );
            row.phases = phases;
            row.transition = transition;
            if (
              !transition.hitMatches ||
              !transition.zoomHitMatches ||
              transition.labelProbe?.passed === false
            )
              bad++;
          }
          row.session = s.info();
          if (!manual) {
            row.leftoverCanvas = dispose();
            if (row.leftoverCanvas) throw Error("残留画布");
          }
          save(row);
          progress.value++;
        } catch (e) {
          row.error = String(e);
          save(row);
          throw e;
        }
      }
    status(bad ? bad + " 轮命中或座号异常，请查看记录" : "测试完成", bad > 0);
  } catch (e) {
    status(
      failure || (stopping ? "测试已停止" : String(e)),
      !!failure || !stopping,
    );
  } finally {
    const final = el("status").textContent!,
      error = el("status").classList.contains("error");
    running = false;
    stopping = false;
    if (!manual || failure || !session) {
      await preview();
      if (session) status(final, error);
    } else controls();
  }
}
start.onclick = () => void run();
btn("clear").onclick = () => {
  results.length = 0;
  el("history").textContent = "尚无记录";
  el("count").textContent = "0";
  metrics([], "帧间隔 · ms");
  el("texture").textContent = "";
  controls();
};
const dialog = document.querySelector("dialog")!,
  area = document.querySelector("textarea")!;
let url = "";
btn("report").onclick = () => {
  const text = JSON.stringify(
    { schema: 1, version, generatedAt: new Date().toISOString(), results },
    null,
    2,
  );
  const brief = [
    "Venue Engine " + version,
    navigator.userAgent,
    innerWidth + " × " + innerHeight + " · DPR " + devicePixelRatio,
    ...results.map((r) => label(r) + "\n" + summary(r)),
  ].join("\n\n");
  area.value = brief;
  btn("raw").textContent = "显示 JSON";
  btn("raw").onclick = () => {
    const raw = area.value === brief;
    area.value = raw ? text : brief;
    btn("raw").textContent = raw ? "显示摘要" : "显示 JSON";
    area.select();
  };
  url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = el<HTMLAnchorElement>("download");
  a.href = url;
  a.download = "venue-" + version + "-" + Date.now() + ".json";
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
};
btn("close").onclick = () => {
  if (typeof dialog.close === "function") dialog.close();
  else {
    dialog.removeAttribute("open");
    URL.revokeObjectURL(url);
  }
};
dialog.onclose = () => URL.revokeObjectURL(url);
mode(false);
void preview();
