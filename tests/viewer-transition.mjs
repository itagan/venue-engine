// Compare two builds by setting VENUE_DIST to the baseline dist path.
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = realpathSync(mkdtempSync(join(tmpdir(), "venue-transition-")));
const dist = resolve(process.env.VENUE_DIST ?? "packages/venue-engine/dist");
writeFileSync(
  join(root, "index.html"),
  `<body style="margin:0"><main style="width:390px;height:620px"></main><script type="module" src="/main.js"></script>`,
);
writeFileSync(
  join(root, "main.js"),
  `
import {createSceneViewer} from "/@fs${dist}/profiles.js";
import {block} from "/@fs${dist}/layout.js";
import {toVenueDocument} from "/@fs${dist}/index.js";
window.sdk={createSceneViewer,block,toVenueDocument};
`,
);
const server = await createServer({
  configFile: false,
  root,
  logLevel: "error",
  server: {
    host: "127.0.0.1",
    port: 0,
    fs: { allow: [root, dist, resolve("node_modules")] },
  },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => !!window.sdk);
  for (const n of [500, 2000, 5000, 10000, 30000, 50000]) {
    const row = await page.evaluate(
      async ({ n, offset }) => {
        const { block, toVenueDocument, createSceneViewer } = window.sdk;
        const blocks = Array.from({ length: n / 500 }, (_, i) =>
          block("rows", "B" + i, (i % 5) * 560, Math.floor(i / 5) * 520, "0", {
            id: "b" + i,
            seatNamespace: "s" + i,
            rows: 20,
            cols: 25,
            gap: 20,
            step: 22,
          }),
        );
        const doc = toVenueDocument({
          version: 1,
          id: "p",
          name: "p",
          metersPerUnit: 0.03,
          bands: [{ id: "0", name: "A", color: "#10b981" }],
          areas: [{ id: "f", name: "F", elevation: 0, blocks }],
        });
        const frame = () =>
          new Promise((r) => requestAnimationFrame(() => r(performance.now())));
        let calls = 0,
          seats = 0,
          complete = false,
          mid = 0,
          pre = 0;
        const v = createSceneViewer(doc, {
          profile: "compact",
          onPaint(_, count) {
            if (count) {
              calls++;
              seats += count;
              if (!complete) mid++;
            }
          },
        });
        try {
          await v.mount(document.querySelector("main"));
          await frame();
          await frame();
          const fromOverview = v.textureBudget().overviewBytes > 0;
          calls = seats = mid = 0;
          let last = await frame();
          v.focusSeat(doc.seats[n / 2 + offset].id, {
            minScale: 3,
            durationMs: 260,
            onComplete() {
              complete = true;
            },
          });
          const samples = [];
          for (let i = 0; !complete || pre < 5; i++) {
            if (i > 100) throw Error("animation did not finish");
            if (complete) pre++;
            const t = await frame();
            samples.push(t - last);
            last = t;
          }
          return {
            n,
            fromOverview,
            mid,
            calls,
            seats,
            peak: +Math.max(...samples).toFixed(1),
            over33: samples.filter((ms) => ms > 33).length,
            rows: v.textureBudget().rowBytes,
          };
        } finally {
          v.destroy();
        }
      },
      { n, offset: Number(process.env.SEAT_OFFSET ?? 0) },
    );
    console.log(JSON.stringify(row));
    assert.ok(row.calls > 0);
    if (!process.env.VENUE_DIST && row.fromOverview) assert.equal(row.mid, 0);
  }
} finally {
  await browser?.close();
  await server.close();
}
