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
  const compare = process.env.COMPARE === "1";
  const page = await browser.newPage({
    deviceScaleFactor: compare ? 2 : 1,
    hasTouch: compare,
    viewport: { width: 390, height: 844 },
  });
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => !!window.sdk);
  const sizes = compare
    ? [10000, 30000, 60000]
    : [500, 2000, 5000, 10000, 30000, 50000];
  for (const scale of compare ? [3, 1.1, 0.8] : [3])
    for (let trial = 0; trial < (compare ? 3 : 1); trial++)
      for (const n of sizes) {
        const row = await page.evaluate(
          async ({ n, scale, compare, offset, checkDiagnostics }) => {
            const { block, toVenueDocument, createSceneViewer } = window.sdk;
            const blocks = Array.from({ length: n / 500 }, (_, i) =>
              block(
                "rows",
                "B" + i,
                (i % 5) * 560,
                Math.floor(i / 5) * 520,
                "0",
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
              bands: [{ id: "0", name: "A", color: "#10b981" }],
              areas: [{ id: "f", name: "F", elevation: 0, blocks }],
            });
            const frame = () =>
              new Promise((r) =>
                requestAnimationFrame(() => r(performance.now())),
              );
            let calls = 0,
              seats = 0,
              complete = false,
              mid = 0,
              pre = 0;
            const v = createSceneViewer(doc, {
              profile: "compact",
              cacheBudget: compare ? undefined : { releaseInactive: true },
              ...(checkDiagnostics && n === 2000 ? { diagnostics: true } : {}),
              lod: compare
                ? { seatLabelPolicy: "settle", detailLabelMinScale: 1.65 }
                : undefined,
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
              if (checkDiagnostics) {
                const initial = v.getRenderDiagnostics();
                if (n === 2000) {
                  if (
                    !fromOverview ||
                    initial?.detailMode !== "overview" ||
                    initial.seatLabels !== "hidden" ||
                    initial.pendingChunks
                  )
                    throw Error("overview diagnostic mismatch");
                } else if (initial)
                  throw Error("diagnostics unexpectedly enabled");
              }
              calls = seats = mid = 0;
              let last = await frame(),
                end,
                lastPaint;
              const batches = [];
              v.focusSeat(doc.seats[n / 2 + offset].id, {
                minScale: scale,
                durationMs: 260,
                onComplete() {
                  complete = true;
                  end = performance.now();
                },
              });
              const samples = [];
              for (let i = 0; !complete || pre < (compare ? 32 : 12); i++) {
                if (i > 100) throw Error("animation did not finish");
                if (complete) pre++;
                const before = calls;
                const t = await frame();
                if (calls > before && complete) {
                  batches.push(calls - before);
                  lastPaint = t - end;
                }
                samples.push(t - last);
                last = t;
              }
              const total = calls,
                paintedSeats = seats,
                rows = v.textureBudget().rowBytes;
              if (!compare && n === 10000 && !offset) {
                // End at a higher density. The current frame must reuse valid content,
                // then converge progressively without an overview flash.
                calls = 0;
                v.scale(1.04);
                await frame();
                if (calls >= total) throw Error("zoom invalidated all detail");
                const zoomCalls = calls;
                let lastBatch = 0;
                for (let i = 0; i < 24; i++) {
                  const before = calls;
                  await frame();
                  lastBatch = calls - before;
                  if (lastBatch > 3 || v.textureBudget().overviewBytes)
                    throw Error("unbounded refinement or atlas flash");
                }
                if (calls === zoomCalls || lastBatch)
                  throw Error("density did not settle");
                v.fit();
                await frame();
                await frame();
                calls = 0;
                const id = doc.seats[n / 2].id;
                v.focusSeat(id, { minScale: 3, durationMs: 120 });
                for (let i = 0; i < 30 && !calls; i++) await frame();
                if (!calls || calls >= total)
                  throw Error("expected partial detail");
                const interrupted = calls;
                v.select([id]);
                v.fit();
                for (let i = 0; i < 6; i++) await frame();
                if (
                  calls !== interrupted ||
                  !Array.from(v.selection).includes(id)
                )
                  throw Error("stale detail after fit or lost selection");
              }
              return {
                n,
                scale,
                fromOverview,
                batches,
                restoreMs:
                  lastPaint === undefined ? null : +lastPaint.toFixed(1),
                animMax: +Math.max(...samples.slice(0, -pre)).toFixed(1),
                postMax: +Math.max(...samples.slice(-pre)).toFixed(1),
                mid,
                calls: total,
                seats: paintedSeats,
                peak: +Math.max(...samples).toFixed(1),
                over33: samples.filter((ms) => ms > 33).length,
                rows,
              };
            } finally {
              v.destroy();
            }
          },
          {
            n,
            scale,
            compare,
            offset: Number(process.env.SEAT_OFFSET ?? 0),
            checkDiagnostics:
              !compare && !process.env.SEAT_OFFSET && !process.env.VENUE_DIST,
          },
        );
        console.log(JSON.stringify(row));
        assert.ok(row.calls > 0);
        if (!process.env.VENUE_DIST && row.fromOverview) {
          assert.equal(row.mid, 0);
          assert.ok(row.batches.length > 1);
          assert.equal(row.batches[0], 1);
          assert.ok(Math.max(...row.batches) <= (scale === 3 ? 5 : 14));
          assert.equal(
            row.calls,
            row.batches.reduce((a, b) => a + b, 0),
          );
          if (n === 10000 && scale === 3 && !process.env.SEAT_OFFSET)
            assert.equal(row.calls, 15);
        }
      }
  if (!compare && !process.env.VENUE_DIST) {
    // Capture in the viewport notification, while the WebGL drawing buffer is valid.
    const samples = await page.evaluate(async () => {
      const { block, toVenueDocument, createSceneViewer } = window.sdk;
      const host = document.querySelector("main");
      async function probe(
        showRowLabels,
        mirrored,
        override = false,
        vectorOnly = false,
      ) {
        const section = block("rows", "Rows", 0, 0, "0", {
          id: "b",
          seatNamespace: "s",
          rows: 20,
          cols: 25,
          gap: 20,
          step: 22,
          stadiumId: showRowLabels ? undefined : "stadium",
          mirrored,
        });
        const doc = toVenueDocument({
          version: 1,
          id: "p",
          name: "p",
          metersPerUnit: 0.03,
          bands: [{ id: "0", name: "A", color: "#10b981" }],
          areas: [{ id: "f", name: "F", elevation: 0, blocks: [section] }],
        });
        let paints = 0;
        const v = createSceneViewer(doc, {
          onPaint: () => {
            paints++;
          },
          profile: "compact",
          diagnostics: true,
          ...(vectorOnly ? { cacheBudget: { rowBytes: 0 } } : {}),
          theme: { background: "#ffffff" },
          lod: {
            seatLabelPolicy: "settle",
            ...(override
              ? { hideSeatLabelsDuring: { pan: true, zoom: false } }
              : {}),
          },
        });
        try {
          if (v.getRenderDiagnostics()) throw Error("sample before mount");
          await v.mount(host);
          await new Promise(requestAnimationFrame);
          const ctx = document.createElement("canvas").getContext("2d");
          ctx.canvas.width = ctx.canvas.height = 40;
          let ink = 0;
          v.onViewportChange(() => {
            const canvas = host.querySelector("canvas");
            ctx.drawImage(
              canvas,
              canvas.width / 2 + (mirrored ? 72 : -72) - 20,
              canvas.height / 2 - 20,
              40,
              40,
              0,
              0,
              40,
              40,
            );
            ink = ctx
              .getImageData(0, 0, 40, 40)
              .data.filter((value, i) => i % 4 === 0 && value < 200).length;
          });
          v.focusSeat(doc.seats[0].id, { minScale: 3 });
          await new Promise(requestAnimationFrame);
          const result = { ink, bytes: v.textureBudget().rowBytes };
          const sample = v.getRenderDiagnostics();
          if (
            !sample ||
            v.getRenderDiagnostics() !== sample ||
            !Object.isFrozen(sample) ||
            sample.rowTextureBytes !== result.bytes ||
            sample.cpuFrameMs < sample.cpuDetailMs ||
            sample.seatLabels !== "visible"
          )
            throw Error(
              "detail diagnostic mismatch: " + JSON.stringify(sample),
            );
          if (vectorOnly) {
            if (
              sample.detailMode !== "vector" ||
              sample.vectorChunks < 1 ||
              sample.rowTextureLimitBytes !== 0
            )
              throw Error("vector diagnostic mismatch");
            return result;
          }
          if (sample.detailMode !== "rowRaster" || sample.rowRasterChunks < 1)
            throw Error(
              "row raster diagnostic mismatch: " + JSON.stringify(sample),
            );
          if (showRowLabels && !mirrored) {
            const canvas = host.querySelector("canvas");
            const frame = () => new Promise(requestAnimationFrame);
            if (!override) {
              v.select([doc.seats[0].id]);
              await frame();
              const selected = v.getRenderDiagnostics();
              if (
                selected?.detailMode !== "mixed" ||
                !selected.rowRasterChunks ||
                !selected.vectorChunks
              )
                throw Error(
                  "mixed diagnostic mismatch: " + JSON.stringify(selected),
                );
              v.select([]);
              await frame();
            }
            // Read inside the render notification. Changing marquee settings to
            // force a render would cancel the touches under test.
            function readContrast(dx, size) {
              ctx.drawImage(
                canvas,
                canvas.width / 2 + dx - size / 2,
                canvas.height / 2 - size / 2,
                size,
                size,
                0,
                0,
                size,
                size,
              );
              const colors = ctx.getImageData(0, 0, size, size).data;
              let min = 255;
              let max = 0;
              for (let i = 1; i < colors.length; i += 4) {
                min = Math.min(min, colors[i]);
                max = Math.max(max, colors[i]);
              }
              return max - min;
            }
            async function contrast(dx = 0) {
              let ink;
              const off = v.onViewportChange(() => {
                ink = readContrast(dx, 28);
              });
              v.invalidate();
              await frame();
              off();
              if (ink === undefined) throw Error("missing viewport sample");
              return ink;
            }
            // Read the digit at its translated position before the settle timer fires.
            const pointer = (type, id, dx, pointerType = "touch") => {
              const box = canvas.getBoundingClientRect();
              canvas.dispatchEvent(
                new PointerEvent("pointer" + type, {
                  bubbles: true,
                  pointerId: id,
                  pointerType,
                  button: 0,
                  clientX: box.left + box.width / 2 + dx,
                  clientY: box.top + box.height / 2,
                }),
              );
            };
            const visible = async (dx, label) => {
              if ((await contrast(dx)) < 60)
                throw Error("missing digit during " + label);
            };
            if (override) {
              v.panBy(12, 0);
              if ((await contrast(12)) > 10)
                throw Error("pan override ignored");
              v.panBy(-12, 0);
              v.scale(1.2);
              await visible(0, "zoom override");
              return result;
            }
            v.panBy(12, 0);
            await visible(12, "panBy");
            v.panBy(-12, 0);
            await visible(0, "return pan");
            for (const kind of ["touch", "mouse"]) {
              pointer("down", 1, 0, kind);
              pointer("move", 1, 12, kind);
              await visible(12, kind);
              pointer("move", 1, 0, kind);
              pointer("up", 1, 0, kind);
              await visible(0, kind + " return");
            }
            pointer("down", 1, -50);
            pointer("down", 2, 50);
            pointer("move", 1, -38);
            pointer("move", 2, 62);
            await visible(12, "two-finger pan");
            pointer("move", 1, -60);
            pointer("move", 2, 60);
            await visible(0, "pinch zoom");
            pointer("up", 2, 60);
            pointer("move", 1, -48);
            await visible(12, "pinch to single finger");
            pointer("up", 1, -48);
            v.focusSeat(doc.seats[0].id, { minScale: 3 });
            await frame();
            const box = canvas.getBoundingClientRect();
            canvas.dispatchEvent(
              new WheelEvent("wheel", {
                cancelable: true,
                deltaY: -90,
                clientX: box.left + box.width / 2,
                clientY: box.top + box.height / 2,
              }),
            );
            await visible(0, "wheel zoom");
            v.focusSeat(doc.seats[0].id, { minScale: 3 });
            await frame();
            const cachedPaints = paints;
            const digitFrames = [];
            const off = v.onViewportChange(() => {
              digitFrames.push(readContrast(0, 20));
            });
            await new Promise((onComplete) => {
              v.focusSeat(doc.seats[0].id, {
                minScale: 4,
                durationMs: 240,
                onComplete,
              });
            });
            off();
            if (paints !== cachedPaints)
              throw Error("warm focus animation repainted detail");
            if (digitFrames.length < 2 || digitFrames.some((ink) => ink < 60))
              throw Error(
                "digits flickered during focus animation: " + digitFrames,
              );
            v.scale(1.5);
            await visible(0, "scale zoom");
            for (let i = 0; i < 30; i++) await frame();
            if ((await contrast()) < 60)
              throw Error("digits missing after raster to vector transition");
            v.scale(0.5);
            await frame();
            v.patchSeatStates([[doc.seats[0].id, { color: "#000000" }]]);
            for (let i = 0; i < 30; i++) await frame();
            if ((await contrast()) < 180)
              throw Error("stale digit ink after a mid-zoom patch");
          }
          return result;
        } finally {
          v.destroy();
        }
      }
      return [
        await probe(true, false),
        await probe(false, false),
        await probe(true, true),
        await probe(true, false, true),
        await probe(true, false, false, true),
      ];
    });
    console.log("Compact row label samples", samples);
    assert.ok(samples[0].bytes > 0 && samples[0].ink > 10);
    assert.equal(samples[1].ink, 0);
    assert.ok(samples[2].ink > 10);
  }
} finally {
  await browser?.close();
  await server.close();
}
