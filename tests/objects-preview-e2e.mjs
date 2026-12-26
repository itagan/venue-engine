// Real-browser verification for mountObjectEditor read-only preview + marker projection:
//   - setPreviewShapes: add / replace / clear, floor filtering, non-pickable
//   - setMarkers / patchMarkers / projectMarkers: screen coordinates, floor switching, validation
//   - compatibility with renderHooks.drawEntity and handle dragging
//   - destroy() releases the canvas and rejects further calls
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "venue-preview-e2e-")));
const objectsEntry = resolve("packages/venue-engine/dist/objects.js");

writeFileSync(
  join(tmp, "index.html"),
  `<!doctype html><html><head><link rel="icon" href="data:,"></head><body style="margin:0"><div id="host" style="width:400px;height:300px"></div><script type="module" src="/main.js"></script></body></html>`,
);
writeFileSync(
  join(tmp, "main.js"),
  `import { mountObjectEditor, createEntityRegistry } from ${JSON.stringify("/@fs" + objectsEntry)};
const entity = (id, floorId, x, z) => ({
  id, floorId, kind: "object", name: id, position: { x, y: 0, z },
  rotation: 0, width: 2, depth: 2, height: 1,
});
const doc = {
  schemaVersion: 2, id: "preview-e2e", name: "Preview E2E",
  coordinates: { unit: "m", up: "Y", plane: "XZ", rotation: "clockwise-degrees" },
  presentation: { metersPerUnit: 0.05, palette: [{ id: "vip", color: "#00aa55" }] },
  floors: [{ id: "f1", name: "F1", elevation: 0 }, { id: "f2", name: "F2", elevation: 4 }],
  entities: [
    { ...entity("left", "f1", -6, 0), spatial: { pickable: true } }, entity("right", "f1", 6, 0),
    { ...entity("rows", "f1", 0, 6), kind: "rows" },
    entity("upstairs", "f2", 0, 0),
  ],
  seats: [{
    id: "s1", floorId: "f1", entityId: "rows", position: { x: 0, y: 0, z: 6 },
    rotation: 0, rowLabel: "1", seatLabel: "1", styleId: "vip",
    accessible: false, companion: false, aisleBefore: false,
  }],
};
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
window.__e = { mountObjectEditor, createEntityRegistry, doc, frame };
window.__ready = true;
`,
);

