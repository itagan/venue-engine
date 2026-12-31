// Real-browser verification for 2D viewer:
//   1. Polygon holes: Pixi .cut() visual pixels + pickEntity pass-through
//   2. onHover / onHoverEntity: hit, dedup, ignore during drag, clear on pointerleave
//   3. Off-screen patchSeatStates culling: draws do not increase for off-screen changes
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "venue-viewer-e2e-")));
const viewerEntry = resolve("packages/venue-engine/dist/viewer.js");

writeFileSync(
  join(tmp, "index.html"),
  `<!doctype html><html><head><link rel="icon" href="data:,"></head><body style="margin:0"><div id="host" style="width:400px;height:400px"></div><script type="module" src="/main.js"></script></body></html>`,
);
writeFileSync(
  join(tmp, "main.js"),
  `import { createPixiViewer } from ${JSON.stringify("/@fs" + viewerEntry)};
const sq = (r) => [[-r,-r],[r,-r],[r,r],[-r,r]].map(([x,z]) => ({ x, y: 0, z }));
const doc = {
  schemaVersion: 2,
  id: "e2e-viewer",
  name: "E2E",
  coordinates: { unit: "m", up: "Y", plane: "XZ", rotation: "clockwise-degrees" },
  presentation: { metersPerUnit: 0.05, palette: [{ id: "vip", color: "#00aa55" }] },
  floors: [{ id: "f1", name: "F1", elevation: 0 }],
  entities: [
    {
      id: "ring", floorId: "f1", kind: "x-ring", name: "",
      position: { x: 0, y: 0, z: 0 }, rotation: 0, width: 20, depth: 20, height: 1,
      outline: sq(10), holes: [sq(4)],
      extension: { type: "ring", version: 1, fields: {} },
      appearance: { color: "#ff0000" },
    },
    {
      id: "rows1", floorId: "f1", kind: "rows", name: "R1",
      position: { x: 0, y: 0, z: 0 }, rotation: 0, width: 2, depth: 2, height: 0.5,
    },
    {
      id: "rows_far", floorId: "f1", kind: "rows", name: "RF",
      position: { x: 200, y: 0, z: 200 }, rotation: 0, width: 2, depth: 2, height: 0.5,
    },
  ],
  seats: [
    { id: "s_center", floorId: "f1", entityId: "rows1", position: { x: 0, y: 0, z: 0 }, rotation: 0, rowLabel: "1", seatLabel: "1", styleId: "vip", accessible: false, companion: false, aisleBefore: false },
    ...Array.from({ length: 2000 }, (_, i) => ({
      id: i === 0 ? "s_far" : "sf_" + i,
      floorId: "f1", entityId: "rows_far",
      position: { x: 200 + (i % 50), y: 0, z: 200 + Math.floor(i / 50) },
      rotation: 0, rowLabel: String(Math.floor(i / 50)), seatLabel: String(i % 50),
      styleId: "vip", accessible: false, companion: false, aisleBefore: false,
    })),
  ],
};
let rejectOnce=true;
const viewer = createPixiViewer(doc, { theme: { background: "#ffffff" },style(id,state){
  if(rejectOnce && state.flags===7){rejectOnce=false;throw Error("style failed");}
  return state;
} });
const hovers = [];
const entityHovers = [];
viewer.onHover((id) => hovers.push(id ?? null));
viewer.onHoverEntity((h) => entityHovers.push(h?.entityId ?? null));
await viewer.mount(document.getElementById("host"));
viewer.focusBounds({ minX: -12, minZ: -12, maxX: 12, maxZ: 12 }, { padding: 20 });
const waitRaf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
await waitRaf();
window.__e2e = { viewer, hovers, entityHovers, waitRaf };
`,
);

