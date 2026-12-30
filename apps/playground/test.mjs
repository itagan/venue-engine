import { chromium } from "playwright";
import { preview } from "vite";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const server = await preview({
  root: fileURLToPath(new URL(".", import.meta.url)),
  preview: { port: 0, host: "127.0.0.1" },
});
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  hasTouch: true,
});
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message);
});
page.setDefaultTimeout(20000);
const $ = (s) => page.locator("#" + s);
const click = (s) => $(s).click();
const ready = () => page.waitForSelector("#run:enabled");
const snap = async (name) => {
  await page.screenshot({
    path: "test-results/" + name + ".png",
    fullPage: true,
  });
};
const frames = () =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
      ),
  );
try {
  await page.goto(new URL("workbench.html", server.resolvedUrls.local[0]).href);
  await ready();
  await snap("playground");
  if (process.argv.includes("--bench")) {
    for (const n of [1000, 10000, 50000, 100000]) {
      if (n !== 1000) await $("size").selectOption(String(n));
      await ready();
      assert.equal(
        await $("count").textContent(),
        n.toLocaleString("en-US") + " 座",
      );
      await click("run");
      await page.waitForSelector("#export:enabled", { timeout: 90000 });
      const download = page.waitForEvent("download");
      await click("export");
      const file = await download;
      const { readFile } = await import("node:fs/promises");
      const result = JSON.parse(await readFile(await file.path(), "utf8"));
      assert.equal(result.seats, n);
      assert.equal(result.pan.samples.length, 36);
      assert.equal(result.scale.samples.length, 36);
      assert.equal(result.pick.samples.length, 30);
      for (const key of ["pan", "scale", "pick"]) delete result[key].samples;
      console.log(JSON.stringify(result));
      await snap("bench-" + n);
    }
  } else {
    const rect = await $("map").boundingBox();
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    await click("focus");
    await frames();
    await page.mouse.click(x, y);
    assert.equal(await $("selected").textContent(), "1");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 15, { steps: 6 });
    await page.mouse.up();
    assert.equal(await $("selected").textContent(), "1");
    await click("clear");
    await click("all");
    await click("edit");
    await page.waitForSelector("#undo:enabled");
    await page.locator('[data-tool="rows"]').click();
    await page.mouse.move(x - 70, y);
    await page.mouse.down();
    await page.mouse.move(x + 70, y + 30, { steps: 8 });
    await page.mouse.up();
    assert.notEqual(await $("count").textContent(), "1,000 座");
    await click("undo");
    assert.equal(await $("count").textContent(), "1,000 座");
    await click("view");
    await ready();
    await page.setViewportSize({ width: 390, height: 844 });
    await frames();
    await frames();
    await snap("mobile");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      390,
    );
    await click("focus");
    await frames();
    const r = await $("map").boundingBox();
    const a = Math.round(r.x + r.width / 2),
      b = Math.round(r.y + r.height / 2);
    await page.touchscreen.tap(a, b);
    assert.equal(await $("selected").textContent(), "1");
    await click("clear");
    const client = await page.context().newCDPSession(page);
    const touch = (type, ...xs) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: xs.map((x, id) => ({ x, y: b, id })),
      });
    async function pinch() {
      const before = parseInt(await $("zoom").textContent());
      await touch("touchStart", a - 28, a + 28);
      await touch("touchMove", a - 72, a + 72);
      await touch("touchEnd");
      await frames();
      assert.ok(parseInt(await $("zoom").textContent()) > before);
    }
    await pinch();
    assert.equal(await $("selected").textContent(), "0");
    await touch("touchStart", a);
    await touch("touchMove", a + 26);
    await touch("touchCancel");
    assert.equal(await $("selected").textContent(), "0");
    await click("edit");
    await page.waitForSelector("#undo:enabled");
    await page.locator('[data-tool="rows"]').click();
    await frames();
    await pinch();
    await touch("touchStart", a - 50);
    await touch("touchMove", a - 15);
    await touch("touchStart", a - 15, a + 35);
    await touch("touchMove", a - 35, a + 55);
    await touch("touchEnd");
    await frames();
    assert.equal(await $("count").textContent(), "1,000 座");
    await click("view");
    await ready();
    await click("run");
    await page.waitForSelector("#export:enabled");
    console.log(
      "Playground: mouse select, drag, editor undo, mobile tap, pinch/cancel and metrics passed",
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.httpServer.close();
}
