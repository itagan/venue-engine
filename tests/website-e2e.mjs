import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";

const { version } = JSON.parse(
  await readFile("packages/venue-engine/package.json", "utf8"),
);
const server = await preview({
  configFile: false,
  root: resolve("."),
  base: "/venue-engine/",
  build: { outDir: "_site" },
  preview: { port: 0, host: "127.0.0.1" },
});
let browser;
try {
  const args = ["--enable-unsafe-swiftshader"];
  try {
    browser = await chromium.launch({ channel: "chrome", args });
  } catch {
    browser = await chromium.launch({ args });
  }
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const base = server.resolvedUrls.local[0];
  const ready = async () => {
    await page.locator(".ve-map-host canvas").waitFor({ state: "visible" });
    await page.locator(".ve-live-dot.ready").waitFor({ state: "visible" });
  };
  const verifyViewport = async () => {
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "horizontal overflow",
    );
  };
  await page.goto(base);
  await ready();
  assert.match(await page.locator(".ve-live-meta").textContent(), /1,000|1000/);
  assert.equal(await page.locator(".ve-module").count(), 6);
  assert.match(
    await page.locator(".ve-stability-badge").textContent(),
    /高速迭代中/,
  );
  assert.match(
    await page.locator(".ve-stability-note").textContent(),
    /API 尚未稳定/,
  );
  assert.match(
    await page.locator(".ve-stability-note a").getAttribute("href"),
    /guide\/migration/,
  );

  async function checkReferenceApps(title) {
    assert.equal(await page.locator("#ve-seating-title").textContent(), title);
    const referenceLinks = await page
      .locator(".ve-case-links a")
      .evaluateAll((nodes) =>
        nodes.map((a) => ({ href: a.href, text: a.textContent })),
      );
    assert.deepEqual(
      referenceLinks.map((a) => a.href),
      [
        "https://github.com/itagan/easy-events",
        "https://itagan.github.io/easy-events/",
        "https://itagan.github.io/easy-events/h5/",
        "https://github.com/itagan/smart-seating-platform",
        "https://itagan.github.io/smart-seating-platform/",
        "https://itagan.github.io/smart-seating-platform/h5/",
      ],
    );
    for (const link of referenceLinks) assert.ok(link.text.includes(link.href));
  }
  await checkReferenceApps("智能会场排座平台");

  assert.ok(
    (await page.locator(".ve-version").textContent()).includes(version),
  );
  assert.ok(
    (await page.locator(".ve-install code").textContent()).includes(
      "@itagan/venue-engine@" + version,
    ),
  );
  await verifyViewport();
  const screenshots = process.env.WEBSITE_SCREENSHOTS;
  if (screenshots) {
    await mkdir(screenshots, { recursive: true });
    await page.screenshot({
      path: resolve(screenshots, "venue-desktop.png"),
      fullPage: true,
    });
    await page.screenshot({
      path: resolve(screenshots, "venue-desktop-hero.png"),
    });
  }
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "复制安装命令" }).click();
  assert.match(
    await page.evaluate(() => navigator.clipboard.readText()),
    /^npm install -E @itagan\/venue-engine@/,
  );
  await page.getByRole("button", { name: "选择示例席位" }).click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "1");
  // The focused selected seat is centered; clicking the actual canvas toggles it.
  await page.waitForTimeout(350);
  await page.locator(".ve-map-host canvas").click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "0");
  await page.getByRole("button", { name: "选择示例席位" }).click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "1");
  await page.getByRole("button", { name: "放大", exact: true }).click();
  await page.getByRole("button", { name: "缩小", exact: true }).click();
  await page.getByRole("button", { name: "查看全场" }).click();
  await page.getByRole("button", { name: "清空", exact: true }).click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "0");

  // Switch to a distinct mixed meeting venue with modeled furniture and features.
  await page.getByRole("button", { name: "会务排座", exact: true }).click();
  await ready();
  assert.match(await page.locator(".ve-live-meta").textContent(), /112/);
  assert.match(
    await page.locator(".ve-live-legend").textContent(),
    /模拟已分配/,
  );
  assert.equal(await page.locator(".ve-map-host canvas").count(), 1);
  assert.equal(await page.locator(".ve-picked strong").textContent(), "0");
  if (screenshots)
    await page.screenshot({
      path: resolve(screenshots, "venue-meeting-hero.png"),
    });
  await page.getByRole("button", { name: "选择示例席位" }).click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "1");
  await page.getByRole("button", { name: "演出选座", exact: true }).click();
  await ready();
  assert.match(await page.locator(".ve-live-meta").textContent(), /1,000|1000/);
  assert.equal(await page.locator(".ve-picked strong").textContent(), "0");

  await page.getByRole("button", { name: "空间搭建", exact: true }).click();
  await ready();
  assert.match(
    await page.locator(".ve-live-meta").textContent(),
    /12 展位 · 0 座/,
  );
  assert.equal(await page.locator(".ve-map-host canvas").count(), 1);
  if (screenshots)
    await page.screenshot({
      path: resolve(screenshots, "venue-exhibition-hero.png"),
    });
  // A1 sits at (-13.1m, -8m) inside the centered 38m × 27m room.
  const canvas = page.locator(".ve-map-host canvas");
  const box = await canvas.boundingBox();
  assert.ok(box);
  const metersToPixels = Math.min(
    (box.width - 48) / 38,
    (box.height - 48) / 27,
  );
  await canvas.click({
    position: {
      x: box.width / 2 - 13.1 * metersToPixels,
      y: box.height / 2 - 8 * metersToPixels,
    },
  });
  assert.match(
    await page.locator(".ve-selection-caption").textContent(),
    /展位 A1 · 5.4 × 4.2 m/,
  );
  await page.getByRole("button", { name: "清空", exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "定位展位", exact: true }).click();
  assert.match(
    await page.locator(".ve-selection-caption").textContent(),
    /展位 A1 · 5.4 × 4.2 m/,
  );
  await page.getByRole("button", { name: "隐藏辅助层", exact: true }).click();
  assert.equal(
    await page
      .getByRole("button", { name: "显示辅助层", exact: true })
      .getAttribute("aria-pressed"),
    "false",
  );
  await page.getByRole("button", { name: "显示辅助层", exact: true }).click();
  await page.getByRole("button", { name: "清空", exact: true }).click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "0");
  await page.getByRole("button", { name: "演出选座", exact: true }).click();
  await ready();
  assert.match(await page.locator(".ve-live-meta").textContent(), /1,000|1000/);

  // Route to documentation and back; mounted canvas must be removed.
  await page.getByRole("link", { name: "开始使用", exact: true }).click();
  await page.locator(".VPDoc h1").waitFor();
  assert.equal(await page.locator(".ve-map-host canvas").count(), 0);
  await page.goBack();
  await ready();

  await page.getByRole("link", { name: "了解 SDK 定位与能力" }).click();
  await page.locator(".VPDoc h1").waitFor();
  assert.match(await page.locator(".VPDoc h1").textContent(), /定位与能力/);
  await page.goBack();
  await ready();

  const entries = await page
    .locator(".ve-module, .ve-proof-link")
    .evaluateAll((nodes) => nodes.map((a) => a.href));
  for (const href of entries) {
    const res = await page.request.get(href);
    assert.equal(res.status(), 200, href);
    assert.match(await res.text(), /<html/);
  }

  // Full integrated Playground navigation bypasses VitePress's SPA router.
  await page.locator(".ve-module").first().click();
  await page.locator("#live").waitFor();
  assert.match(page.url(), /workbench\.html\?demo=viewer/);
  await page.goto(new URL("en/", base).href);
  await ready();
  await checkReferenceApps("Smart Seating Platform");
  assert.match(
    await page.locator("#ve-title").textContent(),
    /Build real spaces/,
  );
  assert.equal(await page.locator("html").getAttribute("lang"), "en-US");
  assert.match(
    await page.locator(".ve-stability-badge").textContent(),
    /Active development/,
  );
  assert.match(
    await page.locator(".ve-stability-note").textContent(),
    /APIs are not yet stable/,
  );

  await page
    .getByRole("button", { name: "Select a seat", exact: true })
    .click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "1");
  await verifyViewport();

  await page
    .getByRole("button", { name: "Meeting seating", exact: true })
    .click();
  await ready();
  assert.match(await page.locator(".ve-live-meta").textContent(), /112/);
  assert.match(
    await page.locator(".ve-live-legend").textContent(),
    /Mock assigned/,
  );

  await page.getByRole("button", { name: "Exhibition", exact: true }).click();
  await ready();
  assert.match(
    await page.locator(".ve-live-meta").textContent(),
    /12 booths · 0 seats/,
  );
  await page.getByRole("button", { name: "Focus booth", exact: true }).click();
  assert.match(
    await page.locator(".ve-selection-caption").textContent(),
    /Booth A1/,
  );
  await verifyViewport();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await ready();
  await verifyViewport();
  if (screenshots) {
    await page.screenshot({
      path: resolve(screenshots, "venue-mobile.png"),
      fullPage: true,
    });
    await page.screenshot({
      path: resolve(screenshots, "venue-mobile-hero.png"),
    });
  }
  await page.getByRole("button", { name: "选择示例席位" }).click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "1");
  await page.getByRole("button", { name: "清空", exact: true }).click();
  assert.equal(await page.locator(".ve-picked strong").textContent(), "0");
  await page.getByRole("button", { name: "会务排座", exact: true }).click();
  await ready();
  assert.match(await page.locator(".ve-live-meta").textContent(), /112/);
  await verifyViewport();
  if (screenshots)
    await page.screenshot({
      path: resolve(screenshots, "venue-meeting-mobile.png"),
    });
  await page.getByRole("button", { name: "空间搭建", exact: true }).click();
  await ready();
  await verifyViewport();
  assert.match(
    await page.locator(".ve-live-meta").textContent(),
    /12 展位 · 0 座/,
  );
  if (screenshots)
    await page.screenshot({
      path: resolve(screenshots, "venue-exhibition-mobile.png"),
    });
  await page
    .getByRole("link", { name: "空间搭建接入案例", exact: true })
    .click();
  await page.locator(".VPDoc h1").waitFor();
  assert.match(await page.locator(".VPDoc h1").textContent(), /展位图接入案例/);
  await page.goBack();
  await ready();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await ready();
  await verifyViewport();
  if (screenshots) {
    await page.waitForTimeout(850);
    await page.screenshot({
      path: resolve(screenshots, "venue-dark-mobile.png"),
    });
    await page.locator(".ve-proof").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page
      .locator(".ve-proof")
      .screenshot({ path: resolve(screenshots, "venue-dark-benchmark.png") });
  }
  assert.deepEqual(errors, []);
  console.log(
    "Website: 1000-seat theatre and 112-seat mixed meeting and 12-booth zero-seat exhibition SDK demos, selection, zoom, fit, reset, docs navigation, seven demo/benchmark links, English route, mobile and dark layout passed",
  );
} finally {
  await browser?.close();
  server.httpServer.close();
}