const server = await createServer({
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
  optimizeDeps: { exclude: [objectsEntry] },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.__ready === true, null, {
    timeout: 20000,
  });

  const pixel = async (x, y) => {
    const shot = await page.screenshot({
      clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 },
    });
    return page.evaluate(async (data) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, shot.toString("base64"));
  };
  const isRed = ([r, g, b]) => r > 200 && g < 60 && b < 60;

  // A new draft starts empty. The initial frame and later fits must include
  // the visible room even before the first piece of furniture is placed.
  const rooms = await page.evaluate(async () => {
    const { mountObjectEditor, doc, frame } = window.__e;
    const results = [];
    for (const origin of ["northwest-floor", "center"]) {
      const room = { width: 36, depth: 24, height: 4, origin };
      const snapshot = {
        document: { ...doc, room, entities: [], seats: [] },
        draftId: "empty",
        revision: 1,
        selection: [],
        locked: [],
      };
      const editor = await mountObjectEditor(
        document.getElementById("host"),
        snapshot,
        {
          select() {},
          commit() {},
          enabled: () => true,
          snap: () => true,
          tools: () => ({
            room,
            features: [],
            locked: true,
            draw: false,
            measure: false,
            grid: false,
            rulers: false,
            names: "hidden",
            seats: "hidden",
          }),
        },
      );
      const x = origin === "northwest-floor" ? 18 : 0;
      const z = origin === "northwest-floor" ? 12 : 0;
      await frame();
      results.push(editor.screenPoint(x, z));
      editor.update({
        ...snapshot,
        revision: 2,
        document: {
          ...snapshot.document,
          entities: [{ ...doc.entities[0], position: { x: x + 10, y: 0, z } }],
        },
      });
      editor.fit();
      results.push(editor.screenPoint(x, z));
      results.push(editor.screenPoint(x + 18, z + 12));
      const canvas = document.querySelector("#host canvas");
      const start = editor.screenPoint(x + 10, z);
      function pointer(type, dx, altKey = false) {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            isPrimary: true,
            button: 0,
            clientX: start.x + dx,
            clientY: start.y + 2,
            altKey,
          }),
        );
      }
      pointer("pointerdown", 0);
      pointer("pointermove", 25);
      await frame();
      if (!(Number(canvas.dataset.guides) > 0))
        throw new Error("missing room guide");
      pointer("pointermove", 26, true);
      await frame();
      if (canvas.dataset.guides !== "0")
        throw new Error("Alt must bypass snapping");
      pointer("pointercancel", 26);
      editor.destroy();
    }
    return results;
  });
  for (const [i, p] of rooms.entries()) {
    if (i % 3 === 2)
      assert.ok(p.x > 200 && p.x < 400 && p.y > 150 && p.y < 300);
    else
      assert.ok(
        Math.abs(p.x - 200) < 1 && Math.abs(p.y - 150) < 1,
        JSON.stringify(p),
      );
  }

  // Mount and expose the editor handle plus recorded callbacks.
  await page.evaluate(async () => {
    const { mountObjectEditor, doc } = window.__e;
    const calls = { select: [], commit: [], draw: 0 };
    const snapshot = (floorId) => ({
      document: doc,
      draftId: "d",
      revision: 1,
      selection: [],
      locked: [],
      floorId,
    });
    window.__calls = calls;
    window.__snapshot = snapshot;
    window.__editor = await mountObjectEditor(
      document.getElementById("host"),
      snapshot("f1"),
      {
        select: (ids) => calls.select.push(ids),
        commit: (i) => calls.commit.push(i),
        enabled: () => true,
        snap: () => false,
        entityRegistry: window.__e.createEntityRegistry({
          object: { defaultPickable: false },
        }),
        showRoom: false,
        showFeatures: false,
        renderHooks: {
          drawEntity({ entity }) {
            if (entity.id === "right") calls.draw++;
            return false;
          },
        },
      },
    );
    await window.__e.frame();
  });
  const sp = (x, z) =>
    page.evaluate(([x, z]) => window.__editor.screenPoint(x, z), [x, z]);
  const frame = () => page.evaluate(() => window.__e.frame());

  const origin = await sp(0, 0);
  assert.ok(origin.x > 0 && origin.x < 400 && origin.y > 0 && origin.y < 300);
  assert.ok(!isRed(await pixel(origin.x, origin.y)), "no ghost initially");
  assert.ok(
    (await page.evaluate(() => window.__calls.draw)) > 0,
    "drawEntity hook runs",
  );

  // Ghost add -> pixel turns red; replace -> moves; clear -> gone.
  await page.evaluate(() =>
    window.__editor.setPreviewShapes([
      {
        kind: "rect",
        x: 0,
        z: 0,
        width: 3,
        depth: 3,
        fill: "#ff0000",
        fillAlpha: 1,
        stroke: null,
      },
    ]),
  );
  await frame();
  assert.ok(isRed(await pixel(origin.x, origin.y)), "ghost rect painted");
  await page.evaluate(() =>
    window.__editor.setPreviewShapes([
      {
        kind: "circle",
        x: 0,
        z: 0,
        radius: 1.5,
        fill: "#ff0000",
        fillAlpha: 1,
        stroke: "#ff0000",
        dash: true,
      },
      {
        kind: "polygon",
        points: [
          { x: 8, z: 4 },
          { x: 10, z: 4 },
          { x: 9, z: 6 },
        ],
        fill: null,
        stroke: "#0000ff",
      },
    ]),
  );
  await frame();
  assert.ok(isRed(await pixel(origin.x, origin.y)), "circle replaced rect");
  await page.evaluate(() => window.__editor.setPreviewShapes([]));
  await frame();
  assert.ok(!isRed(await pixel(origin.x, origin.y)), "ghost cleared");

  // Floor filtering: f2-only ghost is hidden on f1 and shown after switching.
  const floorGhost = [
    {
      kind: "rect",
      x: 0,
      z: 0,
      width: 3,
      depth: 3,
      fill: "#ff0000",
      fillAlpha: 1,
      stroke: null,
      floorId: "f2",
    },
  ];
  await page.evaluate((g) => window.__editor.setPreviewShapes(g), floorGhost);
  await frame();
  assert.ok(!isRed(await pixel(origin.x, origin.y)), "f2 ghost hidden on f1");
  await page.evaluate(() => window.__editor.update(window.__snapshot("f2")));
  await frame();
  const o2 = await sp(0, 0);
  assert.ok(isRed(await pixel(o2.x, o2.y)), "f2 ghost visible on f2");
  await page.evaluate(() => {
    window.__editor.setPreviewShapes([]);
    window.__editor.update(window.__snapshot("f1"));
  });
  await frame();

  // Invalid input throws and does not corrupt the previous set.
  const invalid = await page.evaluate(() => {
    window.__editor.setPreviewShapes([
      {
        kind: "rect",
        x: 0,
        z: 0,
        width: 3,
        depth: 3,
        fill: "#ff0000",
        fillAlpha: 1,
        stroke: null,
      },
    ]);
    const codes = [];
    for (const bad of [
      [{ kind: "rect", x: NaN, z: 0, width: 1, depth: 1 }],
      [{ kind: "circle", x: 0, z: 0, radius: -1 }],
      [{ kind: "polygon", points: [{ x: 0, z: 0 }] }],
      [{ kind: "rect", x: 0, z: 0, width: 1, depth: 1, fill: "not-a-color" }],
      [{ kind: "star" }],
    ])
      try {
        window.__editor.setPreviewShapes(bad);
        codes.push("none");
      } catch (e) {
        codes.push(e.code);
      }
    return codes;
  });
  assert.deepEqual(invalid, Array(5).fill("INVALID_ARGUMENT"));
  await frame();
  assert.ok(
    isRed(await pixel(origin.x, origin.y)),
    "previous ghost kept after invalid batch",
  );

  // Registry defaults apply to object editing. The explicit left override remains draggable.
  const right = await sp(6, 0);
  await page.mouse.click(right.x, right.y);
  await frame();
  assert.equal(
    await page.evaluate(() =>
      window.__calls.select.some((ids) => ids.includes("right")),
    ),
    false,
  );

  // Ghost must not intercept picking or change selection/commit history.
  const before = await page.evaluate(() => ({ ...window.__calls }));
  const left = await sp(-6, 0);
  await page.mouse.move(left.x, left.y);
  await page.mouse.down();
  await page.mouse.move(left.x + 30, left.y, { steps: 5 });
  await page.mouse.up();
  await frame();
  const dragged = await page.evaluate(() => window.__calls);
  assert.ok(
    dragged.select.length > before.select.length,
    "drag selected the object",
  );
  assert.equal(dragged.select.at(-1)[0], "left");
  assert.equal(
    dragged.commit.length,
    1,
    "exactly one commit from the handle drag",
  );
  assert.equal(dragged.commit[0].ids[0], "left");
  assert.ok(dragged.commit[0].dx > 0 && Math.abs(dragged.commit[0].dz) < 1e-6);
  await page.evaluate(() => window.__editor.setPreviewShapes([]));

  // Markers: coordinates agree with screenPoint; other floors are filtered.
  await page.evaluate(() =>
    window.__editor.setMarkers([
      {
        id: "pt",
        label: "Here",
        anchor: { kind: "point", floorId: "f1", x: 0, z: 0 },
        offset: { x: 0, y: 0 },
      },
      {
        id: "seat",
        label: "S",
        anchor: { kind: "seat", id: "s1" },
        offset: { x: 0, y: 0 },
      },
      {
        id: "up",
        label: "Up",
        anchor: { kind: "point", floorId: "f2", x: 0, z: 0 },
        offset: { x: 0, y: 0 },
      },
    ]),
  );
  const projected = await page.evaluate(() => window.__editor.projectMarkers());
  assert.deepEqual(projected.map((m) => m.id).sort(), ["pt", "seat"]);
  const pt = projected.find((m) => m.id === "pt");
  assert.ok(Math.abs(pt.x - origin.x) < 0.5 && Math.abs(pt.y - origin.y) < 0.5);
  const seatSp = await sp(0, 6);
  const seat = projected.find((m) => m.id === "seat");
  assert.ok(
    Math.abs(seat.x - seatSp.x) < 0.5 && Math.abs(seat.y - seatSp.y) < 0.5,
  );
  assert.ok(pt.width > 0 && pt.height > 0);

  await page.evaluate(() => window.__editor.patchMarkers([["seat", null]]));
  assert.deepEqual(
    (await page.evaluate(() => window.__editor.projectMarkers())).map(
      (m) => m.id,
    ),
    ["pt"],
  );
  const patchError = await page.evaluate(() => {
    try {
      window.__editor.patchMarkers([
        [
          "bad",
          { id: "bad", label: "x", anchor: { kind: "seat", id: "missing" } },
        ],
      ]);
    } catch (e) {
      return e.code;
    }
  });
  assert.equal(patchError, "INVALID_ARGUMENT");
  assert.deepEqual(
    (await page.evaluate(() => window.__editor.projectMarkers())).map(
      (m) => m.id,
    ),
    ["pt"],
  );
  // Floor switch: f1 markers disappear, f2 marker appears; markers survive update.
  await page.evaluate(() => window.__editor.update(window.__snapshot("f2")));
  await frame();
  assert.deepEqual(
    (await page.evaluate(() => window.__editor.projectMarkers())).map(
      (m) => m.id,
    ),
    ["up"],
  );
  await page.evaluate(() => window.__editor.update(window.__snapshot("f1")));
  await frame();
  assert.deepEqual(
    (await page.evaluate(() => window.__editor.projectMarkers())).map(
      (m) => m.id,
    ),
    ["pt"],
  );

  // Viewport primitives: focusEntity centers screenPoint, getViewport/setViewport round-trips.
  const savedVp = await page.evaluate(() => window.__editor.getViewport());
  assert.ok(savedVp.scale > 0 && Number.isFinite(savedVp.center.x));
  await page.evaluate(() => window.__editor.focusEntity("right"));
  await frame();
  const rightSp = await sp(6, 0);
  assert.ok(
    Math.abs(rightSp.x - 200) < 1 && Math.abs(rightSp.y - 150) < 1,
    `focusEntity should center right entity, got (${rightSp.x}, ${rightSp.y})`,
  );
  const crossFloorCode = await page.evaluate(() => {
    try {
      window.__editor.focusEntity("upstairs");
      return "none";
    } catch (e) {
      return e.code;
    }
  });
  assert.equal(crossFloorCode, "UNKNOWN_ENTITY");
  await page.evaluate((vp) => window.__editor.setViewport(vp), savedVp);
  await frame();
  const restoredVp = await page.evaluate(() => window.__editor.getViewport());
  assert.ok(Math.abs(restoredVp.scale - savedVp.scale) < 1e-6);
  assert.ok(Math.abs(restoredVp.center.x - savedVp.center.x) < 1e-4);
  assert.ok(Math.abs(restoredVp.center.z - savedVp.center.z) < 1e-4);

  // destroy() releases the canvas and every new API rejects with DISPOSED.
  const after = await page.evaluate(() => {
    window.__editor.setPreviewShapes([
      { kind: "rect", x: 0, z: 0, width: 1, depth: 1 },
    ]);
    window.__editor.destroy();
    const codes = [];
    for (const call of [
      () => window.__editor.setPreviewShapes([]),
      () => window.__editor.setMarkers([]),
      () => window.__editor.patchMarkers([]),
      () => window.__editor.projectMarkers(),
      () => window.__editor.getViewport(),
      () => window.__editor.setViewport({ scale: 1 }),
      () => window.__editor.scale(2),
      () => window.__editor.focusBounds({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }),
      () => window.__editor.focusEntity("right"),
    ])
      try {
        call();
        codes.push("none");
      } catch (e) {
        codes.push(e.code);
      }
    return { codes, canvases: document.querySelectorAll("canvas").length };
  });
  assert.deepEqual(after.codes, Array(9).fill("DISPOSED"));
  assert.equal(after.canvases, 0);
  assert.deepEqual(errors, [], "errors: " + errors.join("; "));
  console.log("objects preview/markers e2e ok");
} finally {
  await browser?.close();
  await server.close();
  rmSync(tmp, { recursive: true, force: true });
}
