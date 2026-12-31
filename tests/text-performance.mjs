// Compare two builds by setting VENUE_DIST to the baseline dist path.

import { resolve, join } from "node:path";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
  const page = await browser.newPage({
    deviceScaleFactor: 1,
    viewport: { width: 390, height: 844 },
  });
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => !!window.sdk);
  for (const count of [2000, 50000, 100000]) {
    const modes = process.env.VENUE_DIST
      ? ["default"]
      : ["default", "text", "layers"];
    for (const mode of modes) {
      const sample = await page.evaluate(
        async ({ count, mode }) => {
          const custom = mode === "text";
          const { block, toVenueDocument, createSceneViewer } = window.sdk;
          const frame = () => new Promise(requestAnimationFrame);
          const blocks = Array.from({ length: count / 500 }, (_, i) =>
            block(
              "rows",
              "B" + i,
              (i % 5) * 560,
              Math.floor(i / 5) * 520,
              "a",
              {
                id: "b" + i,
                seatNamespace: "s" + i,
                rows: 20,
                cols: 25,
                gap: 20,
                step: 22,
              },
            ),
          );
          const doc = toVenueDocument({
            version: 1,
            id: "p",
            name: "p",
            metersPerUnit: 0.03,
            bands: [{ id: "a", name: "A", color: "#1be0a7" }],
            areas: [{ id: "f", name: "F", elevation: 0, blocks }],
          });
          const id = doc.seats[count / 2 + 262].id;
          let calls = 0,
            peak = 0;
          const start = performance.now();
          const v = createSceneViewer(doc, {
            diagnostics: true,
            profile: "compact",
            lod: { seatLabelPolicy: "settle" },
            ...(custom && {
              theme: { text: { seatNumber: { mode: "external" } } },
              formatText() {
                calls++;
              },
            }),
          });
          let world = 0,
            screen = 0;
          if (mode === "layers") {
            v.registerLayer("pattern", {
              before: "underlay",
              draw(node, f) {
                world++;
                node.x = f.toDraw(1, 1).x;
              },
            });
            v.registerLayer("fixed", {
              space: "screen",
              draw(node, f) {
                screen++;
                node.y = f.height - 24;
              },
            });
          }
          try {
            await v.mount(document.querySelector("main"));
            await frame();
            const mountMs = Math.round(performance.now() - start);
            v.focusSeat(id, { minScale: 2.5, durationMs: 0 });
            const sample = () => {
              const d = v.getRenderDiagnostics();
              peak = Math.max(peak, d.rowTextureBytes);
              if (peak > d.rowTextureLimitBytes) throw Error("row budget");
              return d;
            };
            let frames = 0;
            do {
              await frame();
              frames++;
              if (frames > 60) throw Error("settle timeout");
            } while (
              sample().pendingChunks ||
              sample().seatLabels !== "visible"
            );
            const initialWorld = world;
            const timings = [];
            for (let i = 0; i < 20; i++) {
              v.panBy(i % 2 ? 3 : -3, 0);
              await frame();
              timings.push(sample().cpuFrameMs);
              if (custom) v.projectTextLabels();
            }
            await frame();
            await frame();
            const before = calls;
            if (custom) {
              v.invalidateText({ seatIds: [id] });
              await frame();
              await frame();
              if (
                !v.projectTextLabels().items.length ||
                calls - before !== 1 ||
                calls >= count
              )
                throw Error(JSON.stringify({ calls, before, count }));
            }
            if (
              mode === "layers" &&
              (screen !== 1 ||
                world <= initialWorld ||
                world - initialWorld > 20)
            )
              throw Error(JSON.stringify({ screen, world, initialWorld }));
            return {
              count,
              mode,
              screen,
              worldPan: world - initialWorld,
              mountMs,
              frames,
              p95Cpu: timings.sort((a, b) => a - b)[18],
              peak,
              calls,
              patch: calls - before,
            };
          } finally {
            v.destroy();
          }
        },
        { count, mode },
      );
      console.log(JSON.stringify(sample));
    }
  }
} finally {
  await browser?.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
}
