import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

const server = await preview({
  root: fileURLToPath(new URL(".", import.meta.url)),
  preview: { port: 0, host: "127.0.0.1" },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const base = server.resolvedUrls.local[0];
  const locator = (id) => page.locator("#" + id);
  const click = (id) => locator(id).click();

  await page.goto(base);
  const links = await page
    .locator(".card")
    .evaluateAll((cards) => cards.map((card) => card.href));
  assert.equal(links.length, 6);
  for (const link of links) {
    await page.goto(link);
    const demo = new URL(link).searchParams.get("demo");
    if (demo === "commands" || demo === "feed") {
      await locator(demo).waitFor({ state: "visible" });
    } else {
      await page.waitForFunction(
        () =>
          document.querySelector("#live").textContent.includes("就绪") ||
          document.querySelector("#live").textContent.includes("降级"),
      );
      assert.equal(await locator("metrics").isVisible(), false);
    }
    if (demo === "editor") {
      assert.equal(await locator("mode").textContent(), "绘制工具");
      assert.ok(await locator("preflight").isVisible());
    }
    if (demo === "three") {
      await click("three-stock");
      assert.match(await locator("message").textContent(), /已售/);
      await click("view");
      await locator("selected").waitFor({ state: "visible" });
      await click("resetState");
      assert.match(await locator("message").textContent(), /已清空/);
    }
    if (demo === "seating") {
      assert.equal(await locator("count").textContent(), "120 座");
      await click("simSold");
      await click("rec3");
      assert.equal(await locator("selected").textContent(), "3");
    }
    if (demo === "commands") {
      await click("preview");
      assert.equal(await locator("revision").textContent(), "7");
      assert.equal(await locator("draft").textContent(), "1.00");
      await click("commit");
      assert.equal(await locator("revision").textContent(), "8");
      await click("undo");
      assert.equal(await locator("revision").textContent(), "9");
      assert.equal(await locator("position").textContent(), "0.00");
      await click("redo");
      await click("replay");
      assert.equal(await locator("revision").textContent(), "10");
      assert.match(
        await locator("command-status").textContent(),
        /REVISION_MISMATCH/,
      );
    }
    if (demo === "feed") {
      for (let index = 0; index < 8; index++) await click("advance");
      assert.deepEqual(
        await page.locator("#feed-log td:nth-child(2)").allTextContents(),
        [
          "applied",
          "applied",
          "resync",
          "resync",
          "resync",
          "applied",
          "stale",
          "applied",
        ],
      );
      assert.deepEqual(
        await page.locator("#feed-log td:last-child").allTextContents(),
        ["可用", "预留", "预留", "预留", "预留", "已售", "已售", "可用"],
      );
      assert.match(await locator("feed-status").textContent(), /补拉通知 1 次/);
      await click("reset-feed");
      assert.equal(await page.locator("#feed-log tr").count(), 0);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of [base, ...links]) {
    await page.goto(url);
    await page.locator("main").waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      url,
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    "Playground gallery: six modules, session history, feed recovery and mobile layout passed",
  );
} finally {
  await browser.close();
  server.httpServer.close();
}