const server = await createServer({
  configFile: false,
  root: tmp,
  logLevel: "error",
  server: {
    host: "127.0.0.1",
    port: 0,
    fs: {
      allow: [
        tmp,
        resolve("packages/venue-engine/dist"),
        resolve("node_modules"),
      ],
    },
  },
  optimizeDeps: { exclude: [viewerEntry] },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => Boolean(window.__e2e), null, {
    timeout: 20000,
  });

  const pngBase64 = (await page.screenshot({ type: "png" })).toString("base64");
  const result = await page.evaluate(async (pngB64) => {
    const { viewer, hovers, entityHovers, waitRaf } = window.__e2e;
    const canvas = document.querySelector("canvas");
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // Hole is [-4, 4]m inside [-12, 12]m view -> center is hole, x=7m is ~105px right of center
    const holeX = cx + 35; // ~2.3m inside hole, away from s_center
    const ringX = cx + 105; // ~7m on the red ring

    const pickHole = viewer.pickEntity({ clientX: holeX, clientY: cy });
    const pickRing = viewer.pickEntity({ clientX: ringX, clientY: cy });

    // Read real composited pixels from Playwright screenshot PNG
    const img = new Image();
    img.src = "data:image/png;base64," + pngB64;
    await img.decode();
    const snap = document.createElement("canvas");
    snap.width = img.width;
    snap.height = img.height;
    const ctx = snap.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const px = (x, y) => [
      ...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data,
    ];
    const holePixel = px(holeX, cy);
    const ringPixel = px(ringX, cy);

    // Hover flow: move to ring -> move again on ring (dedup) -> drag to hole (ignored) -> move to hole (clears) -> leave
    const dispatch = (type, x, y, extra = {}) =>
      canvas.dispatchEvent(
        new PointerEvent(type, {
          clientX: x,
          clientY: y,
          bubbles: true,
          pointerType: "mouse",
          ...extra,
        }),
      );
    dispatch("pointermove", ringX, cy);
    await waitRaf();
    dispatch("pointermove", ringX + 2, cy);
    await waitRaf();
    const countAfterDup = entityHovers.length;
    dispatch("pointermove", holeX, cy, { buttons: 1 });
    await waitRaf();
    const countAfterDrag = entityHovers.length;
    dispatch("pointermove", holeX, cy);
    await waitRaf();
    dispatch("pointermove", cx, cy); // onto seat s_center
    await waitRaf();
    dispatch("pointerleave", cx, cy);
    await waitRaf();

    // Off-screen patch culling: s_far is at (200, 200)m, completely outside [-12, 12]m view
    const drawsBefore = viewer.textureBudget().draws;
    viewer.patchSeatStates([["s_far", { color: "#0000ff" }]]);
    await waitRaf();
    const drawsAfterOffscreen = viewer.textureBudget().draws;

    // Mixed burst: 199 off-screen + 1 on-screen seat patched in one rAF should coalesce to 1 draw
    const burst = Array.from({ length: 199 }, (_, i) => [
      "sf_" + (i + 1),
      { color: "#00ff00" },
    ]);
    burst.push(["s_center", { color: "#0000ff" }]);
    // Multiple API calls in the same task must still use one draw.
    for (let i = 0; i < 100; i++)
      viewer.patchSeatStates([
        ["s_center", { color: i % 2 ? "#ff0000" : "#00ffff" }],
      ]);
    viewer.patchSeatStates(burst);
    await waitRaf();
    const drawsAfterBurst = viewer.textureBudget().draws;

    viewer.patchSeatStates([["s_center", { color: "#0000ff", flags: 2 }]]);
    await waitRaf();
    if (viewer.textureBudget().draws !== drawsAfterBurst)
      throw Error("redundant flag paint");
    const batch = [
      ["s_center", { color: "#0000aa" }],
      ["s_far", { flags: 7 }],
    ];
    let failed = false;
    try {
      viewer.patchSeatStates(batch);
    } catch (e) {
      failed = e.message === "style failed";
    }
    if (!failed) throw Error("missing style error");
    viewer.patchSeatStates(batch);
    await waitRaf();
    if (viewer.textureBudget().draws !== drawsAfterBurst + 1)
      throw Error("style retry lost");
    // Overview mode: zoom out so scale < 0.42 (overview atlas active for 2001 seats)
    viewer.focusBounds(
      { minX: -40, minZ: -40, maxX: 40, maxZ: 40 },
      { padding: 0, maxZoom: 0.25 },
    );
    await waitRaf();
    const overviewDraws = viewer.textureBudget().overviewBytes > 0;

    return {
      pickHole,
      pickRing,
      holePixel,
      ringPixel,
      hovers,
      entityHovers,
      countAfterDup,
      countAfterDrag,
      drawsBefore,
      drawsAfterOffscreen,
      drawsAfterBurst,
      overviewDraws,
    };
  }, pngBase64);

  // Verify Overview mode pixels via a second Playwright screenshot (x-ring hole cut via evenodd)
  const overviewPng = (await page.screenshot({ type: "png" })).toString(
    "base64",
  );
  const ovPixels = await page.evaluate(async (pngB64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + pngB64;
    await img.decode();
    const snap = document.createElement("canvas");
    snap.width = img.width;
    snap.height = img.height;
    const ctx = snap.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const px = (x, y) => [
      ...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data,
    ];
    // At [-40, 40]m on 400px canvas -> 5 px/m. Hole is [-4, 4]m, ring is [4, 10]m (x=7m -> +35px).
    const res = {
      ovHolePixel: px(200 + 12, 200),
      ovRingPixel: px(200 + 35, 200),
    };

    return res;
  }, overviewPng);

  // Check composited pixels instead of counting Canvas calls. Bitmap fonts
  // can reuse cached glyphs without issuing a fillText for each seat.
  for (const zoom of [3, 1, 3]) {
    await page.evaluate(async (maxZoom) => {
      const { viewer, waitRaf } = window.__e2e;
      viewer.focusBounds(
        { minX: -2, minZ: -2, maxX: 2, maxZ: 2 },
        { padding: 0, maxZoom },
      );
      await waitRaf();
    }, zoom);
    const center = await page.screenshot({
      clip: { x: 195, y: 195, width: 10, height: 10 },
    });
    const white = await page.evaluate(async (png) => {
      const image = new Image();
      image.src = "data:image/png;base64," + png;
      await image.decode();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, 10, 10).data;
      return pixels.filter(
        (r, i) =>
          i % 4 === 0 && r > 200 && pixels[i + 1] > 200 && pixels[i + 2] > 200,
      ).length;
    }, center.toString("base64"));
    assert.equal(white > 0, zoom === 3, "center seat number at zoom " + zoom);
  }
  await page.evaluate(() => window.__e2e.viewer.destroy());
  assert.deepEqual(errors, [], "console/page errors: " + errors.join("; "));
  assert.equal(
    result.pickHole,
    undefined,
    "click inside hole must pass through",
  );
  assert.equal(
    result.pickRing?.entityId,
    "ring",
    "click on ring hits ring entity",
  );
  // Hole pixel should be white background (R,G,B > 240); ring pixel should be red (R > 200, G < 40, B < 40)
  assert.ok(
    result.holePixel[0] > 240 &&
      result.holePixel[1] > 240 &&
      result.holePixel[2] > 240,
    `hole pixel should be white, got ${result.holePixel}`,
  );
  assert.ok(
    result.ringPixel[0] > 200 &&
      result.ringPixel[1] < 40 &&
      result.ringPixel[2] < 40,
    `ring pixel should be red, got ${result.ringPixel}`,
  );
  // Overview mode x-ring + evenodd hole
  assert.equal(result.overviewDraws, true, "overview atlas must be active");
  assert.ok(
    ovPixels.ovHolePixel[0] > 240 &&
      ovPixels.ovHolePixel[1] > 240 &&
      ovPixels.ovHolePixel[2] > 240,
    `overview hole pixel should be white, got ${ovPixels.ovHolePixel}`,
  );
  assert.ok(
    ovPixels.ovRingPixel[0] > 200 &&
      ovPixels.ovRingPixel[1] < 40 &&
      ovPixels.ovRingPixel[2] < 40,
    `overview ring pixel should be red, got ${ovPixels.ovRingPixel}`,
  );
  // Hover assertions
  assert.equal(
    result.countAfterDup,
    1,
    "duplicate pointermove on same entity deduplicates",
  );
  assert.equal(
    result.countAfterDrag,
    1,
    "pointermove while dragging (buttons=1) is ignored",
  );
  assert.deepEqual(result.entityHovers, ["ring", null, "rows1", null]);
  assert.deepEqual(result.hovers, ["s_center", null]);
  // Off-screen patch culling + burst coalescing
  assert.equal(
    result.drawsAfterOffscreen,
    result.drawsBefore,
    "off-screen seat patch should not trigger a frame draw",
  );
  assert.equal(
    result.drawsAfterBurst,
    result.drawsBefore + 1,
    "200-seat mixed burst should coalesce to 1 frame draw",
  );

  console.log("viewer-e2e tests passed", {
    holePixel: result.holePixel,
    ringPixel: result.ringPixel,
    ovHolePixel: ovPixels.ovHolePixel,
    ovRingPixel: ovPixels.ovRingPixel,
    drawsBefore: result.drawsBefore,
    drawsAfterOffscreen: result.drawsAfterOffscreen,
    drawsAfterBurst: result.drawsAfterBurst,
  });
} finally {
  await browser?.close();
  await server.close();
  rmSync(tmp, { recursive: true, force: true });
}
