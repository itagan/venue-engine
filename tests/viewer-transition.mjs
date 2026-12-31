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
  const diagnosticPairs = process.env.COMPARE_DIAGNOSTICS === "1";
  const compare = diagnosticPairs || process.env.COMPARE === "1";
  const centerOnly = process.env.CENTER_ONLY === "1";
  const page = await browser.newPage({
    deviceScaleFactor: compare || centerOnly ? 2 : 1,
    hasTouch: compare || centerOnly,
    viewport: { width: 390, height: 844 },
  });
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => !!window.sdk);
  if (centerOnly || (!compare && !process.env.VENUE_DIST)) {
    const results = await page.evaluate(
      async ({ trials, blockCount, budget, grid, threshold }) => {
        const { block, toVenueDocument, createSceneViewer } = window.sdk;
        const host = document.querySelector("main");
        const frame = () => new Promise(requestAnimationFrame);
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.canvas.width = ctx.canvas.height = 8;
        const samples = [];
        for (const { scale, trial, warm, warmFrom = 1.49 } of trials) {
          // Angled blocks have overlapping chunk bounding boxes. Sample the
          // actual focus seat, independent of paints elsewhere in its entity.
          const blocks = Array.from({ length: blockCount }, (_, i) =>
            block(
              "rows",
              "B" + i,
              grid ? (i % 5) * 560 : (i % 2) * 720,
              grid ? Math.floor(i / 5) * 520 : Math.floor(i / 2) * 720,
              "a",
              {
                id: "b" + i,
                seatNamespace: "s" + i,
                rows: 20,
                cols: 25,
                gap: 20,
                step: 22,
                rotation: grid ? 0 : 38,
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
          const seat =
            doc.seats[
              grid ? doc.seats.length / 2 : 1000 + (trial % 3) * 50 + 18
            ];
          const viewer = createSceneViewer(doc, {
            diagnostics: true,
            ...(threshold && { maxResolution: 2 }),
            profile: "compact",
            lod: {
              seatLabelPolicy: "settle",
              detailLabelMinScale: 1.65,
              ...(budget !== undefined ? { chunkPaintBudgetMs: budget } : {}),
            },
            theme: { seat: { labelColor: "#000000" }, background: "#ffffff" },
          });
          try {
            await viewer.mount(host);
            await frame();
            if (grid && !threshold) {
              viewer.focusSeat(seat.id, {
                minScale: Math.max(1.65, scale),
                durationMs: 0,
              });
              await frame();
              await frame();
              viewer.fit({ durationMs: 0 });
              await frame();
              await frame();
              await frame();
            }
            if (warm) {
              viewer.focusSeat(seat.id, {
                minScale: warmFrom,
                ...(scale === 3 ? { durationMs: 0 } : {}),
              });
              await frame();
              if (scale === 3) {
                // Require a cache hit at the requested density before timing.
                // Mixed raster/vector frames may retain a hidden atlas.
                const ready = () => {
                  const d = viewer.getRenderDiagnostics();
                  return (
                    d?.pendingChunks === 0 &&
                    d.seatLabels === "visible" &&
                    d.rowRasterChunks > 0 &&
                    d.rowTextureWrites === 0 &&
                    d.paintedChunks === 0 &&
                    Math.abs(viewer.getViewportMetrics().scale - warmFrom) <
                      1e-6
                  );
                };
                for (let i = 0; i < 60 && !ready(); i++) {
                  viewer.invalidate();
                  await frame();
                }
                if (!ready())
                  throw Error(
                    JSON.stringify([
                      viewer.getRenderDiagnostics(),
                      viewer.textureBudget(),
                    ]),
                  );
              }
            }
            const canvas = host.querySelector("canvas");
            const initialMode = viewer.getRenderDiagnostics()?.detailMode;
            const counts = [];
            let validFrames = 0,
              writes = 0,
              rasterFrames = 0;
            const times = [];
            let ended,
              center,
              done,
              centerFrame,
              peakDetail = 0,
              motionCpu = 0,
              peakCpu = 0,
              peakRows = 0,
              peakPending = 0,
              maxWrites = 0,
              maxSeats = 0;
            viewer.onViewportChange(() => {
              if (ended === undefined && threshold)
                motionCpu = Math.max(
                  motionCpu,
                  viewer.getRenderDiagnostics()?.cpuFrameMs ?? 0,
                );
              if (ended === undefined || done !== undefined) return;
              const diag = viewer.getRenderDiagnostics();
              if (!diag) throw Error("Missing render diagnostics");
              const now = performance.now();
              times.push(now);
              counts.push(diag.paintedChunks);
              writes += diag.rowTextureWrites;
              rasterFrames += diag.rowRasterChunks;
              peakDetail = Math.max(peakDetail, diag.cpuDetailMs);
              peakCpu = Math.max(peakCpu, diag.cpuFrameMs);
              maxSeats = Math.max(maxSeats, diag.paintedSeats ?? 0);
              peakPending = Math.max(peakPending, diag.pendingChunks);
              maxWrites = Math.max(maxWrites, diag.rowTextureWrites);
              peakRows = Math.max(peakRows, diag.rowTextureBytes);
              ctx.clearRect(0, 0, 8, 8);
              ctx.drawImage(
                canvas,
                canvas.width / 2 - 4,
                canvas.height / 2 - 4,
                8,
                8,
                0,
                0,
                8,
                8,
              );
              const pixels = ctx.getImageData(0, 0, 8, 8).data;
              let ink = 0,
                color = 0;
              for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i + 3] <= 200) continue;
                const high = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
                if (
                  high - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >
                  40
                )
                  color++;
                if (high < 90) ink++;
              }
              if (color >= 3) validFrames++;
              if (color >= 3 && ink >= 3 && center === undefined) {
                center = now - ended;
                centerFrame = counts.length;
              }
              if (
                diag.pendingChunks === 0 &&
                diag.detailMode !== "overview" &&
                diag.seatLabels !== "deferred" &&
                color >= 3
              )
                done = now - ended;
            });
            viewer.focusSeat(seat.id, {
              minScale: scale,
              durationMs: 260,
              onComplete: () => {
                ended = performance.now();
              },
            });
            for (let f = 0; f < 60 && done === undefined; f++) {
              if (ended !== undefined) viewer.invalidate();
              await frame();
            }
            samples.push({
              scale,
              trial,
              warm,
              initialMode,
              validFrames,
              center: center === undefined ? null : +center.toFixed(1),
              centerFrame: centerFrame ?? null,
              total: done === undefined ? null : +done.toFixed(1),
              frames: counts.length,
              maxPaint: Math.max(...counts),
              writes,
              rasterFrames,
              peakDetail: +peakDetail.toFixed(2),
              motionCpu: +motionCpu.toFixed(2),
              peakCpu: +peakCpu.toFixed(2),
              peakRows,
              peakPending,
              maxWrites,
              maxSeats,
              peakBytes: viewer.textureBudget().peakBytes,
              maxInterval: +Math.max(
                0,
                ...times.slice(1).map((t, i) => t - times[i]),
              ).toFixed(1),
              actualScale: viewer.getViewportMetrics().scale,
              finalLabels: viewer.getRenderDiagnostics()?.seatLabels,
            });
          } finally {
            viewer.destroy();
          }
        }
        return samples;
      },
      {
        threshold: process.env.CENTER_THRESHOLD === "1",
        grid: process.env.CENTER_GRID === "1",
        budget: process.env.CENTER_BUDGET_MS
          ? Number(process.env.CENTER_BUDGET_MS)
          : undefined,
        blockCount:
          Number(
            process.env.CENTER_SEATS ??
              (process.env.CENTER_10K === "1" ? 10000 : 2000),
          ) / 500,
        trials:
          process.env.CENTER_THRESHOLD === "1"
            ? Array.from({ length: 5 }, (_, trial) => ({
                trial,
                scale: 1.75,
                warm: false,
              }))
            : centerOnly
              ? (process.env.CENTER_GRID === "1"
                  ? [false]
                  : [false, true]
                ).flatMap((warm) =>
                  (process.env.CENTER_HIGH === "1"
                    ? [3]
                    : [1.64, 1.65, 1.7]
                  ).flatMap((scale) =>
                    Array.from(
                      { length: Number(process.env.CENTER_ROUNDS ?? 3) },
                      (_, trial) => ({
                        scale,
                        trial,
                        warm,
                        warmFrom: Number(
                          process.env.CENTER_WARM_FROM ??
                            (scale === 3 ? 2.99 : 1.49),
                        ),
                      }),
                    ),
                  ),
                )
              : [
                  { scale: 1.64, trial: 1, warm: false },
                  { scale: 1.65, trial: 1, warm: false },
                  { scale: 1.65, trial: 1, warm: true, warmFrom: 0.99 },
                ],
      },
    );
    console.log(JSON.stringify(results));
    if (!process.env.VENUE_DIST) {
      for (const row of results) {
        if (process.env.CENTER_THRESHOLD === "1") {
          assert.ok(row.maxSeats > 0 && row.maxSeats <= 80, "seat budget");
          assert.ok(row.peakRows <= 12 * 1024 * 1024, "row budget");
        }
        assert.ok(row.validFrames > 0, "missing center seat pixels");
        assert.ok(row.total !== null, "center benchmark did not settle");
        if (
          centerOnly &&
          row.warm &&
          (process.env.CENTER_WARM_FROM === undefined ||
            Number(process.env.CENTER_WARM_FROM) ===
              (row.scale === 3 ? 2.99 : 1.49))
        ) {
          assert.ok(row.rasterFrames > 0, "missing warm row textures");
          assert.equal(
            row.writes,
            0,
            "warm recovery rewrote cached row textures",
          );
        }
        assert.ok(
          Math.abs(row.actualScale - row.scale) < 1e-6,
          "unexpected focus scale " + JSON.stringify(row),
        );
        assert.equal(
          row.finalLabels,
          row.actualScale + 1e-8 < 1.65 ? "hidden" : "visible",
        );
        if (row.scale < 1.65)
          assert.equal(row.centerFrame, null, "premature seat number");
        else {
          assert.equal(
            row.centerFrame,
            1,
            "center seat number missed the first recovery frame",
          );
          assert.ok(
            row.maxPaint <= 5,
            "numbered recovery exceeded the chunk cap",
          );
        }
      }
    }
  }
  if (!process.env.VENUE_DIST && !compare && !centerOnly) {
    const small = await page.evaluate(async () => {
      const { block, toVenueDocument, createSceneViewer } = window.sdk;
      const doc = toVenueDocument({
        version: 1,
        id: "small",
        name: "Small",
        metersPerUnit: 0.03,
        bands: [{ id: "a", name: "A", color: "#10b981" }],
        areas: [
          {
            id: "f",
            name: "F",
            elevation: 0,
            blocks: [
              block("rows", "B", 0, 0, "a", {
                id: "b",
                seatNamespace: "s",
                rows: 1,
                cols: 80,
                gap: 20,
                step: 22,
              }),
            ],
          },
        ],
      });
      const v = createSceneViewer(doc, {
        profile: "compact",
        diagnostics: true,
        chunkSize: 20,
        lod: {
          overviewMinSeats: 1,
          seatLabelPolicy: "settle",
          detailLabelMinScale: 1.65,
          chunkPaintBudgetMs: 0.001,
        },
      });
      const states = [];
      try {
        await v.mount(document.querySelector("main"));
        await new Promise(requestAnimationFrame);
        let ended = false;
        const sample = () => {
          const d = v.getRenderDiagnostics();
          if (ended && d)
            states.push([
              d.paintedChunks,
              d.pendingChunks,
              d.paintedSeats,
              d.seatLabels,
            ]);
        };
        v.focusSeat(doc.seats[39].id, {
          minScale: 1.75,
          durationMs: 200,
          onComplete: () => {
            ended = true;
          },
        });
        for (let i = 0; i < 90; i++) {
          await new Promise(requestAnimationFrame);
          sample();
          if (states.at(-1)?.[3] === "visible" && !states.at(-1)[1]) break;
        }
        return states;
      } finally {
        v.destroy();
      }
    });
    assert.ok(
      small.some(
        ([paint, pending, seats]) =>
          paint === 1 && pending > 0 && pending <= 3 && seats === 20,
      ),
      JSON.stringify(small),
    );
    assert.ok(small.every(([paint]) => paint <= 1));
    assert.equal(small.at(-1)[3], "visible", JSON.stringify(small));
    assert.equal(small.at(-1)[1], 0);
    const settlements = await page.evaluate(async () => {
      const { block, toVenueDocument, createSceneViewer } = window.sdk;
      const frame = () => new Promise(requestAnimationFrame);
      const host = document.querySelector("main");
      const results = [];
      for (const n of [2000, 10000, 60000]) {
        const blocks = Array.from({ length: n / 500 }, (_, i) =>
          block("rows", "B" + i, (i % 5) * 560, Math.floor(i / 5) * 520, "a", {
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
          id: "settle",
          name: "Settle",
          metersPerUnit: 0.03,
          bands: [{ id: "a", name: "A", color: "#10b981" }],
          areas: [{ id: "f", name: "F", elevation: 0, blocks }],
        });
        const diagnostics = n !== 10000;
        const v = createSceneViewer(doc, {
          profile: "compact",
          diagnostics,
          lod: { seatLabelPolicy: "settle", detailLabelMinScale: 1.65 },
        });
        const events = [];
        const cancel = v.onSettle(() =>
          events.push({
            time: performance.now(),
            scale: v.getViewportMetrics().scale,
            diagnostics: v.getRenderDiagnostics(),
          }),
        );
        async function waitForSignal() {
          for (let i = 0; i < 180 && !events.length; i++) await frame();
          if (!events.length) throw Error("missing settle event for " + n);
        }
        try {
          await v.mount(host);
          await waitForSignal();
          if (diagnostics && events[0].diagnostics?.detailMode !== "overview")
            throw Error("overview did not settle for " + n);
          events.length = 0;

          let superseded = 0;
          v.focusSeat(doc.seats[500].id, {
            minScale: 3,
            durationMs: 240,
            onComplete: () => superseded++,
          });
          await frame();
          await frame();
          let tweenCompletedAt;
          v.focusSeat(doc.seats[600].id, {
            minScale: 3.2,
            durationMs: 120,
            onComplete: () => {
              tweenCompletedAt = performance.now();
            },
          });
          await waitForSignal();
          const signal = events[0];
          for (let i = 0; i < 8; i++) await frame();
          if (
            superseded ||
            tweenCompletedAt === undefined ||
            signal.time < tweenCompletedAt ||
            events.length !== 1 ||
            Math.abs(signal.scale - 3.2) > 1e-8
          )
            throw Error(
              "unexpected settle timing for " +
                n +
                ": " +
                JSON.stringify(events),
            );
          if (
            diagnostics &&
            (signal.diagnostics?.pendingChunks !== 0 ||
              signal.diagnostics.seatLabels !== "visible")
          )
            throw Error("reported unfinished detail for " + n);
          if (!diagnostics && signal.diagnostics)
            throw Error("observer enabled diagnostics");
          results.push({
            n,
            afterTweenMs: signal.time - tweenCompletedAt,
            events: events.length,
          });
          if (n === 60000) {
            // Reverse a zoom before it settles, then settle on either side of
            // the threshold. A concurrent state patch must not strand a batch.
            for (const target of [1.64, 1.65, 1.64, 1.75]) {
              events.length = 0;
              v.scale(
                (target < 1.65 ? 1.7 : 1.6) / v.getViewportMetrics().scale,
              );
              v.patchSeatStates([
                [
                  doc.seats[600].id,
                  { color: target < 1.65 ? "#008080" : "#336699" },
                ],
              ]);
              v.scale(target / v.getViewportMetrics().scale);
              await waitForSignal();
              const d = events[0].diagnostics;
              if (
                events.length !== 1 ||
                Math.abs(events[0].scale - target) > 1e-6 ||
                d.pendingChunks ||
                d.seatLabels !== (target < 1.65 ? "hidden" : "visible")
              )
                throw Error("threshold reversal " + JSON.stringify(events));
            }
          }
          cancel();
          v.invalidate();
          await frame();
          await frame();
          if (events.length !== 1)
            throw Error("subscription survived cancellation");
        } finally {
          v.destroy();
        }
      }
      return results;
    });
    console.log("viewer settle", JSON.stringify(settlements));
  }
  const sizes = centerOnly
    ? []
    : diagnosticPairs
      ? [10000]
      : compare
        ? [10000, 30000, 60000]
        : [500, 2000, 5000, 10000, 30000, 50000];
  for (const scale of diagnosticPairs ? [1.65] : compare ? [3, 1.1, 0.8] : [3])
    for (
      let trial = 0;
      trial < (diagnosticPairs ? 10 : compare ? 3 : 1);
      trial++
    )
      for (const n of sizes) {
        const row = await page.evaluate(
          async ({
            n,
            scale,
            compare,
            offset,
            checkDiagnostics,
            diagnostics,
          }) => {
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
              diagnostics: diagnostics ?? (checkDiagnostics && n === 2000),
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
              // Under a tight CPU budget the 15 chunks may need one frame
              // each. The density test must start after the initial atlas
              // has been released, or it measures an interrupted transition.
              const checkDensity = !compare && n === 10000 && !offset;
              for (
                let i = 0;
                !complete ||
                pre < (compare ? 32 : 12) ||
                (checkDensity && v.textureBudget().overviewBytes > 0);
                i++
              ) {
                if (checkDensity && pre >= 24)
                  throw Error(
                    "initial detail did not settle: " +
                      JSON.stringify({ calls, batches }),
                  );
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
              if (
                diagnostics !== undefined &&
                Boolean(v.getRenderDiagnostics()) !== diagnostics
              )
                throw Error("diagnostics configuration mismatch");
              const total = calls,
                paintedSeats = seats,
                rows = v.textureBudget().rowBytes;
              if (checkDensity) {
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
                  if (lastBatch > 3)
                    throw Error("unbounded refinement: " + lastBatch);
                  if (v.textureBudget().overviewBytes)
                    throw Error("atlas flash during density refinement");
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
                diagnostics,
                p95: [...samples].sort((a, b) => a - b)[
                  Math.ceil(samples.length * 0.95) - 1
                ],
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
            diagnostics: diagnosticPairs
              ? [false, true, true, false][trial % 4]
              : undefined,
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
  if (!centerOnly && !compare && !process.env.VENUE_DIST) {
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
              !Object.isFrozen(sample.rowCacheSkippedReasons) ||
              sample.rowCacheSkippedReasons.disabled !== sample.vectorChunks ||
              sample.rowTextureLimitBytes !== 0 ||
              sample.rowTextureWrites ||
              sample.rowTextureWritePixels
            )
              throw Error("vector diagnostic mismatch");
            return result;
          }
          if (
            sample.detailMode !== "rowRaster" ||
            sample.rowRasterChunks < 1 ||
            sample.rowTextureWrites < 1 ||
            sample.rowTextureWritePixels < 1
          )
            throw Error(
              "row raster diagnostic mismatch: " + JSON.stringify(sample),
            );
          v.invalidate();
          await new Promise(requestAnimationFrame);
          const unchanged = v.getRenderDiagnostics();
          if (
            !unchanged ||
            unchanged.rowTextureWrites ||
            unchanged.rowTextureWritePixels
          )
            throw Error("cached frame reported row texture writes");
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
                !selected.rowCacheSkippedReasons.selection ||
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
