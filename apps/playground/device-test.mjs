import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { preview } from "vite";
const server = await preview({ preview: { port: 0, host: "127.0.0.1" } });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  // LAN HTTP does not have secure-context APIs.
  await page.addInitScript(() =>
    Object.defineProperty(crypto, "randomUUID", { value: undefined }),
  );
  await page.goto(server.resolvedUrls.local[0] + "device.html");
  const ready = () => page.waitForSelector("#start:enabled");
  const done = () =>
    page.waitForSelector("#report:enabled", { timeout: 120000 });
  const tap = (id) => page.locator("#" + id).tap();
  const choose = async (id, value) => {
    await page.selectOption("#" + id, value);
    await ready();
  };
  async function report() {
    await done();
    await tap("report");
    await tap("raw");
    const text = await page.inputValue("textarea");
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      tap("download"),
    ]);
    assert.equal(await readFile(await file.path(), "utf8"), text);
    await tap("close");
    return JSON.parse(text);
  }
  await ready();
  assert.equal(await page.locator("#map canvas").count(), 1);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const full = process.argv.includes("--full");
  await choose("repeat", "1");
  await choose("suite", full ? "all" : "quick");
  await tap("start");
  const data = await report();
  assert.equal(
    data.version,
    JSON.parse(
      await readFile("../../packages/venue-engine/package.json", "utf8"),
    ).version,
  );
  assert.equal(data.results.length, full ? 24 : 1);
  for (const r of data.results) {
    assert.ok(!r.error, r.error);
    assert.equal(r.transition.hitMatches, true, JSON.stringify(r.transition));
    assert.equal(r.leftoverCanvas, 0);
    assert.equal(r.phases[1].stats.frames, 32);
    assert.equal(r.phases[2].stats.frames, 24);
    assert.equal(r.phases[3].stats.frames, 24);
    assert.equal(r.phases[4].stats.frames, 20);
    assert.equal(r.phases[5].stats.frames, 12);
    assert.equal(r.phases[6].stats.frames, 32);
    assert.ok(r.transition.zoomScale > r.transition.actualScale);
    assert.equal(
      r.transition.zoomHitMatches,
      true,
      JSON.stringify(r.transition),
    );
    for (const p of r.phases.slice(2)) {
      assert.equal(p.timing.length, p.stats.frames);
      for (const [i, t] of p.timing.entries()) {
        assert.equal(t.firstPaintMs !== null, p.paintCalls[i] > 0);
        assert.ok(t.callbackMs >= t.actionEndMs);
        if (t.firstPaintMs !== null)
          assert.ok(
            t.lastPaintMs >= t.firstPaintMs && t.lastPaintMs <= t.callbackMs,
          );
      }
    }
    const timing = r.transition.focusTiming;
    assert.equal(timing.animationRafMs.length, r.phases[0].stats.frames);
    assert.equal(
      timing.animationCallbackMs.length,
      timing.animationRafMs.length,
    );
    assert.ok(timing.viewportRenderedMs.length > 0 && timing.completeMs > 0);
    if (r.config.seats === 10000 && r.config.policy === "settle") {
      if (r.config.scale === 0.8)
        assert.ok(
          Math.max(...r.phases[2].paintCalls) <= 8,
          JSON.stringify(r.phases[2]),
        );
      // Crossing an integer density or the number threshold must not invalidate the viewport.
      assert.ok(
        Math.max(...r.phases[3].paintCalls) < 9,
        JSON.stringify(r.phases[3]),
      );
      assert.equal(r.phases[4].paintCalls.at(-1), 0);
      assert.equal(r.transition.zoomRecoveryBusy, false);
      const idle = r.phases[6];
      if (r.config.scale >= 1.65) {
        const firstDraw = idle.timing.findIndex((t) => t.renderPasses > 0);
        assert.ok(firstDraw >= 0);
        assert.equal(
          idle.paintCalls[firstDraw],
          0,
          "restore cached numbers before resizing",
        );
      }
      assert.equal(idle.timing.at(-1).renderPasses, 0);
      assert.ok(r.phases[6].paintCalls.some((n) => n > 0));
      assert.equal(
        r.phases[1].paintCalls.find((n) => n > 0),
        1,
      );
    }
    assert.ok(r.session.backend.backend);
    for (const p of r.phases) {
      assert.equal(p.stats.frames, p.paintCalls.length);
      assert.equal(
        p.stats.over33_3,
        p.intervalsMs.filter((n) => n > 33.3).length,
      );
    }
  }
  for (const suite of ["threshold", "pitch"]) {
    await tap("clear");
    await choose("suite", suite);
    await tap("start");
    const rows = (await report()).results;
    assert.equal(rows.length, 3);
    for (const row of rows) {
      assert.ok(!row.error, row.error);
      const sample = row.transition.labelProbe;
      assert.ok(
        sample.sampledFrames > 0 && sample.fullDetailMs !== null,
        JSON.stringify(sample),
      );
      assert.ok(sample.passed, JSON.stringify(sample));
      assert.deepEqual(
        sample.sweep.map((v) => v.ink >= 3),
        row.config.scale !== 1.65
          ? []
          : suite === "pitch"
            ? [false, false, false, true, true, true, true, true, false]
            : [true, true, false],
      );
      assert.ok(row.transition.firstHitMs > 0);
      assert.ok(row.session.mountHitMs > 0);
      assert.equal(
        sample.centerNumberMs !== null,
        suite === "pitch" || row.config.scale >= 1.65,
        JSON.stringify({ suite, scale: row.config.scale, sample }),
      );
    }
  }
  await tap("clear");
  await tap("manual");
  await tap("start");
  await page.waitForSelector("body.active");
  await tap("focus");
  await page.waitForTimeout(500);
  const rect = await page.locator("#map").boundingBox();
  await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.waitForTimeout(250);
  await tap("start");
  const manual = (await report()).results[0];
  assert.ok(manual.session.events.some((e) => e.action === "选中"));
  assert.equal(manual.session.selected.length, 1);
  assert.ok(manual.phases[0].stats.frames > 1);
  await tap("auto");
  await choose("suite", "cycle");
  await choose("size", "500");
  await tap("start");
  await done();
  const cycle = (await report()).results.slice(1);
  assert.equal(cycle.length, 20);
  assert.ok(cycle.every((r) => !r.error && r.leftoverCanvas === 0));
  await choose("suite", "zooms");
  await tap("start");
  await page.waitForSelector("body.running");
  await tap("start");
  await done();
  assert.match((await report()).results.at(-1).error, /已停止/);
  assert.equal(await page.locator("#map canvas").count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    "Device lab passed: " +
      data.results.length +
      " transitions, touch, 20 remounts, cancel, JSON export",
  );
} finally {
  await browser.close();
  server.httpServer.close();
}
