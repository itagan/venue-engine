// Run against built SDK workspaces. No application dependencies or pixel readbacks
// in the timing loop. tests/viewer-transition.mjs independently checks actual ink.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright";

const root = resolve(process.env.VENUE_PROJECT ?? ".");
const rounds = Number(process.env.ROUNDS ?? 3);
const sizes = (process.env.SIZES ?? "500,2000,10000,60000,100000")
  .split(",")
  .map(Number);
const software = process.env.SWIFT === "1";
function bundle(root) {
  return buildSync({
    stdin: {
      resolveDir: root,
      contents: `
 import {block} from "@itagan/venue-engine/layout";
 import {toVenueDocument,getSeatPitchStats} from "@itagan/venue-engine";
 import {createSceneViewer} from "@itagan/venue-engine/profiles";
 window.sdk={getSeatPitchStats,block,toVenueDocument,createSceneViewer};`,
    },
    bundle: true,
    write: false,
    logLevel: "error",
  }).outputFiles[0].text;
}
const builds = [bundle(root)];
if (process.env.BASELINE) builds.unshift(bundle(resolve(process.env.BASELINE)));
const browser = await chromium.launch({
  channel: "chrome",
  args: software
    ? [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ]
    : [],
});
try {
  for (const n of sizes)
    for (let trial = 0; trial < rounds; trial++)
      for (const version of trial % 2
        ? [...builds.keys()].reverse()
        : builds.keys()) {
        const landscape = process.env.LANDSCAPE === "1";
        const page = await browser.newPage({
          viewport: landscape
            ? { width: 844, height: 390 }
            : { width: 390, height: 844 },
          deviceScaleFactor: 2,
          hasTouch: true,
          isMobile: true,
        });
        await page.setContent(
          `<style>body{margin:0}</style><main style="${landscape ? "width:844px;height:390px" : "width:390px;height:620px"}"></main>`,
        );
        await page.addScriptTag({ content: builds[version] });
        const result = await page.evaluate(
          async ({ n, trace, letters, legacy, mixed, chinese }) => {
            const { block, toVenueDocument, createSceneViewer } = window.sdk;
            const cols = Math.ceil(Math.sqrt(n / 500));
            const blocks = Array.from({ length: Math.ceil(n / 500) }, (_, i) =>
              block(
                "rows",
                "B" + i,
                (i % cols) * 580 + 300,
                Math.floor(i / cols) * 520 + 260,
                "a",
                {
                  id: "b" + i,
                  rows: 20,
                  letters,
                  cols: 25,
                  step: 22,
                  gap: 20,
                  seatNamespace: "ns" + i,
                },
              ),
            );
            let doc = toVenueDocument({
              version: 1,
              id: "bench",
              name: "Benchmark",
              metersPerUnit: 0.05,
              bands: [{ id: "a", name: "A", color: "#3b82f6" }],
              areas: [{ id: "f1", name: "F1", elevation: 0, blocks }],
            });
            if (mixed || chinese) {
              for (const seat of doc.seats) {
                const label =
                  chinese || seat.rowIndex % 2
                    ? "第" + seat.rowLabel + "排"
                    : "K" + seat.rowLabel;
                seat.rowLabel = seat.autoRow = label;
              }
            }
            // Also test the previous wire order instead of measuring generated plans alone.
            if (legacy) {
              doc = JSON.parse(
                JSON.stringify(doc, (key, v) =>
                  key === "position" ? { x: v.x, y: v.y, z: v.z } : v,
                ),
              );
            }

            const t = performance.now();
            const stats = window.sdk.getSeatPitchStats(doc);
            const pitchMs = performance.now() - t;
            const mountStart = performance.now();
            const viewer = createSceneViewer(doc, {
              profile: "compact",
              maxResolution: 2,
              diagnostics: true,
              lod: {
                showRowLabels: true,
                seatLabelPolicy: "settle",
                deferDetailDuringTransition: true,
                detailLabelMinScale: 1.65,
              },
            });
            const constructMs = performance.now() - mountStart;
            const frame = () =>
              new Promise((resolve) => requestAnimationFrame(resolve));
            try {
              await viewer.mount(document.querySelector("main"));
              const mountMs = performance.now() - mountStart;
              viewer.fit({ padding: 12 });
              await new Promise((resolve) => setTimeout(resolve, 150));
              const gl = document.querySelector("canvas").getContext("webgl2");
              const ext = gl?.getExtension("WEBGL_debug_renderer_info");
              const renderer = ext
                ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
                : "unknown";
              let last = await frame(),
                end,
                settle,
                visible,
                complete;
              const frames = [];
              // Opt-in only. WebGL call time measures submission, not GPU completion.
              let calls;
              if (trace) {
                calls = {};
                for (const name of [
                  "texImage2D",
                  "texSubImage2D",
                  "drawElements",
                  "drawArrays",
                  "bufferData",
                  "compileShader",
                  "linkProgram",
                  "deleteTexture",
                  "readPixels",
                  "getProgramParameter",
                  "getError",
                  "getParameter",
                  "flush",
                  "finish",
                ]) {
                  const original = gl[name];
                  gl[name] = function (...args) {
                    const t = performance.now();
                    const result = original.apply(this, args);
                    const arr = (calls[name] ??= [0, 0]);
                    arr[0]++;
                    arr[1] += performance.now() - t;
                    return result;
                  };
                }
              }
              let settles = 0;
              const stop = viewer.onSettle(() => {
                if (
                  end !== undefined &&
                  !viewer.getRenderDiagnostics().pendingChunks
                ) {
                  settles++;
                  settle ??= performance.now() - end;
                }
              });
              const started = performance.now();
              viewer.focusSeat(doc.seats[Math.floor(doc.seats.length / 2)].id, {
                minScale: 1.75,
                durationMs: 260,
                onComplete: () => {
                  end = performance.now();
                },
              });
              for (let i = 0; i < 180; i++) {
                const t = await frame();
                const d = viewer.getRenderDiagnostics();
                if (
                  !Number.isFinite(d.cpuFrameMs) ||
                  !Number.isFinite(d.cpuDetailMs)
                )
                  throw new Error("Missing CPU diagnostics");
                frames.push([
                  end === undefined ? "animation" : "recovery",
                  t - last,
                  d.cpuFrameMs,
                  d.cpuDetailMs,
                  d.paintedSeats,
                  d.pendingChunks,
                  d.rowTextureBytes,
                  d.seatLabels,
                  d.detailMode,
                  d.rowTextureWrites,
                  d.rowTextureWritePixels,
                  d.vectorChunks,
                  ...(trace ? [calls] : []),
                ]);
                if (trace) calls = {};
                last = t;
                if (end !== undefined && d.seatLabels === "visible") {
                  visible ??= performance.now() - end;
                  if (!d.pendingChunks) complete ??= performance.now() - end;
                  if (
                    complete !== undefined &&
                    settle !== undefined &&
                    performance.now() - end > settle + 100
                  )
                    break;
                }
              }
              stop();
              const scale = viewer.getViewportMetrics().scale;
              const rail = [];
              const options = {
                anchor: "viewport-left",
                floorId: viewer.floorId,
                seatPitchMeters: 1,
                minHeight: 14,
                maxHeight: 48,
                minGapPx: 2,
              };
              for (const mode of ["fixed", "pan"])
                for (let i = 0; i < 12; i++) {
                  if (mode === "pan") {
                    viewer.panBy(i < 6 ? 4 : -4, 2);
                    await frame();
                  }
                  const start = performance.now(),
                    items = viewer.projectRowRail(options);
                  rail.push([mode, performance.now() - start, items.length]);
                }
              const distribution = frames
                .map((f) => f[1])
                .sort((a, b) => a - b);
              const percentile = (q) =>
                distribution[Math.ceil(q * distribution.length) - 1];
              return {
                renderer,
                settles,
                constructMs,
                mountMs,
                animationMs: end - started,
                pitchMs,
                stats,
                scale,
                settle,
                visible,
                complete,
                p95: percentile(0.95),
                p99: percentile(0.99),
                long: distribution.filter((t) => t > 50).length,
                frames,
                rail,
              };
            } finally {
              viewer.destroy();
            }
          },
          {
            n,
            letters: process.env.LETTERS === "1",
            legacy: process.env.LEGACY === "1",
            mixed: process.env.MIXED === "1",
            chinese: process.env.CHINESE === "1",
            trace: process.env.TRACE_GL === "1",
          },
        );
        await page.close();
        assert.ok(
          Number.isFinite(result.complete) &&
            Number.isFinite(result.settle) &&
            Math.abs(result.scale - 1.75) < 1e-5 &&
            result.stats?.sampleCount > 0,
          "Unexpected scale or recovery timeout: " +
            JSON.stringify({
              n,
              trial,
              version,
              scale: result.scale,
              settle: result.settle,
            }),
        );
        assert.ok(
          result.rail.length === 24 &&
            result.rail[0][2] > 0 &&
            result.rail.slice(0, 12).every((r) => r[2] === result.rail[0][2]),
          "Empty or unstable fixed rail",
        );
        assert.equal(
          result.settles,
          1,
          "Expected exactly one completed recovery",
        );
        assert.ok(result.frames.every((f) => f[6] <= 12 * 1024 * 1024));
        console.log(
          JSON.stringify({
            n,
            trial,
            version,
            letters: process.env.LETTERS === "1",
            legacy: process.env.LEGACY === "1",
            mixed: process.env.MIXED === "1",
            chinese: process.env.CHINESE === "1",
            landscape,
            chrome: browser.version(),
            ...result,
          }),
        );
      }
} finally {
  await browser.close();
}
