import { checkFeatures } from "./feature-e2e.mjs";
// Real-browser verification for Phase 1 viewer customization API:
//   - ViewerTheme (background, seat.shape, selectionStroke) & ViewerLabels (canvasAriaLabel)
//   - ViewerRenderHooks.drawSeat overriding default seat drawing
//   - camera.wheel: false (does not hijack page scroll or zoom)
//   - onBeforePick returning false blocks onPick
//   - onDoubleClick & onContextMenu hit payloads
//   - getCustomLayer() returns a mounted Pixi Container
import { checkSceneLayers } from "./scene-layers.mjs";
import { checkTextLabels } from "./text-labels.mjs";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  symlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "venue-customize-e2e-")));
symlinkSync(resolve("node_modules"), join(tmp, "node_modules"), "junction");
const viewerEntry = resolve("packages/venue-engine/dist/viewer.js");

writeFileSync(
  join(tmp, "index.html"),
  `<!doctype html><html><head><link rel="icon" href="data:,"></head><body style="margin:0"><div id="host" style="width:300px;height:300px"></div><script type="module" src="/main.js"></script></body></html>`,
);
writeFileSync(
  join(tmp, "main.js"),
  `import {Graphics,BitmapText} from "pixi.js";
import { createPixiViewer } from ${JSON.stringify("/@fs" + viewerEntry)};
import {createSceneViewer,resolveSceneConfig} from ${JSON.stringify("/@fs" + resolve("packages/venue-engine/dist/profiles.js"))};
const doc = {
  schemaVersion: 2,
  id: "custom-e2e",
  name: "Custom E2E",
  coordinates: { unit: "m", up: "Y", plane: "XZ", rotation: "clockwise-degrees" },
  presentation: { metersPerUnit: 0.05, palette: [{ id: "vip", color: "#00aa55" }] },
  floors: [{ id: "f1", name: "F1", elevation: 0 }],
  entities: [
    { id: "r1", floorId: "f1", kind: "rows", name: "R1", position: { x: 0, y: 0, z: 0 }, rotation: 0, width: 2, depth: 2, height: 0.5 },
  ],
  seats: [
    { id: "s1", disabled: true, tags: ["fixture-only"], floorId: "f1", entityId: "r1", position: { x: 0, y: 0, z: 0 }, rotation: 0, rowLabel: "1", seatLabel: "1", styleId: "vip", accessible: false, companion: false, aisleBefore: false },
  ],
};
doc.floors.push({id:"f2", name:"F2", elevation:4});
doc.entities.push({...doc.entities[0], id:"other", floorId:"f2"});
doc.seats.push({...doc.seats[0], id:"other-seat", entityId:"other", floorId:"f2"});
doc.layers = [{id:"mask", name:"Mask", visible:false}];
doc.entities.push({...doc.entities[0], id:"private", layerId:"mask"});
doc.seats.push({...doc.seats[0], id:"secret", entityId:"private"});
let blockPick = true;
const picked = [];
const dblHits = [];
const ctxHits = [];
let customSeatCalls = 0;

const viewer = createPixiViewer(doc, {
  theme: { background: "#ffffff", seat: { shape: "circle", size: 16 }, selectionStroke: "#ff00ff" },
  labels: { canvasAriaLabel: "Custom Arena", companion: "C", emptyBlock: "E" },
  camera: { wheel: false, minScale: 0.5, maxScale: 4 },
  gesture: { mouseTapSlop: 6 },
  onBeforePick: () => !blockPick,
  renderHooks: {
    drawSeat({ seat, graphics }) {
      customSeatCalls++;
      if (seat.id === "s1" && (!seat.disabled || seat.tags?.[0] !== "fixture-only"))
        throw Error("missing seat annotations in render hook");
      // Paint custom pure blue square overriding green VIP palette
      graphics.rect(seat.x - 10, seat.y - 10, 20, 20).fill("#0000ff");
      return true;
    },
  },
});
viewer.onPick((id) => picked.push(id));
viewer.onDoubleClick((h) => dblHits.push(h));
viewer.onContextMenu((h) => ctxHits.push(h));
await viewer.mount(document.getElementById("host"));
viewer.focusSeat("s1", { minScale: 2 });
if (viewer.getSeat("s1")?.disabled !== true || viewer.getSeat("s1")?.tags?.[0] !== "fixture-only")
  throw Error("missing projected seat annotations");
const waitRaf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
await waitRaf();
window.__custom = {
  Graphics,BitmapText,doc,createPixiViewer,createSceneViewer,resolveSceneConfig,
  viewer, picked, dblHits, ctxHits,
  getCustomSeatCalls: () => customSeatCalls,
  setBlockPick: (v) => { blockPick = v; },
  waitRaf,
};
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
  const page = await browser.newPage({ viewport: { width: 300, height: 300 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => Boolean(window.__custom), null, {
    timeout: 20000,
  });

  // Sample the center of the active seat, first with a route and then after switching floors.
  const center = async (x = 150, y = 150) => {
    const shot = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
    return page.evaluate(async (data) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, shot.toString("base64"));
  };
  await page.evaluate(async () => {
    const { viewer, waitRaf } = window.__custom;
    viewer.setTheme({ routeColor: "#ff0000" });
    viewer.setRouteOverlays([
      {
        id: "route",
        width: 8,
        points: [
          { x: -1, z: 0 },
          { x: 1, z: 0 },
        ],
      },
    ]);
    await waitRaf();
  });
  assert.deepEqual(await center(), [255, 0, 0]);
  await page.evaluate(async () => {
    const { viewer, waitRaf } = window.__custom;
    viewer.setTheme({ routeColor: "#00ff00" });
    await waitRaf();
  });
  assert.deepEqual(await center(), [0, 255, 0]);
  await page.evaluate(async () => {
    const { viewer, waitRaf } = window.__custom;
    viewer.focusSeat("other-seat");
    await waitRaf();
  });
  assert.deepEqual(await center(), [0, 0, 255]);
  await page.evaluate(async () => {
    const { viewer, waitRaf } = window.__custom;
    viewer.focusSeat("s1");
    viewer.setRouteOverlays([]);
    await waitRaf();
  });
  const pngB64 = (await page.screenshot({ type: "png" })).toString("base64");
  const res = await page.evaluate(async (b64) => {
    const {
      viewer,
      picked,
      dblHits,
      ctxHits,
      getCustomSeatCalls,
      setBlockPick,
      waitRaf,
    } = window.__custom;
    const canvas = document.querySelector("canvas");
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const ariaLabel = canvas.getAttribute("aria-label");
    const hasCustomLayer = Boolean(viewer.getCustomLayer()?.parent);

    // Sample rendered pixel at seat center: should be custom blue (0, 0, 255)
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const snap = document.createElement("canvas");
    snap.width = img.width;
    snap.height = img.height;
    const ctx = snap.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const centerPixel = [
      ...ctx.getImageData(Math.round(cx), Math.round(cy), 1, 1).data,
    ];

    // Wheel disabled: should NOT preventDefault and zoom stays unchanged
    const zoomBeforeWheel = viewer.zoom;
    const wheelEv = new WheelEvent("wheel", {
      deltaY: -120,
      cancelable: true,
      bubbles: true,
    });
    canvas.dispatchEvent(wheelEv);
    await waitRaf();
    const wheelPrevented = wheelEv.defaultPrevented;
    const zoomAfterWheel = viewer.zoom;

    // onBeforePick returning false blocks onPick
    const tap = () => {
      canvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 1,
          button: 0,
          pointerType: "mouse",
          clientX: cx,
          clientY: cy,
          bubbles: true,
        }),
      );
      canvas.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          button: 0,
          pointerType: "mouse",
          clientX: cx,
          clientY: cy,
          bubbles: true,
        }),
      );
      canvas.dispatchEvent(
        new MouseEvent("click", {
          button: 0,
          clientX: cx,
          clientY: cy,
          bubbles: true,
        }),
      );
    };
    tap();
    const pickedWhileBlocked = picked.length;
    setBlockPick(false);
    tap();

    // dblclick and contextmenu
    canvas.dispatchEvent(
      new MouseEvent("dblclick", { clientX: cx, clientY: cy, bubbles: true }),
    );
    const ctxEv = new MouseEvent("contextmenu", {
      clientX: cx,
      clientY: cy,
      cancelable: true,
      bubbles: true,
    });
    canvas.dispatchEvent(ctxEv);

    viewer.setSeatOverlays({
      secret: { label: "hidden" },
      s1: { label: "me" },
    });
    await waitRaf();
    const labels = viewer.projectLabels().map((l) => l.id);
    const first = viewer.projectLabels({ limit: 1 })[0]?.id;
    let rejected = false;
    try {
      viewer.focusSeat("secret");
    } catch {
      rejected = true;
    }
    viewer.patchSeatOverlays([["s1", null]]);
    await waitRaf();
    const afterRemoval = viewer.projectLabels().map((l) => l.id);
    viewer.destroy();
    return {
      labels,
      first,
      rejected,
      afterRemoval,
      ariaLabel,
      hasCustomLayer,
      customSeatCalls: getCustomSeatCalls(),
      centerPixel,
      wheelPrevented,
      zoomBeforeWheel,
      zoomAfterWheel,
      pickedWhileBlocked,
      picked,
      dblHits,
      ctxHits,
      ctxPrevented: ctxEv.defaultPrevented,
    };
  }, pngB64);

  assert.deepEqual(errors, [], "errors: " + errors.join("; "));
  assert.deepEqual(res.labels, ["s1", "r1"]);
  assert.equal(res.first, "s1");
  assert.ok(res.rejected);
  assert.deepEqual(res.afterRemoval, ["r1"]);
  assert.equal(res.ariaLabel, "Custom Arena");
  assert.equal(res.hasCustomLayer, true);
  assert.ok(res.customSeatCalls > 0, "drawSeat hook must be called");
  assert.ok(
    res.centerPixel[2] > 200 &&
      res.centerPixel[0] < 40 &&
      res.centerPixel[1] < 40,
    `seat should be custom blue, got ${res.centerPixel}`,
  );
  assert.equal(
    res.wheelPrevented,
    false,
    "wheel: false must not preventDefault",
  );
  assert.equal(
    res.zoomAfterWheel,
    res.zoomBeforeWheel,
    "wheel: false must not zoom",
  );
  assert.equal(
    res.pickedWhileBlocked,
    0,
    "onBeforePick returning false must block onPick",
  );
  assert.deepEqual(res.picked, ["s1"]);
  assert.equal(res.dblHits[0]?.placeId, "s1");
  assert.equal(res.ctxHits[0]?.placeId, "s1");
  assert.equal(
    res.ctxPrevented,
    true,
    "contextmenu calls preventDefault when subscribed",
  );

  for (const mode of ["canvas", "external", "none"]) {
    const frames = await page.evaluate(async (mode) => {
      const { doc, createPixiViewer, waitRaf } = window.__custom;
      const v = createPixiViewer(doc, { overlayLabelMode: mode });
      await v.mount(document.getElementById("host"));
      try {
        v.setSeatOverlays({
          s1: { label: "first" },
          "other-seat": { label: "second" },
        });
        const frames = [];
        for (const id of ["s1", "other-seat", "s1"]) {
          v.focusSeat(id, { minScale: 2 });
          await waitRaf();
          const texts = [];
          function visit(node) {
            if (node.text === "first" || node.text === "second")
              texts.push(node.text);
            node.children?.forEach(visit);
          }
          visit(v.getCustomLayer().parent);
          const seats = (opts) =>
            v
              .projectLabels({
                kinds: ["seat"],
                priorityIds: ["secret", "s1", "other-seat"],
                avoidOverlap: true,
                ...opts,
              })
              .map((l) => l.text);
          frames.push({
            texts,
            projected: seats({}),
            zero: seats({ limit: 0 }),
            hidden: seats({ minSeatLabelScale: 1000 }),
          });
        }
        return frames;
      } finally {
        v.destroy();
      }
    }, mode);
    assert.deepEqual(
      frames,
      ["first", "second", "first"].map((text) => ({
        texts: mode === "canvas" ? [text] : [],
        projected: mode === "none" ? [] : [text],
        zero: [],
        hidden: [],
      })),
      mode,
    );
  }

  const projection = await page.evaluate(async () => {
    const { doc, createSceneViewer, resolveSceneConfig, waitRaf } =
      window.__custom;
    const overrides = {
      theme: { seat: { size: 22 } },
      markers: { styles: { selection: { color: "#fedcba" } } },
    };
    const cfg = resolveSceneConfig("compact", overrides, {
      theme: { seat: { shape: "circle" } },
      grid: false,
    });
    overrides.theme.seat.size = 1;
    doc.underlays = [
      { floorId: "f1", url: "local", width: 100, depth: 100, rotation: 90 },
    ];
    const v = createSceneViewer(doc, {
      profile: "high-density",
      markers: { limit: 3 },
    });
    await v.mount(document.getElementById("host"));
    const image = document.createElement("canvas");
    const ctx = image.getContext("2d");
    ctx.fillStyle = "#ff00ff";
    ctx.fillRect(0, 0, image.width, image.height);
    v.setUnderlayImages(new Map([["local", image]]));
    v.focusSeat("s1");
    const hits = [];
    const targets = [];
    v.onPickTarget((target) => targets.push(target.kind + ":" + target.id));
    v.onPickMarker((id) => hits.push(id));
    v.onPick((id) => hits.push(id));
    const seat = {
      id: "pin",
      label: "Me",
      priority: 9,
      interactive: true,
      anchor: { kind: "seat", id: "s1" },
      offset: { x: 0, y: 0 },
    };
    const point = {
      id: "point",
      label: "Here",
      anchor: { kind: "point", floorId: "f1", x: 0, z: 0 },
      offset: { x: 0, y: 0 },
    };
    const entity = {
      id: "table",
      label: "Table",
      priority: 2,
      anchor: { kind: "entity", id: "r1" },
      offset: { x: 0, y: 0 },
    };
    v.setMarkers([
      point,
      entity,
      seat,
      { ...seat, id: "hidden", anchor: { kind: "seat", id: "secret" } },
      { ...point, id: "other", anchor: { ...point.anchor, floorId: "f2" } },
      { ...seat, id: "far", minScale: 100 },
      { ...seat, id: "near", maxScale: 0.01 },
    ]);
    await waitRaf();
    const initial = v.projectMarkers();
    const rejected = [];
    for (const action of [
      () => v.setMarkers([seat, seat]),
      () =>
        v.patchMarkers([
          ["pin", null],
          ["point", { ...point, anchor: { ...point.anchor, floorId: "x" } }],
        ]),
      () => v.patchAppearance({ markers: { limit: -1 } }),
      () => resolveSceneConfig("missing"),
      () =>
        resolveSceneConfig("compact", { camera: { minScale: 5, maxScale: 2 } }),
    ]) {
      try {
        action();
      } catch (e) {
        rejected.push(e.code);
      }
    }
    v.patchAppearance({
      markers: { limit: 1, styles: { default: { background: "#ee1100" } } },
    });
    await waitRaf();
    const before = v.pickTarget({ clientX: 150, clientY: 150 });
    v.patchMarkers([
      [
        "distant",
        { ...point, id: "distant", anchor: { ...point.anchor, x: 999 } },
      ],
    ]);
    if (
      v.pickMarker(150, 150) !== "pin" ||
      targets.length ||
      before?.anchor.id !== "s1"
    )
      throw Error("offscreen patch invalidated target");
    window.__profile = { v, hits, seat, waitRaf, targets };
    return {
      cfg,
      initial,
      rejected,
      top: v.projectMarkers(),
      compact: v.textureBudget().compact,
    };
  });
  assert.deepEqual(await center(12, 12), [255, 0, 255]);
  const layers = await page.evaluate(async () => {
    const { v, waitRaf } = window.__profile;
    let calls = 0;
    const custom = v.registerLayer("aisles", {
      before: "venue",
      draw: (_, frame) => {
        calls++;
        const point = frame.toDraw(-3, 2);
        if (
          frame.metersPerUnit !== 0.05 ||
          point.x !== -60 ||
          point.y !== 40 ||
          Math.abs(frame.worldStrokeWidth(3) * frame.scale - 3) > 1e-8
        )
          throw Error("incorrect world layer units");
      },
    });
    const second = v.registerLayer("highlight", { before: "venue" });
    await waitRaf();
    const parent = custom.container.parent;
    if (
      parent.getChildIndex(custom.container) >=
      parent.getChildIndex(second.container)
    )
      throw Error("wrong stack");
    const order = v.layerOrder();
    const bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
    if (
      v.querySeatIdsInBounds(bounds).join() !== "s1" ||
      v.querySeatIdsInBounds(bounds, { floorId: "f2" }).join() !== "other-seat"
    )
      throw Error("world-metre bounds query mismatch");
    for (const [call, code] of [
      [
        () => v.querySeatIdsInBounds({ ...bounds, minX: NaN }),
        "INVALID_ARGUMENT",
      ],
      [
        () => v.querySeatIdsInBounds(bounds, { floorId: "unknown" }),
        "UNKNOWN_FLOOR",
      ],
    ]) {
      try {
        call();
        throw Error("accepted invalid bounds query");
      } catch (e) {
        if (e.code !== code) throw e;
      }
    }
    v.patchSeatOverlays([["s1", { label: "S" }]]);
    await waitRaf();
    if (!v.projectLabels().some((item) => item.text === "S"))
      throw Error("missing overlay");
    v.patchAppearance({ layers: { underlay: false, overlays: false } });
    v.setLayerVisible("aisles", false);
    custom.invalidate();
    await waitRaf();
    if (v.projectLabels().some((item) => item.text === "S") || calls !== 1)
      throw Error("hidden layer repainted");
    for (const bad of [
      () => v.registerLayer("aisles"),
      () => v.patchAppearance({ layers: { venue: false } }),
      () => v.registerLayer("x", { before: "missing" }),
    ]) {
      try {
        bad();
        throw Error("accepted invalid layer");
      } catch (e) {
        if (e.code !== "INVALID_ARGUMENT") throw e;
      }
    }
    v.setLayerVisible("aisles", true);
    custom.invalidate();
    custom.invalidate();
    await waitRaf();
    custom.dispose();
    custom.dispose();
    second.dispose();
    if (!custom.container.destroyed) throw Error("layer not released");
    await waitRaf();
    return { calls, order };
  });
  assert.deepEqual(layers, {
    calls: 2,
    order: [
      "underlay",
      "grid",
      "room",
      "features",
      "aisles",
      "highlight",
      "venue",
      "routes",
      "custom",
      "overlays",
    ],
  });
  assert.notDeepEqual(await center(12, 12), [255, 0, 255]);
  await page.evaluate(async () => {
    const { v, waitRaf } = window.__profile;
    v.patchAppearance({ layers: { underlay: true, overlays: true } });
    v.patchSeatOverlays([["s1", null]]);
    await waitRaf();
  });
  assert.deepEqual(await center(12, 12), [255, 0, 255]);
  assert.deepEqual(projection.cfg.theme.seat, { size: 22, shape: "circle" });
  assert.equal(projection.cfg.grid, false);
  assert.deepEqual(projection.cfg.markers.styles.selection, {
    color: "#fedcba",
    background: "#17314d",
  });
  assert.equal(projection.compact, true);
  assert.deepEqual(projection.rejected, Array(5).fill("INVALID_ARGUMENT"));
  assert.deepEqual(
    projection.initial.map((m) => m.id),
    ["pin", "table", "point"],
  );
  for (const a of projection.initial)
    for (const b of projection.initial) {
      if (a !== b) assert.ok(Math.abs(a.y - b.y) >= 26);
    }
  assert.deepEqual(
    projection.top.map((m) => m.id),
    ["pin"],
  );
  assert.equal(projection.top[0].background, "#ee1100");
  await page.mouse.click(150, 150);
  await page.evaluate(async () => {
    const { v, seat, waitRaf } = window.__profile;
    v.patchMarkers([["pin", { ...seat, interactive: false }]]);
    await waitRaf();
  });
  await page.mouse.click(150, 150);
  await page.evaluate(async () => {
    const { v, waitRaf, targets } = window.__profile;
    if (targets.join() !== "marker:pin,seat:s1")
      throw Error("multiple pick targets: " + targets);
    const canvas = document.querySelector("canvas");
    canvas.style.transformOrigin = "top left";
    canvas.style.transform = "scale(0.5)";
    if (v.pickTarget({ clientX: 75, clientY: 75 })?.id !== "s1")
      throw Error("scaled seat hit mismatch");
    canvas.style.transform = "";
    v.patchMarkers([["pin", null]]);
    await waitRaf();
    const next = v.projectMarkers()[0]?.id;
    v.switchFloor("f2");
    await waitRaf();
    const other = v.projectMarkers()[0]?.id;
    window.__profile.other = other;
    window.__profile.next = next;
  });
  assert.notDeepEqual(await center(12, 12), [255, 0, 255]);
  const after = await page.evaluate(async () => {
    const { v, hits, waitRaf, next, other } = window.__profile;
    v.panBy(1000, 0);
    await waitRaf();
    const offscreen = v.projectMarkers().length;
    v.destroy();
    v.destroy();
    return { hits, next, other, offscreen };
  });
  assert.deepEqual(after, {
    hits: ["pin", "s1"],
    next: "table",
    other: "other",
    offscreen: 0,
  });
  await page.evaluate(async () => {
    const { doc, createSceneViewer, waitRaf } = window.__custom;
    const v = createSceneViewer(doc, {
      profile: "high-density",
      input: { longPressMs: 100 },
      camera: { pan: false },
    });
    const log = [];
    for (const type of [
      "hover",
      "activate",
      "longPress",
      "contextMenu",
      "doubleClick",
    ])
      v.onInteraction(type, (e) =>
        log.push([e.type, e.target?.id, e.source].join("/")),
      );
    v.onPickTarget((t) => log.push("pick/" + t.id));
    await v.mount(document.getElementById("host"));
    v.focusSeat("s1");
    v.setMarkers([
      {
        id: "pin",
        label: "Me",
        interactive: true,
        anchor: { kind: "seat", id: "s1" },
        offset: { x: 0, y: 0 },
      },
    ]);
    await waitRaf();
    window.inputs = { v, log };
  });
  const read = () =>
    page.evaluate(() =>
      window.inputs.log.splice(0).filter((e) => !e.startsWith("hover/")),
    );
  await page.mouse.move(151, 150);
  await page.waitForFunction(() =>
    window.inputs.log.includes("hover/pin/mouse"),
  );
  await page.mouse.click(150, 150, { button: "right" });
  assert.ok((await read()).includes("contextMenu/pin/mouse"));
  await page.mouse.click(150, 150, { delay: 250 });
  assert.deepEqual(await read(), ["longPress/pin/mouse"]);
  // EE-046-001: focusing the anchor resets the camera during the press.
  // The release must not activate or pick the marker a second time.
  await page.mouse.click(150, 150);
  assert.deepEqual(await read(), ["activate/pin/mouse", "pick/pin"]);
  await page.evaluate(() => {
    const { v, log } = window.inputs;
    v.onInteraction("longPress", ({ target }) => {
      const anchor = target?.kind === "marker" ? target.anchor : target;
      if (anchor?.kind === "seat") {
        v.focusSeat(anchor.id);
        log.push("focused/" + anchor.id);
      }
    });
  });
  await page.mouse.click(150, 150, { delay: 700 });
  assert.deepEqual(await read(), ["longPress/pin/mouse", "focused/s1"]);
  // A native press during focus must interrupt the tween. A queued paint
  // from the preceding frame cannot cancel the new long-press timer.
  await page.evaluate(async () => {
    const { v, log } = window.inputs;
    v.focusSeat("s1", {
      minScale: 4,
      durationMs: 1000,
      onCancel: () => log.push("interrupted"),
    });
    await window.__custom.waitRaf();
  });
  await page.mouse.click(150, 150, { delay: 250 });
  assert.deepEqual(await read(), [
    "interrupted",
    "longPress/pin/mouse",
    "focused/s1",
  ]);
  await page.mouse.click(150, 150);
  assert.deepEqual(await read(), ["activate/pin/mouse", "pick/pin"]);
  await page.mouse.down();
  await page.mouse.move(175, 150);
  await page.waitForTimeout(180);
  await page.mouse.up();
  assert.deepEqual(await read(), []);
  await page.mouse.dblclick(150, 150);
  const dbl = await read();
  assert.ok(dbl.includes("doubleClick/pin/mouse"));
  assert.equal(dbl.filter((e) => e === "pick/pin").length, 2);
  const canvas = page.locator("#host canvas");
  const saved = await canvas.getAttribute("tabindex");
  await page.evaluate(() => {
    const { v, log } = window.inputs;
    window.inputs.off = v.onInteraction("focus", (e) =>
      log.push("focus/" + (e.target?.id ?? "")),
    );
  });
  await canvas.focus();
  for (const key of ["ArrowRight", "Enter", "Space", "Escape"])
    await page.keyboard.press(key);
  assert.deepEqual(await read(), [
    "focus/pin",
    "activate/pin/keyboard",
    "pick/pin",
    "activate/pin/keyboard",
    "pick/pin",
    "focus/",
  ]);
  await page.evaluate(() => window.inputs.off());
  assert.equal(await canvas.getAttribute("tabindex"), saved);
  // Exercise native pointer capture and cancellation with Chromium touch input.
  const client = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) =>
    client.send("Input.dispatchTouchEvent", { type, touchPoints });
  const first = { id: 1, x: 150, y: 150 };
  await touch("touchStart", first);
  await touch("touchCancel");
  await page.waitForTimeout(160);
  assert.deepEqual(await read(), []);
  await touch("touchStart", first, { id: 2, x: 180, y: 160 });
  await page.waitForTimeout(160);
  await touch("touchEnd");
  assert.deepEqual(await read(), []);
  await touch("touchStart", first);
  await page.waitForTimeout(200);
  await touch("touchEnd");
  assert.deepEqual(await read(), ["longPress/pin/touch", "focused/s1"]);
  await client.detach();
  await page.evaluate(() => window.inputs.v.destroy());

  const pitchResults = await page.evaluate(async () => {
    const { doc, createSceneViewer, waitRaf } = window.__custom;
    const data = structuredClone(doc);
    data.seats = [0, 14, 25, 51, 65].map((x, i) => ({
      ...doc.seats[0],
      id: "pitch" + i,
      columnIndex: i === 4 ? 5 : i,
      aisleBefore: i === 2,
      position: { x: (x - 32) * 0.05, y: 0, z: 0 },
    }));
    const results = [];
    for (const path of ["vector", "canvas"]) {
      const seen = new Map();
      const hook = ({ seat, showNumber }) => {
        seen.set(seat.id, showNumber);
      };
      const v = createSceneViewer(data, {
        profile: "compact",
        chunkSize: 2,
        camera: { minScale: 1, maxScale: 1 },
        lod: {
          seatLabelPitch: { showPx: 20, hidePx: 16 },
          detailLabelMinScale: 1.65,
        },
        renderHooks:
          path === "vector"
            ? { drawSeat: hook }
            : { drawSeatCanvas: hook, drawSeat: hook },
      });
      await v.mount(document.getElementById("host"));
      await waitRaf();
      results.push(data.seats.map((s) => seen.get(s.id)));
      v.destroy();
    }
    return results;
  });
  for (const row of pitchResults)
    assert.deepEqual(row, [false, false, true, true, false]);

  const policies = await page.evaluate(async () => {
    const { doc, createSceneViewer, waitRaf } = window.__custom;
    const result = [];
    for (const [name, seatLabelPolicy, hideTransition] of [
      ["settle", "settle", false],
      ["settle with transition hiding", "settle", true],
      ["never", "never", false],
      ["auto", "auto", false],
    ]) {
      let complete = false;
      const numbers = [];
      const v = createSceneViewer(doc, {
        lod: {
          seatLabelPolicy,
          detailLabelMinScale: 0,
          ...(hideTransition
            ? { hideSeatLabelsDuring: { transition: true } }
            : {}),
        },
        renderHooks: {
          drawSeat({ showNumber }) {
            numbers.push([complete, showNumber]);
          },
        },
      });
      await v.mount(document.getElementById("host"));
      await waitRaf();
      v.focusSeat("s1", { minScale: 3 });
      await waitRaf();
      numbers.length = 0;
      // Force a paint even when the existing vector chunk is reusable.
      const done = new Promise((resolve) =>
        v.focusSeat("s1", {
          minScale: 5,
          durationMs: 200,
          onComplete() {
            complete = true;
            resolve();
          },
        }),
      );
      await waitRaf();
      v.patchSeatStates([["s1", { color: "#ff3355" }]]);
      await done;
      await waitRaf();
      if (!numbers.some(([end]) => !end))
        throw Error("missing animation sample");
      result.push([
        name,
        numbers.some(([end, show]) => !end && show),
        numbers.at(-1)?.[1],
      ]);
      v.destroy();
    }
    return result;
  });
  assert.deepEqual(policies, [
    ["settle", true, true],
    ["settle with transition hiding", false, true],
    ["never", false, false],
    ["auto", true, true],
  ]);
  // Verify pickableFeatures, onPickFeature, onBeforePick interception, and hidden features layer.
  const featurePick = await page.evaluate(async () => {
    const { doc, createPixiViewer, waitRaf } = window.__custom;
    const fdoc = {
      ...structuredClone(doc),
      features: [
        {
          id: "f-zone",
          floorId: "f1",
          role: "zone",
          name: "PickZone",
          position: { x: 10, y: 0, z: 0 },
          rotation: 0,
          width: 6,
          depth: 6,
        },
      ],
    };
    let block = true;
    const hits = [];
    const before = [];
    const v = createPixiViewer(fdoc, {
      pickableFeatures: true,
      onBeforePick(hit) {
        before.push(hit.featureId ?? null);
        if (block) return false;
      },
    });
    const off = v.onPickFeature((id, role) => hits.push({ id, role }));
    await v.mount(document.getElementById("host"));
    await waitRaf();
    // Compute screen coordinates for (10, 0) in meters by centering it
    v.focusBounds({ minX: 7, maxX: 13, minZ: -3, maxZ: 3 });
    await waitRaf();
    const canvas = document.querySelector("#host canvas");
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const tap = () => {
      canvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 9,
          button: 0,
          pointerType: "mouse",
          clientX: cx,
          clientY: cy,
          bubbles: true,
        }),
      );
      canvas.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 9,
          button: 0,
          pointerType: "mouse",
          clientX: cx,
          clientY: cy,
          bubbles: true,
        }),
      );
      canvas.dispatchEvent(
        new MouseEvent("click", {
          button: 0,
          clientX: cx,
          clientY: cy,
          bubbles: true,
        }),
      );
    };
    tap();
    const blockedCount = hits.length;
    block = false;
    tap();
    const visibleHit = v.hitTest({ clientX: cx, clientY: cy });
    const labelIds = () =>
      v.projectLabels({ priorityIds: ["f-zone"], limit: 1 }).map((l) => l.id);
    if (labelIds()[0] !== "f-zone") throw Error("Missing priority feature");
    const reserved = v
      .projectLabels({ kinds: ["feature"] })
      .map((l) => ({ ...l, width: 40, height: 30 }));
    if (v.projectLabels({ kinds: ["feature"], reservedAreas: reserved }).length)
      throw Error("Reserved region ignored");
    v.setLayerVisible("features", false);
    if (labelIds().includes("f-zone")) throw Error("Hidden priority feature");
    await waitRaf();
    const hiddenHit = v.hitTest({ clientX: cx, clientY: cy });
    off();
    v.destroy();
    return { before, blockedCount, hits, visibleHit, hiddenHit };
  });
  assert.equal(featurePick.blockedCount, 0);
  assert.deepEqual(featurePick.before, ["f-zone", "f-zone"]);
  assert.deepEqual(featurePick.hits, [{ id: "f-zone", role: "zone" }]);
  assert.deepEqual(featurePick.visibleHit, {
    featureId: "f-zone",
    featureRole: "zone",
  });
  assert.deepEqual(featurePick.hiddenHit, {});

  // Simulate LAN HTTP without installing an application polyfill.
  const ids = await page.evaluate(
    async (url) => {
      const { block, splitGrid, resetSeatIds, seatId } = await import(url);
      const original = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
      Object.defineProperty(crypto, "randomUUID", {
        value: undefined,
        configurable: true,
      });
      try {
        const a = block("rows", "A", 0, 0, "a", { rows: 2, cols: 4 });
        const copy = structuredClone(a);
        resetSeatIds(copy);
        const parts = JSON.parse(JSON.stringify(splitGrid(a, 2)));
        if (seatId(parts[1], "0-0") !== seatId(a, "0-2"))
          throw Error("lost original seat ID");
        return [
          a.id,
          a.seatNamespace,
          copy.seatNamespace,
          parts[1].id,
          ...parts.map((p) => p.seatNamespace),
        ];
      } finally {
        if (original) Object.defineProperty(crypto, "randomUUID", original);
        else delete crypto.randomUUID;
      }
    },
    "/@fs" + resolve("packages/venue-engine/dist/core.js"),
  );
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids)
    assert.match(
      id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

  const countInk = async () => {
    const shot = await page.screenshot({
      clip: { x: 0, y: 0, width: 300, height: 300 },
    });
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 300;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, 300, 300).data;
      let red = 0,
        redTint = 0,
        blue = 0,
        green = 0,
        note = 0,
        pale = 0,
        lockInk = 0,
        strikeInk = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 180 && pixels[i + 1] < 90 && pixels[i + 2] < 90) red++;
        if (pixels[i] - Math.max(pixels[i + 1], pixels[i + 2]) > 48) redTint++;
        if (pixels[i] < 90 && pixels[i + 1] < 90 && pixels[i + 2] > 180) blue++;
        if (pixels[i] < 45 && pixels[i + 1] > 120 && pixels[i + 2] < 115)
          green++;
        if (pixels[i] > 200 && pixels[i + 1] < 55 && pixels[i + 2] > 200)
          note++;
        if (pixels[i] === 170 && pixels[i + 1] === 204 && pixels[i + 2] === 238)
          pale++;
        if (pixels[i] === 51 && pixels[i + 1] === 65 && pixels[i + 2] === 85)
          lockInk++;
        if (pixels[i] < 95 && pixels[i + 1] < 110 && pixels[i + 2] < 125)
          strikeInk++;
      }
      return { red, redTint, blue, green, note, pale, strikeInk, lockInk };
    }, shot.toString("base64"));
  };
  // Capture the real canvas sampling density, including the budget fallback.
  const labelsPage = await browser.newPage({
    viewport: { width: 300, height: 300 },
    deviceScaleFactor: 2,
  });
  await labelsPage.goto(server.resolvedUrls.local[0]);
  await labelsPage.waitForFunction(() => Boolean(window.__custom));
  const densities = await labelsPage.evaluate(async () => {
    const { doc, viewer, createSceneViewer, waitRaf } = window.__custom;
    viewer.destroy();
    const host = document.getElementById("host");
    const proto = CanvasRenderingContext2D.prototype,
      original = proto.fillText;
    const samples = [];
    // Test-only estimate for standalone labels. Count each backing canvas
    // once at its largest observed size, not GPU residency or bitmap atlases.
    const surfaces = new Map();
    proto.fillText = function (text, ...args) {
      const { a, b } = this.getTransform();
      if (
        ["Q", "K", "东1", "2-2", "A8", "H5-001", "伴", "左区"].includes(text)
      ) {
        samples.push([text, Math.hypot(a, b)]);
        const c = this.canvas;
        surfaces.set(c, Math.max(surfaces.get(c) ?? 0, c.width * c.height * 4));
      }
      return original.call(this, text, ...args);
    };
    const result = [];
    try {
      for (const profile of ["compact", "high-density"]) {
        for (const companion of [false, true])
          for (const budget of companion
            ? [0, 12000000]
            : [0, 90000, 12000000]) {
            samples.length = 0;
            surfaces.clear();
            const seats = Array.from({ length: 4 }, (_, i) => ({
              ...doc.seats[0],
              id: "sharp" + i,
              rowIndex: 0,
              columnIndex: i,
              autoRow: "Q",
              companion: companion && i === 1,
              rowLabel: !companion && !budget && i === 1 ? "K" : "Q",
              seatLabel: ["东1", "2-2", "H5-001", "A8"][i],
              position: { x: i - 1, y: 0, z: 0 },
            }));
            const v = createSceneViewer(
              {
                ...doc,
                seats,
                entities: [
                  {
                    ...doc.entities[0],
                    width: 4,
                    height: 1,
                    rotation: budget ? 0 : 30,
                    section: budget ? undefined : "左区",
                  },
                ],
                underlays: [],
              },
              {
                profile,
                diagnostics: true,
                chunkSize: 2,
                maxResolution: 1,
                cacheBudget: { rowBytes: budget },
                labels: { companion: "伴" },
                lod: { seatLabelPolicy: "settle", showRowLabels: !companion },
              },
            );
            await v.mount(host);
            v.focusSeat("sharp1", { minScale: 2.5, durationMs: 0 });
            await waitRaf();
            await waitRaf();
            const d = v.getRenderDiagnostics();
            if (!budget && !companion) {
              v.focusSeat("sharp1", { minScale: 8, durationMs: 0 });
              await waitRaf();
              await waitRaf();
              const atlas = new Set();
              const visit = (node) => {
                if (node instanceof window.__custom.BitmapText)
                  atlas.add(node.text);
                node.children?.forEach(visit);
              };
              visit(v.getCustomLayer().parent);
              if (!atlas.has("2-2"))
                throw Error(
                  "missing zoomed seat glyphs " + JSON.stringify([...atlas]),
                );
              for (const value of ["K", "左区"])
                if (!samples.some(([t, n]) => t === value && n === 8))
                  throw Error(
                    "missing high density " +
                      JSON.stringify({
                        profile,
                        samples,
                        scale: v.getViewportMetrics().scale,
                      }),
                  );
            }
            result.push({
              profile,
              companion,
              budget,
              bytes: d.rowTextureBytes,
              standaloneBytes: budget
                ? undefined
                : [...surfaces.values()].reduce((a, b) => a + b, 0),
              samples: samples.slice(),
            });
            v.destroy();
            if (host.querySelector("canvas"))
              throw Error("label viewer leaked a canvas");
          }
      }
    } finally {
      proto.fillText = original;
    }
    return result;
  });
  await checkTextLabels(labelsPage);
  await checkSceneLayers(labelsPage);
  await checkFeatures(labelsPage);
  await labelsPage.close();
  console.log("label sampling", JSON.stringify(densities));
  for (const {
    budget,
    bytes,
    samples,
    companion,
    standaloneBytes,
  } of densities) {
    if (!budget)
      assert.ok(
        standaloneBytes > 0 && standaloneBytes <= 4 * 1024 * 1024,
        "label surface fixture exceeded 4 MiB",
      );
    assert.ok(bytes <= budget);
    if (companion) {
      assert.ok(samples.some(([text, scale]) => text === "伴" && scale === 4));
      assert.ok(!samples.some(([text]) => text === "Q"));
      continue;
    }
    if (!budget)
      for (const label of ["K", "东1"])
        assert.ok(
          samples.some(([text, scale]) => text === label && scale === 4),
        );
    assert.ok(
      samples.some(
        ([label, scale]) =>
          label === "Q" && scale === (budget === 90000 ? 3 : 4),
      ),
    );
  }
  for (const mode of [
    "vector",
    "raster",
    "rotated",
    "curved",
    "hidden",
    "hidden-raster",
  ]) {
    const stats = await page.evaluate(async (mode) => {
      const { doc, createSceneViewer, waitRaf } = window.__custom;
      const host = document.getElementById("host");
      host.replaceChildren();
      const entity = {
        ...doc.entities[0],
        width: 4,
        height: 1,
        rotation: mode === "rotated" ? 30 : 0,
      };
      const seats = Array.from({ length: 4 }, (_, i) => ({
        ...doc.seats[0],
        id: "row" + i,
        rowLabel: "A",
        autoRow: "A",
        rowIndex: 0,
        columnIndex: i,
        seatLabel: String(i + 1),
        position: {
          x: i - 1,
          y: 0,
          z: mode === "curved" ? (i - 1) ** 2 * 0.2 : 0,
        },
      }));
      const v = createSceneViewer(
        { ...doc, entities: [entity], seats, underlays: [] },
        {
          profile: "compact",
          diagnostics: true,
          chunkSize: mode.includes("raster") ? 2 : 256,
          lod: {
            showRowLabels: !mode.startsWith("hidden"),
            seatLabelPolicy: "settle",
          },
          theme: { rowLabelColor: "#ff0000", background: "#ffffff" },
        },
      );
      window.rowViewer = v;
      await v.mount(host);
      v.focusSeat("row1", { minScale: 2, durationMs: 0 });
      await waitRaf();
      const rail = v.projectRowRail({ anchor: "viewport-left" });
      const hit = v.hitTest({ clientX: 150, clientY: 150 });
      return { hit: hit.placeId, rail, diag: v.getRenderDiagnostics() };
    }, mode);
    assert.equal(stats.hit, "row1", mode);
    assert.equal(stats.rail[0].rowLabel, "A");
    if (mode.includes("raster"))
      assert.ok(stats.diag.rowRasterChunks > 0, JSON.stringify(stats));
    const before = await countInk();
    assert.equal(
      before.red > 0,
      !mode.startsWith("hidden"),
      JSON.stringify({ mode, before, stats }),
    );
    await page.evaluate(async () => {
      window.rowViewer.patchAppearance({ theme: { rowLabelColor: "#0000ff" } });
      await window.__custom.waitRaf();
    });
    const after = await countInk();
    assert.equal(after.red, 0);
    assert.equal(after.blue > 0, !mode.startsWith("hidden"), mode);
    await page.evaluate(() => window.rowViewer.destroy());
  }

  await page.setViewportSize({ width: 844, height: 390 });
  const railCheck = await page.evaluate(async () => {
    const { doc, createSceneViewer } = window.__custom;
    const host = document.getElementById("host");
    host.style.width = "844px";
    host.style.height = "270px";
    const seats = Array.from({ length: 30 }, (_, i) => {
      const row = Math.floor(i / 3);
      return {
        ...doc.seats[0],
        id: "rail-" + i,
        rowLabel: String(row),
        rowIndex: row,
        columnIndex: i % 3,
        aisleBefore: i === 29,
        position: { x: ((i % 3) - 1) * (row ? 1 : 0.8), y: 0, z: row * 0.65 },
      };
    });
    const readPitch = (viewer) =>
      ["rail-0", "rail-4", "rail-29", "missing"].map(
        (id) => viewer.getSeatPitchMeters(id) ?? null,
      );
    const pitched = createSceneViewer(
      { ...doc, seats },
      { chunkSize: 1, lod: { seatLabelPitch: { showPx: 32 } } },
    );
    const eagerPitch = readPitch(pitched);
    pitched.destroy();
    const v = createSceneViewer({ ...doc, seats }, { chunkSize: 1 });
    const beforeMount = readPitch(v);
    let result;
    try {
      await v.mount(host);
      const options = { anchor: "viewport-left", minHeight: 28, maxHeight: 28 };
      const original = JSON.stringify(seats);
      const all = v.projectRowRail(options);
      const filtered = v.projectRowRail({
        ...options,
        filter: (s) => seats.includes(s),
        formatRowLabel: (s) =>
          seats.includes(s) ? s.rowLabel : "wrong identity",
      });
      if (
        JSON.stringify(seats) !== original ||
        JSON.stringify(filtered) !== JSON.stringify(all)
      )
        throw new Error(
          "Rail snapshots changed legacy inputs or callback identity",
        );
      const spaced = v.projectRowRail({ ...options, minGapPx: 4 });
      result = {
        all,
        spaced,
        beforeMount,
        eagerPitch,
        afterMount: readPitch(v),
      };
    } finally {
      v.destroy();
      host.style.width = "300px";
      host.style.height = "300px";
    }
    return { ...result, afterDestroy: readPitch(v) };
  });
  await page.setViewportSize({ width: 300, height: 300 });
  for (const values of [
    railCheck.beforeMount,
    railCheck.eagerPitch,
    railCheck.afterMount,
  ]) {
    assert.ok(Math.abs(values[0] - 0.8) < 1e-8);
    assert.ok(Math.abs(values[1] - 1) < 1e-8);
    assert.deepEqual(values.slice(2), [null, null]);
  }
  assert.deepEqual(railCheck.afterDestroy, [null, null, null, null]);
  assert.ok(railCheck.spaced.length > 1, JSON.stringify(railCheck));
  assert.ok(
    railCheck.spaced.length < railCheck.all.length,
    JSON.stringify(railCheck),
  );
  for (const [i, item] of railCheck.spaced.entries()) {
    assert.deepEqual(
      item,
      railCheck.all.find((row) => row.rowLabel === item.rowLabel),
    );
    if (i) {
      const prev = railCheck.spaced[i - 1];
      assert.ok(
        item.screenY - prev.screenY >= (item.height + prev.height) / 2 + 4,
      );
    }
  }

  for (const deviceScaleFactor of [1, 2, 3]) {
    const target =
      deviceScaleFactor === 1
        ? page
        : await browser.newPage({
            viewport: { width: 300, height: 300 },
            deviceScaleFactor,
          });
    if (target !== page) {
      await target.goto(server.resolvedUrls.local[0]);
      await target.waitForFunction(() => Boolean(window.__custom));
    }
    const titleDensities = await target.evaluate(async () => {
      window.__custom.viewer.destroy();
      const { doc, createSceneViewer, waitRaf } = window.__custom;
      const host = document.getElementById("host");
      const labels = new Map();
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
        if (text.startsWith("Probe") || text === "主舞台")
          labels.set(text, this.getTransform().a);
        return fillText.call(this, text, ...args);
      };
      const stage = {
        ...doc.entities[0],
        id: "stage-title",
        kind: "stage",
        name: "Probe stage",
        position: { x: 0, y: 0, z: -1.6 },
      };
      const longTitle = {
        ...stage,
        id: "long-title",
        name: "Probe " + "wide title ".repeat(8),
        position: { x: 0, y: 0, z: 1.6 },
      };
      const rows = {
        ...doc.entities[0],
        appearance: { caption: "Probe section" },
      };
      const seat = {
        ...doc.seats[0],
        rowLabel: "Probe row",
        customRowLabel: true,
      };
      const table = {
        ...stage,
        id: "table-probe",
        name: "主舞台",
        rotation: 17,
        kind: "table",
        position: { x: 0, y: 0, z: 0 },
      };
      // Same 110 x 64 block as the narrow standing-area regression, in metres.
      const ring = (r) =>
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([x, z]) => ({ x: x * 5.5 * r, y: 0, z: z * 3.2 * r }));
      const narrow = {
        ...table,
        kind: "standing",
        id: "narrow",
        capacity: 1,
        width: 5.5,
        depth: 3.2,
        name: "Probe 极窄带孔站区测试",
        outline: ring(0.5),
        holes: [ring(0.26)],
      };
      async function capture(profile, showTableLabels, zoom = false, cap) {
        labels.clear();
        const v = createSceneViewer(
          {
            ...doc,
            entities: [
              rows,
              stage,
              longTitle,
              table,
              narrow,
              {
                ...narrow,
                id: "solid",
                holes: undefined,
                name: "Probe 无孔站区测试文字",
              },
            ],
            seats: [seat],
            layers: undefined,
          },
          {
            profile,
            maxResolution: profile === "compact" ? cap : 1,
            theme: { showTableLabels },
          },
        );
        try {
          await v.mount(host);
          await waitRaf();
          if (zoom) {
            v.focusSeat(seat.id, { minScale: 8, durationMs: 0 });
            for (let i = 0; i < 6; i++) await waitRaf();
            const high = labels.get("主舞台");
            v.fit({ padding: 12, durationMs: 0 });
            for (let i = 0; i < 6; i++) await waitRaf();
            return [high, labels.get("主舞台")];
          }
          const canvas = host.querySelector("canvas");
          // Only the holed block should omit the fitted text. The solid
          // control retains legacy fitting regardless of platform font metrics.
          if (!labels.delete("Probe 无孔站区测试文字 · 1"))
            throw new Error("solid standing title missing");
          return { labels: Object.fromEntries(labels), width: canvas.width };
        } finally {
          v.destroy();
        }
      }
      try {
        return {
          capped: (await capture("compact", true, false, 2)).width,
          zoom: await capture("compact", true, true),
          hidden: (await capture("compact", false)).labels["主舞台"] ?? null,
          compact: await capture("compact"),
          balanced: await capture("balanced"),
        };
      } finally {
        CanvasRenderingContext2D.prototype.fillText = fillText;
      }
    });
    assert.deepEqual(titleDensities, {
      capped: 300 * Math.min(2, deviceScaleFactor),
      zoom: [8, 3],
      hidden: null,
      compact: {
        labels: {
          "Probe stage": 3,
          主舞台: 3,
          "Probe section": 3,
          "Probe row": 4,
          ["Probe " + "wide title ".repeat(8)]: 2,
        },
        width: 300,
      },
      balanced: {
        labels: {
          "Probe stage": 2,
          主舞台: 2,
          "Probe section": 3,
          "Probe row": 4,
          ["Probe " + "wide title ".repeat(8)]: 2,
        },
        width: 300,
      },
    });

    if (target !== page) await target.close();
  }
  // The editor accepts ViewerLodOptions too. Exercise the real editor path,
  // not just the read-only viewer with a similar options type.
  for (const showRowLabels of [true, false]) {
    await page.evaluate(
      async ({ layout, entry, showRowLabels }) => {
        const { block } = await import(layout);
        const { VenueEditor } = await import(entry);
        const container = document.getElementById("host");
        const b = block("rows", "A", 0, 0, "a", { rows: 3, cols: 5 });
        const data = {
          version: 1,
          id: "p",
          name: "p",
          metersPerUnit: 0.03,
          bands: [{ id: "a", name: "A", color: "#0000ff" }],
          areas: [{ id: "f", name: "F", elevation: 0, blocks: [b] }],
        };
        const editor = new VenueEditor({
          container,
          data,
          theme: { rowLabelColor: "#ff0000" },
          lod: { showRowLabels },
        });
        window.testEditor = editor;
        await editor.ready;
        await window.__custom.waitRaf();
      },
      {
        layout: "/@fs" + resolve("packages/venue-engine/dist/layout.js"),
        entry: "/@fs" + resolve("packages/venue-engine/dist/editor.js"),
        showRowLabels,
      },
    );
    const ink = await countInk();
    assert.ok(ink.blue > 0, "editor seats must remain visible");
    // At fit scale a bitmap digit can have only antialiased edges. Check
    // red coverage there and require saturated red at twice the scale.
    await page.evaluate(async () => {
      window.testEditor.scale(2);
      await window.__custom.waitRaf();
    });
    const zoomed = await countInk();
    await page.evaluate(() => window.testEditor.destroy());
    const detail = JSON.stringify({ showRowLabels, ink, zoomed });
    assert.equal(ink.redTint > 0, showRowLabels, detail);
    assert.ok(zoomed.blue > 0, detail);
    assert.equal(zoomed.red > 0, showRowLabels, detail);
  }

  // Compact overview uses a separate spatial replay path from 2,000 seats.
  // Clearing a live color must match a fresh atlas for both disabled and
  // ordinary seats with missing palette entries.
  const replay = await page.evaluate(async () => {
    const { doc, createSceneViewer, waitRaf } = window.__custom;
    const seats = Array.from({ length: 2000 }, (_, i) => ({
      ...doc.seats[0],
      id: "atlas-" + i,
      disabled: i % 2 === 0,
      styleId: "unknown",
      position: { x: (i % 50) - 25, y: 0, z: Math.floor(i / 50) - 20 },
      rowIndex: Math.floor(i / 50),
      columnIndex: i % 50,
      seatLabel: String(i + 1),
    }));
    const viewer = createSceneViewer(
      {
        ...doc,
        entities: [{ ...doc.entities[0], width: 52, depth: 42 }],
        seats,
      },
      {
        profile: "compact",
        chunkSize: 16,
        lod: { overviewMaxScale: 20 },
        theme: {
          fallbackColor: "#ed3456",
          seat: { disabled: { color: "#aaccee" } },
        },
      },
    );
    const proto = CanvasRenderingContext2D.prototype;
    const fill = proto.fillRect;
    let fills = 0;
    let atlas;
    proto.fillRect = function (x, y, width, height) {
      if (width === 14 && height === 14) {
        atlas = this.canvas;
        fills++;
      }
      return fill.call(this, x, y, width, height);
    };
    try {
      await viewer.mount(document.getElementById("host"));
      await waitRaf();
      const pixels = () =>
        atlas.getContext("2d").getImageData(0, 0, atlas.width, atlas.height)
          .data;
      const baseline = pixels();
      const patch = (state) =>
        viewer.patchSeatStates([
          ["atlas-1024", state],
          ["atlas-1025", state],
        ]);
      patch({ colorKey: "vip" });
      await waitRaf();
      const changed = pixels().some((v, i) => v !== baseline[i]);
      fills = 0;
      patch(null);
      await waitRaf();
      const incremental = pixels();
      const sparse = fills;
      fills = 0;
      viewer.setPalette(doc.presentation.palette);
      await waitRaf();
      const full = pixels();
      let delta = 0;
      // Compare premultiplied RGB and alpha, as in the packed GPU test.
      // Canvas readback amplifies rounding at translucent clip edges.
      for (let i = 0; i < full.length; i += 4) {
        const a = full[i + 3],
          b = incremental[i + 3];
        delta = Math.max(delta, Math.abs(a - b));
        for (let c = i; c < i + 3; c++)
          delta = Math.max(
            delta,
            Math.abs(
              Math.round((full[c] * a) / 255) -
                Math.round((incremental[c] * b) / 255),
            ),
          );
      }
      return { changed, sparse, full: fills, delta };
    } finally {
      proto.fillRect = fill;
      viewer.destroy();
    }
  });
  assert.ok(
    replay.changed && replay.sparse > 0 && replay.sparse < 2000,
    JSON.stringify(replay),
  );
  assert.equal(replay.full, 2000);
  assert.ok(replay.delta <= 1, JSON.stringify(replay));

  // The same seat appearance applies to vector seats and cached runs.
  for (const mode of ["vector", "rowRaster", "overview"]) {
    const path = await page.evaluate(async (mode) => {
      const { doc, createSceneViewer, waitRaf } = window.__custom;
      const host = document.getElementById("host");
      const seats = Array.from({ length: 4 }, (_, i) => ({
        ...doc.seats[0],
        id: "style-" + i,
        disabled: i === 1,
        hasNote: i === 1 || i === 2,
        rowIndex: 0,
        columnIndex: i,
        seatLabel: String(i + 1),
        rotation: 27,
        position: { x: (i - 1) * 1.1, y: 0, z: 0 },
      }));
      const viewer = createSceneViewer(
        { ...doc, entities: [doc.entities[0]], seats },
        {
          profile: "compact",
          diagnostics: true,
          chunkSize: 2,
          cacheBudget: mode === "rowRaster" ? {} : { rowBytes: 0 },
          lod: {
            showRowLabels: false,
            seatLabelPolicy: "never",
            ...(mode === "overview" && {
              overviewMinSeats: 1,
              overviewMaxScale: 20,
            }),
          },
          theme: {
            background: "#ffffff",
            noteFill: "#ff00ff",
            noteStroke: "#ff00ff",
          },
        },
      );
      window.styleViewer = viewer;
      await viewer.mount(host);
      viewer.focusSeat("style-1", { minScale: 2, durationMs: 0 });
      await waitRaf();
      return viewer.getRenderDiagnostics();
    }, mode);
    assert.ok(path, "detail diagnostics expected");
    assert.equal(path.detailMode, mode);
    const baseline = await countInk();
    assert.ok(
      baseline.green > 0 && (mode === "overview" || baseline.note > 0),
      "unconfigured appearance",
    );
    assert.equal(baseline.pale, 0);
    await page.evaluate(async () => {
      window.styleViewer.patchAppearance({
        theme: { seat: { disabled: { color: "#aaccee", showNote: false } } },
      });
      await window.__custom.waitRaf();
    });
    const hiddenNote = await countInk();
    assert.ok(
      hiddenNote.pale > 0 && hiddenNote.green > 0,
      "only disabled seat changes color",
    );
    if (mode !== "overview")
      assert.ok(
        hiddenNote.note > 0 && hiddenNote.note < baseline.note,
        "ordinary note remains",
      );
    const picked = await page.evaluate(async () => {
      const v = window.styleViewer;
      v.patchAppearance({ theme: { seat: { disabled: { strike: true } } } });
      await window.__custom.waitRaf();
      const seat = v.getSeat("style-1");
      return {
        hit: v.hitTest({ clientX: 150, clientY: 150 }).placeId,
        disabled: seat.disabled,
        hasNote: seat.hasNote,
        tags: seat.tags,
      };
    });
    assert.deepEqual(picked, {
      hit: "style-1",
      disabled: true,
      hasNote: true,
      tags: ["fixture-only"],
    });
    const struck = await countInk();
    if (mode === "overview") assert.deepEqual(struck, hiddenNote);
    else
      assert.ok(
        struck.strikeInk > hiddenNote.strikeInk && struck.pale > 0,
        JSON.stringify({ mode, struck, hiddenNote }),
      );
    assert.equal(
      struck.note,
      hiddenNote.note,
      "partial theme patch preserves note visibility",
    );
    await page.evaluate(async () => {
      window.styleViewer.patchSeatStates([["style-1", { color: "#0000ff" }]]);
      await window.__custom.waitRaf();
    });
    const overridden = await countInk();
    assert.ok(
      overridden.blue > 0 && overridden.pale === 0,
      "explicit seat color wins",
    );
    // A live key may equal the original styleId. Clearing it must still repaint.
    await page.evaluate(async () => {
      window.styleViewer.patchSeatStates([["style-1", { colorKey: "vip" }]]);
      await window.__custom.waitRaf();
    });
    assert.equal(
      (await countInk()).pale,
      0,
      "palette state wins over disabled color",
    );
    await page.evaluate(async () => {
      window.styleViewer.patchSeatStates([["style-1", null]]);
      await window.__custom.waitRaf();
    });
    assert.ok((await countInk()).pale > 0, "clearing restores disabled color");
    await page.evaluate(async () => {
      window.styleViewer.patchSeatStates([["style-1", { colorKey: "sold" }]]);
      await window.__custom.waitRaf();
    });
    assert.ok((await countInk()).pale > 0, "unknown key keeps disabled color");
    await page.evaluate(async () => {
      window.styleViewer.setPalette([
        { id: "vip", color: "#00aa55" },
        { id: "sold", color: "#0000ff" },
      ]);
      await window.__custom.waitRaf();
    });
    const recolored = await countInk();
    assert.ok(
      recolored.blue > 0 && recolored.pale === 0,
      "palette replacement resolves live key",
    );
    await page.evaluate(() => window.styleViewer.destroy());
  }

  await page.evaluate(
    async ({ layout, entry }) => {
      const { block } = await import(layout);
      const { VenueEditor } = await import(entry);
      const b = block("rows", "A", 0, 0, "a", {
        cols: 3,
        rotation: 30,
        overrides: {
          "0-1": { disabled: true, tags: ["crew"], note: "maintenance" },
          "0-2": { note: "ordinary" },
        },
      });
      const data = {
        version: 1,
        id: "p",
        name: "P",
        metersPerUnit: 0.03,
        bands: [{ id: "a", name: "A", color: "#00aa55" }],
        areas: [{ id: "f", name: "F", elevation: 0, blocks: [b] }],
      };
      const editor = new VenueEditor({
        container: document.getElementById("host"),
        data,
        lod: { showRowLabels: false, detailLabelMinScale: 20 },
        theme: { noteFill: "#ff00ff", noteStroke: "#ff00ff" },
      });
      window.testEditor = editor;
      await editor.ready;
      await window.__custom.waitRaf();
    },
    {
      layout: "/@fs" + resolve("packages/venue-engine/dist/layout.js"),
      entry: "/@fs" + resolve("packages/venue-engine/dist/editor.js"),
    },
  );
  await page.evaluate(async () => {
    const ed = window.testEditor;
    const id = ed.exportPlan().areas[0].blocks[0].id;
    ed.setBlockLocked(id, true);
    if (!ed.exportPlan().areas[0].blocks[0].locked)
      throw Error("wrapper did not apply lock");
    ed.undo();
    await window.__custom.waitRaf();
  });
  const editorBaseline = await countInk();
  assert.ok(editorBaseline.note > 0 && editorBaseline.green > 0);
  assert.equal(editorBaseline.pale, 0);
  const editorSeat = await page.evaluate(async () => {
    const editor = window.testEditor;
    editor.setTheme({
      seat: { disabled: { color: "#aaccee", showNote: false, strike: true } },
    });
    await window.__custom.waitRaf();
    const result = {
      dirty: editor.dirty,
      ...editor.exportPlan().areas[0].blocks[0].overrides["0-1"],
    };
    return result;
  });
  const editorStyled = await countInk();
  assert.ok(editorStyled.green > 0 && editorStyled.pale > 0);
  assert.ok(editorStyled.note > 0 && editorStyled.note < editorBaseline.note);
  assert.deepEqual(editorSeat, {
    dirty: false,
    disabled: true,
    tags: ["crew"],
    note: "maintenance",
  });
  // With all blocks selected the old atlas must not show behind the vectors.
  await page.evaluate(
    async (entry) => {
      const plan = window.testEditor.exportPlan();
      window.testEditor.destroy();
      const { createScene, createEditor } = await import(entry);
      const core = createEditor(plan);
      const scene = createScene(core, {
        lod: { overviewMinSeats: 1, overviewMaxScale: 20 },
        theme: { seat: { size: 6, disabled: { color: "#aaccee" } } },
      });
      await scene.mount(document.getElementById("host"));
      await window.__custom.waitRaf();
      window.overviewEditor = { core, scene, id: plan.areas[0].blocks[0].id };
    },
    "/@fs" + resolve("packages/venue-engine/dist/editor.js"),
  );
  assert.ok((await countInk()).pale > 0, "editor atlas uses disabled color");
  const beforeLock = (await countInk()).lockInk;
  await page.evaluate(async () => {
    const { core, id } = window.overviewEditor;
    core.execute([{ blockId: id, op: "lock", value: true }]);
    await window.__custom.waitRaf();
  });
  assert.ok(
    (await countInk()).lockInk > beforeLock + 12,
    "draws a lock on the overview",
  );
  await page.evaluate(async () => {
    const { core } = window.overviewEditor;
    core.undo();
    await window.__custom.waitRaf();
  });
  assert.equal((await countInk()).lockInk, beforeLock, "undo removes the lock");

  await page.evaluate(async () => {
    const { core, scene, id } = window.overviewEditor;
    core.select([id]);
    scene.setTheme({ seat: { disabled: { color: "#0000ff" } } });
    await window.__custom.waitRaf();
  });
  const selectedInk = await countInk();
  assert.ok(
    selectedInk.blue > 0 && selectedInk.pale === 0,
    "no stale atlas behind selection",
  );
  await page.evaluate(async () => {
    window.overviewEditor.core.select([]);
    await window.__custom.waitRaf();
  });
  assert.ok((await countInk()).blue > 0, "restored atlas uses patched theme");
  await page.evaluate(async () => {
    const { core, scene } = window.overviewEditor;
    const zone = core.make("boundary", { x: 0, y: 0 });
    core.add(zone);
    core.select([]);
    scene.setTheme({
      boundaryStyle: () => ({
        color: "#0000ff",
        strokeColor: "#ff0000",
        strokeAlpha: 0.96,
        strokeWidth: 6,
        fillAlpha: 0,
      }),
    });
    scene.fit();
    await window.__custom.waitRaf();
  });
  assert.ok((await countInk()).red > 0, "configured boundary in overview");
  await page.evaluate(async () => {
    const { core, scene } = window.overviewEditor;
    core.select([core.area.value.blocks[0].id]);
    scene.setTheme({
      boundaryStyle: () => ({
        color: "#0000ff",
        strokeColor: "#ff00ff",
        strokeWidth: 6,
        fillAlpha: 0,
      }),
    });
    await window.__custom.waitRaf();
  });
  const boundaryInk = await countInk();
  assert.ok(
    boundaryInk.note > 0 && boundaryInk.red === 0,
    "boundary switches to vector after theme patch",
  );

  await page.evaluate(() => {
    window.overviewEditor.scene.destroy();
    window.overviewEditor.core.destroy();
  });

  const registryRefresh = await page.evaluate(
    async ({ entry, layout }) => {
      const { createEntityRegistry, VenueEditor } = await import(entry);
      const { block } = await import(layout);
      const data = window.testEditor.exportPlan();
      data.areas[0].blocks = [block("stage", "Stage", 0, 0, "a")];
      const registry = createEntityRegistry();
      const subscribe = registry.subscribe;
      let active = 0,
        draws = 0;
      registry.subscribe = (fn) => {
        const off = subscribe(fn);
        active++;
        return () => {
          active--;
          off();
        };
      };
      const options = {
        container: document.getElementById("host"),
        data,
        entityRegistry: registry,
        maxResolution: 1,
        snapping: { joinPx: 0 },
      };
      let rejected = false;
      try {
        new VenueEditor({ ...options, snapping: { alignPx: -1 } });
      } catch (error) {
        rejected = error.code === "INVALID_ARGUMENT";
      }
      if (!rejected) throw new Error("snapping option lost");
      const editor = new VenueEditor(options);
      options.entityRegistry = createEntityRegistry();
      const first = editor.toolDescriptors[0];
      first.capabilities.length = 0;
      first.id = "changed";
      await editor.ready;
      await window.__custom.waitRaf();
      registry.register("stage", {
        draw2D() {
          draws++;
          return true;
        },
      });
      await window.__custom.waitRaf();
      const updated =
        draws > 0 &&
        active === 1 &&
        editor.toolDescriptors[0].id === "select" &&
        editor.toolDescriptors[0].capabilities.length > 0;
      registry.unregister("stage");
      await window.__custom.waitRaf();
      const clean = !editor.dirty;
      const target = editor.pickTarget({
        pointerId: 1,
        clientX: 0,
        clientY: 0,
        button: 0,
        shiftKey: false,
        altKey: false,
      });
      const validPick =
        target === undefined || typeof target.blockId === "string";
      editor.destroy();
      editor.destroy();
      return { updated, active, clean, validPick };
    },
    {
      entry: "/@fs" + resolve("packages/venue-engine/dist/editor.js"),
      layout: "/@fs" + resolve("packages/venue-engine/dist/layout.js"),
    },
  );
  assert.deepEqual(registryRefresh, {
    updated: true,
    active: 0,
    clean: true,
    validPick: true,
  });

  // BUG-005: same-size seat selection modes preserve bounding box and native fast path.
  const measureBox = async (theme, selected) => {
    await page.evaluate(
      async ({ theme, selected }) => {
        const { createSceneViewer, waitRaf } = window.__custom;
        const host = document.getElementById("host");
        window.__selViewer?.destroy();
        host.innerHTML = "";
        const doc = {
          schemaVersion: 1,
          id: "sel-e2e-box",
          name: "Sel",
          coordinates: {
            unit: "m",
            up: "Y",
            plane: "XZ",
            rotation: "clockwise-degrees",
          },
          presentation: {
            metersPerUnit: 0.05,
            palette: [{ id: "a", color: "#0088ff" }],
          },
          floors: [{ id: "f1", name: "F1", elevation: 0 }],
          entities: [
            {
              id: "r1",
              floorId: "f1",
              kind: "rows",
              name: "R1",
              position: { x: 0, y: 0, z: 0 },
              rotation: 0,
              width: 2,
              depth: 2,
              height: 0.5,
            },
          ],
          seats: [
            {
              id: "s0",
              floorId: "f1",
              entityId: "r1",
              position: { x: 0, y: 0, z: 0 },
              rotation: 0,
              rowLabel: "",
              seatLabel: "",
              rowIndex: 0,
              columnIndex: 0,
              styleId: "a",
              accessible: false,
              companion: false,
              aisleBefore: false,
            },
          ],
        };
        const v = createSceneViewer(doc, {
          theme: { background: "#ffffff", ...theme },
          maxResolution: 1,
        });
        window.__selViewer = v;
        await v.mount(host);
        v.focusSeat("s0", { minScale: 4, durationMs: 0 });
        if (selected) v.select(["s0"]);
        await waitRaf();
        await waitRaf();
      },
      { theme, selected },
    );
    const shot = await page.screenshot({
      clip: { x: 0, y: 0, width: 300, height: 300 },
    });
    return page.evaluate(async (b64) => {
      const img = new Image();
      img.src = "data:image/png;base64," + b64;
      await img.decode();
      const snap = document.createElement("canvas");
      snap.width = img.width;
      snap.height = img.height;
      const ctx = snap.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const { data, width, height } = ctx.getImageData(
        0,
        0,
        img.width,
        img.height,
      );
      let minX = width,
        maxX = -1,
        minY = height,
        maxY = -1;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          if (
            data[i + 3] > 20 &&
            (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245)
          ) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      window.__selViewer?.destroy();
      window.__selViewer = undefined;
      return { w: maxX - minX + 1, h: maxY - minY + 1 };
    }, shot.toString("base64"));
  };
  const outlineTheme = { seat: { shape: "circle", size: 14.8 } };
  const fillTheme = {
    seat: {
      shape: "circle",
      size: 14.8,
      selection: { mode: "fill", fill: "#10b981" },
    },
  };
  const insetTheme = {
    seat: {
      shape: "rounded-rect",
      size: 14.8,
      selection: { mode: "inset", stroke: "#10b981" },
    },
  };
  const selResult = {
    outlineBase: await measureBox(outlineTheme, false),
    outlineSel: await measureBox(outlineTheme, true),
    fillBase: await measureBox(fillTheme, false),
    fillSel: await measureBox(fillTheme, true),
    insetBase: await measureBox(insetTheme, false),
    insetSel: await measureBox(insetTheme, true),
    ...(await page.evaluate(async () => {
      const { createSceneViewer, waitRaf } = window.__custom;
      const host = document.getElementById("host");
      const doc = {
        schemaVersion: 1,
        id: "sel-e2e-fast",
        name: "SelFast",
        coordinates: {
          unit: "m",
          up: "Y",
          plane: "XZ",
          rotation: "clockwise-degrees",
        },
        presentation: {
          metersPerUnit: 0.05,
          palette: [{ id: "a", color: "#0088ff" }],
        },
        floors: [{ id: "f1", name: "F1", elevation: 0 }],
        entities: [
          {
            id: "r1",
            floorId: "f1",
            kind: "rows",
            name: "R1",
            position: { x: 0, y: 0, z: 0 },
            rotation: 0,
            width: 4,
            depth: 4,
            height: 0.5,
          },
        ],
        seats: Array.from({ length: 8 }, (_, i) => ({
          id: "s" + i,
          floorId: "f1",
          entityId: "r1",
          position: { x: (i % 4) * 1.2, y: 0, z: Math.floor(i / 4) * 1.2 },
          rotation: 0,
          rowLabel: i < 4 ? "A" : "B",
          autoRow: i < 4 ? "A" : "B",
          seatLabel: String((i % 4) + 1),
          rowIndex: Math.floor(i / 4),
          columnIndex: i % 4,
          styleId: "a",
          accessible: false,
          companion: false,
          aisleBefore: false,
        })),
      };
      const runFast = async (theme, renderHooks) => {
        host.innerHTML = "";
        const v = createSceneViewer(doc, {
          profile: "compact",
          chunkSize: 2,
          lod: { seatLabelPolicy: "settle" },
          theme: { background: "#ffffff", ...theme },
          renderHooks,
          diagnostics: true,
        });
        await v.mount(host);
        v.focusSeat("s0", { minScale: 2, durationMs: 0 });
        v.select(["s7"]);
        for (let i = 0; i < 4; i++) await waitRaf();
        const diag = v.getRenderDiagnostics();
        v.destroy();
        return { mode: diag?.detailMode, raster: diag?.rowRasterChunks };
      };
      return {
        fillFast: await runFast({
          seat: {
            shape: "circle",
            selection: { mode: "fill", fill: "#10b981" },
          },
        }),
        hookFast: await runFast(
          { seat: { shape: "circle" } },
          {
            drawSelection({ graphics, seat }) {
              graphics.circle(seat.x, seat.y, 7.4).fill("#10b981");
              return true;
            },
          },
        ),
      };
    })),
  };
  assert.ok(
    selResult.outlineSel.w > selResult.outlineBase.w + 4,
    "default outline selection expands outer bounds: " +
      JSON.stringify(selResult),
  );
  assert.ok(
    Math.abs(selResult.fillSel.w - selResult.fillBase.w) <= 1 &&
      Math.abs(selResult.fillSel.h - selResult.fillBase.h) <= 1,
    "fill selection keeps exact seat bounds: " + JSON.stringify(selResult),
  );
  assert.ok(
    Math.abs(selResult.insetSel.w - selResult.insetBase.w) <= 1 &&
      Math.abs(selResult.insetSel.h - selResult.insetBase.h) <= 1,
    "inset selection keeps exact seat bounds: " + JSON.stringify(selResult),
  );
  assert.ok(
    selResult.fillFast.raster > 0 &&
      (selResult.fillFast.mode === "rowRaster" ||
        selResult.fillFast.mode === "mixed"),
    "fill selection preserves rowRaster fast path: " +
      JSON.stringify(selResult.fillFast),
  );
  assert.ok(
    selResult.hookFast.raster > 0 &&
      (selResult.hookFast.mode === "rowRaster" ||
        selResult.hookFast.mode === "mixed"),
    "drawSelection-only hook preserves rowRaster fast path: " +
      JSON.stringify(selResult.hookFast),
  );

  assert.deepEqual(errors, []);

  console.log("viewer-customize-e2e tests passed", {
    replay,
    centerPixel: res.centerPixel,
    customSeatCalls: res.customSeatCalls,
    ariaLabel: res.ariaLabel,
    selResult,
  });
} finally {
  await browser?.close();
  await server.close();
  rmSync(tmp, { recursive: true, force: true });
}
