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
  const stamps = new Set();
  let context;
  const samples = reports.map(({ schema, version, results }, index) => {
    assert.equal(schema, 1);
    if (index % 2 === 0) assert.equal(version, "0.40.0");
    else {
      assert.match(version, /^0\.41\.0(?:-[\w.-]+)?$/);
      assert.equal(version, reports[1].version);
    }
    const quick = [],
      probe = [];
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
      const current = {
        settings,
        environment,
        screen: session.screen,
        backend: session.backend.backend,
      };
      context ??= current;
      assert.deepEqual(current, context, "环境或配置不一致");
      assert(
        Number.isFinite(Date.parse(row.time)) &&
          !stamps.has(Date.parse(row.time)),
        "重复或缺失轮次时间",
      );
      stamps.add(Date.parse(row.time));
      if (scale !== 1.65) continue;
      assert(
        t.zoomRecoveryBusy === false && t.recoveryWindowBusy === false,
        "恢复窗口未收敛",
      );
      (kind ? probe : quick).push(row);
    }
    for (const group of [quick, probe])
      assert.deepEqual(
        group.map((r) => r.trial).sort(),
        [1, 2, 3, 4, 5],
        "1.65× 需要独立五轮",
      );
    return {
      mountHitMs: median(quick.map((r) => r.session.mountHitMs)),
      interactionP95Ms: median(
        quick.map((r) =>
          Math.max(
            ...["往返拖动", "连续缩放"].map(
              (name) => r.phases.find((p) => p.name === name)?.p95RawMs,
            ),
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
