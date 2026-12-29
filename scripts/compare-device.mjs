import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function median(values) {
  assert.equal(values.length, 5, "每组需要五轮");
  assert(
    values.every((v) => Number.isFinite(v) && v > 0),
    "指标缺失或非正",
  );
  return values.sort((a, b) => a - b)[2];
}

// A pair covers one device and browser. Physical identity and thermal state
// must still be confirmed from the operator's run log.
export function compareDevice(...reports) {
  assert([2, 4].includes(reports.length), "需要一对或两对报告");
  const baselineVersion = reports[0].version;
  const stable = /^0\.([1-9]\d*)\.(0|[1-9]\d*)$/.exec(baselineVersion);
  assert(stable && +stable[1] >= 40, "需要 0.40 及以上的稳定版对照");
  const [, minor, patch] = stable;
  const current = +minor >= 41;
  if (!current) assert.equal(baselineVersion, "0.40.0");
  const stamps = new Set();
  let context;
  const samples = reports.map(({ schema, version, results }, index) => {
    assert.equal(schema, 1);
    if (index % 2 === 0) assert.equal(version, baselineVersion);
    else {
      const next = /^0\.([1-9]\d*)\.(0|[1-9]\d*)(?:-[\w.-]+)?$/.exec(version);
      assert(next, "候选版本无效");
      assert(
        current
          ? +next[1] > +minor || (next[1] === minor && +next[2] > +patch)
          : next[1] === "41" && next[2] === "0",
        "候选版本与对照版本不匹配",
      );
      assert.equal(version, reports[1].version);
    }
    const quick = [],
      probe = [],
      below = [],
      above = [];
    for (const row of results) {
      const { config, environment, session, transition: t } = row;
      assert(!row.error && row.leftoverCanvas === 0, "异常或残留画布");
      assert(t?.hitMatches && t.zoomHitMatches, "座位命中失败");
      assert.equal(row.mode, "自动");
      const { scale, probe: kind, ...settings } = config;
      assert.equal(settings.seats, 10000);
      assert.equal(settings.policy, "settle");
      assert(kind === undefined || kind === "threshold");
      assert(Math.abs(t.actualScale - scale) < 1e-6, "未达到目标倍率");
      assert(
        environment.userAgent &&
          environment.dpr > 0 &&
          session.backend.backend &&
          session.screen?.width > 0 &&
          session.screen.height > 0,
      );
      const environmentKey = {
        settings,
        environment,
        screen: session.screen,
        backend: session.backend.backend,
      };
      context ??= environmentKey;
      assert.deepEqual(environmentKey, context, "环境或配置不一致");
      assert(
        Number.isFinite(Date.parse(row.time)) &&
          !stamps.has(Date.parse(row.time)),
        "重复或缺失轮次时间",
      );
      stamps.add(Date.parse(row.time));
      assert(
        kind ? [1.64, 1.65, 1.7].includes(scale) : scale === 1.65,
        "非预期倍率",
      );
      if (kind) {
        const sample = t.labelProbe;
        assert(
          sample?.passed === true &&
            Number.isInteger(sample.sampledFrames) &&
            Number.isInteger(sample.validFrames) &&
            sample.validFrames > 0 &&
            sample.validFrames <= sample.sampledFrames,
          "缺少有效中心像素，请使用同版设备页重采",
        );
        if (current) {
          const ink = sample.settledInk;
          assert(
            Number.isInteger(ink) &&
              ink >= 0 &&
              ink <= 61 &&
              ink >= 3 === scale >= 1.65,
            "收敛帧座号像素异常",
          );
          assert(
            Number.isFinite(t.firstHitMs) && t.firstHitMs > 0,
            "缺少中心命中",
          );
        }
        const { centerNumberMs: center, fullDetailMs: full } = sample;
        assert(Number.isFinite(full) && full > 0, "详情未恢复");
        assert(
          scale === 1.64
            ? center === null
            : Number.isFinite(center) && center > 0 && center <= full,
          "中心座号显隐或时序异常",
        );
        if (scale === 1.65) {
          const sweep = sample.sweep;
          assert.deepEqual(
            sweep?.map((v) => v.targetScale),
            [1.7, 1.65, 1.64],
            "缺少连续回落",
          );
          for (const step of sweep) {
            assert(
              step.hitMatches === true &&
                Math.abs(step.actualScale - step.targetScale) < 1e-6,
              "回落倍率或中心命中异常",
            );
            assert(
              Number.isInteger(step.ink) &&
                step.ink >= 0 &&
                step.ink <= 61 &&
                step.ink >= 3 === step.targetScale >= 1.65,
              "回落像素异常",
            );
          }
        }
      }
      assert(
        t.zoomRecoveryBusy === false && t.recoveryWindowBusy === false,
        "恢复窗口未收敛",
      );
      if (!kind) quick.push(row);
      else if (scale === 1.64) below.push(row);
      else if (scale === 1.7) above.push(row);
      else probe.push(row);
    }
    for (const group of [quick, below, probe, above])
      assert.deepEqual(
        group.map((r) => r.trial).sort(),
        [1, 2, 3, 4, 5],
        "快速及三个临界倍率各需要独立五轮",
      );
    const phase = (name) =>
      median(
        quick.map((row) => row.phases.find((p) => p.name === name)?.p95RawMs),
      );
    return {
      ...(current
        ? {
            dragP95Ms: phase("往返拖动"),
            zoomP95Ms: phase("连续缩放"),
            firstHitMs: median(quick.map((r) => r.transition.firstHitMs)),
            belowFullDetailMs: median(
              below.map((r) => r.transition.labelProbe.fullDetailMs),
            ),
            aboveFullDetailMs: median(
              above.map((r) => r.transition.labelProbe.fullDetailMs),
            ),
            aboveCenterNumberMs: median(
              above.map((r) => r.transition.labelProbe.centerNumberMs),
            ),
          }
        : {}),
      mountHitMs: median(quick.map((r) => r.session.mountHitMs)),
      interactionP95Ms: median(
        quick.map((r) =>
          Math.max(
            ...["往返拖动", "连续缩放"].map((name) => {
              const value = r.phases.find((p) => p.name === name)?.p95RawMs;
              assert(Number.isFinite(value) && value > 0, name + " P95 无效");
              return value;
            }),
          ),
        ),
      ),
      centerNumberMs: median(
        probe.map((r) => r.transition.labelProbe?.centerNumberMs),
      ),
      fullDetailMs: median(
        probe.map((r) => r.transition.labelProbe?.fullDetailMs),
      ),
    };
  });
  const rounds = [];
  for (let i = 0; i < samples.length; i += 2) {
    const baseline = samples[i],
      candidate = samples[i + 1];
    const over = Object.keys(baseline).filter(
      (k) => candidate[k] * 10 > baseline[k] * 11,
    );
    rounds.push({ baseline, candidate, over });
  }
  const last = rounds.at(-1).over;
  const status =
    rounds.length === 2 && last.some((k) => rounds[0].over.includes(k))
      ? "blocked"
      : last.length
        ? "retest"
        : "pass";
  return { context, rounds, status };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const result = compareDevice(
    ...process.argv
      .slice(2)
      .map((file) => JSON.parse(readFileSync(file, "utf8"))),
  );
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  if (result.status !== "pass") process.exitCode = 1;
}
