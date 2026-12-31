import assert from "node:assert/strict";
import { resolve } from "node:path";

export async function checkFeatures(page) {
  await page.evaluate(
    async (root) => {
      const { createEditor, createFeatureTool, featurePolygon } = await import(
        root + "/core.js"
      );
      const { createScene } = await import(root + "/editor.js");
      const { block } = await import(root + "/layout.js");
      const { toVenueDocument } = await import(root + "/index.js");
      const ed = createEditor({
        id: "p",
        name: "P",
        version: 1,
        metersPerUnit: 0.05,
        bands: [{ id: "a", name: "A", color: "#888888" }],
        areas: [
          {
            id: "f",
            name: "F",
            elevation: 0,
            blocks: [block("rows", "A", 0, 0, "a", { rows: 4, cols: 10 })],
          },
        ],
      });
      const view = createScene(ed);
      await view.mount(document.querySelector("#host"));
      const toolkit = view.toolkit;
      const start = (mode) => {
        toolkit.register(
          mode,
          createFeatureTool(
            ed,
            mode === "draw"
              ? {
                  mode,
                  create: () => ({
                    id: "z",
                    role: "zone",
                    name: "Z",
                    style: { fill: "#ff0000", fillAlpha: 1, strokeWidth: 0 },
                  }),
                }
              : { mode, id: "z" },
          ),
        );
        toolkit.activate(mode);
      };
      start("draw");
      window.fixture = { ed, view, start, toVenueDocument, featurePolygon };
    },
    "/@fs" + resolve("packages/venue-engine/dist"),
  );
  const wait = () => page.evaluate(() => window.__custom.waitRaf());
  const drag = async (x, y, a, b) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(a, b, { steps: 4 });
    await page.mouse.up();
    await wait();
  };
  const pixels = async () => {
    const png = await page.screenshot();
    return page.evaluate(async (src) => {
      const i = new Image();
      i.src = "data:image/png;base64," + src;
      await i.decode();
      const c = document.createElement("canvas");
      c.width = i.width;
      c.height = i.height;
      const g = c.getContext("2d");
      g.drawImage(i, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let red = 0,
        blue = 0;
      for (let j = 0; j < d.length; j += 4) {
        if (d[j] > 240 && d[j + 1] < 10 && d[j + 2] < 10) red++;
        if (d[j + 2] > 240 && d[j + 1] < 10 && d[j] < 10) blue++;
      }
      return { red, blue };
    }, png.toString("base64"));
  };
  await drag(42, 52, 110, 90);
  const read = () =>
    page.evaluate(() => window.fixture.ed.plan.value.features?.[0]);
  const before = await read();
  assert.equal(before?.id, "z");
  assert.ok((await pixels()).red > 100);
  await page.evaluate(() => window.fixture.start("move"));
  await drag(76, 70, 99, 70);
  const moved = await read();
  assert.ok(moved.position.x > before.position.x);
  await page.evaluate(() => window.fixture.start("resize"));
  await drag(133, 90, 150, 98);
  assert.ok((await read()).width > before.width);
  await page.evaluate(() => {
    const { ed } = window.fixture;
    ed.undo();
    ed.undo();
  });
  await wait();
  assert.deepEqual(await read(), before);
  await page.evaluate(() => {
    const { ed } = window.fixture;
    const f = ed.plan.value.features[0];
    ed.setFeature("other", {
      ...f,
      position: { ...f.position, x: -f.position.x },
      style: {
        fill: "#0000ff",
        fillAlpha: 1,
        dashed: true,
        strokeWidth: 2,
        dashPx: 5,
        gapPx: 4,
      },
    });
  });
  await wait();
  const colors = await pixels();
  assert.ok(colors.red > 100 && colors.blue > 100, JSON.stringify(colors));
  await page.evaluate(() =>
    window.fixture.view.setLayerVisible("features", false),
  );
  await wait();
  assert.deepEqual(await pixels(), { red: 0, blue: 0 });
  // Edits while hidden must appear on the next reveal, including deletion.
  await page.evaluate(() => window.fixture.ed.setFeature("other", null));
  await wait();
  await page.evaluate(() =>
    window.fixture.view.setLayerVisible("features", true),
  );
  await wait();
  assert.deepEqual(await pixels(), { red: colors.red, blue: 0 });
  await page.evaluate(() => window.fixture.ed.undo());
  await wait();
  assert.deepEqual(await pixels(), colors);
  await page.evaluate(() => {
    const { ed, featurePolygon, start } = window.fixture;
    const f = ed.plan.value.features[0],
      { x, z } = f.position;
    ed.setFeature("z", {
      ...f,
      ...featurePolygon([
        { x: x - f.width / 2, z: z - f.depth / 2 },
        { x: x + f.width / 2, z: z - f.depth / 2 },
        { x: x - f.width / 2, z: z + f.depth / 2 },
      ]),
    });
    start("vertex");
  });
  await wait();
  const triangle = await read();
  const triPixels = await pixels();
  assert.ok(triPixels.red > 100 && triPixels.red < colors.red * 0.7);
  await drag(42, 52, 30, 40);
  const edited = await read();
  assert.ok(edited.outline[0].x < triangle.outline[0].x);
  assert.deepEqual(edited.outline.slice(1), triangle.outline.slice(1));
  await page.evaluate(() => window.fixture.ed.undo());
  assert.deepEqual(await read(), triangle);
  await page.evaluate(async () => {
    const { ed, view, toVenueDocument } = window.fixture;
    view.destroy();
    const v = window.__custom.createSceneViewer(toVenueDocument(ed.plan.value));
    await v.mount(document.querySelector("#host"));
    window.fixture.viewer = v;
  });
  await wait();
  const viewer = await pixels();
  assert.ok(viewer.red < colors.red * 0.7);
  assert.ok(viewer.red > 100 && viewer.blue > 100, JSON.stringify(viewer));
  await page.evaluate(() => {
    window.fixture.viewer.destroy();
    window.fixture.ed.destroy();
    delete window.fixture;
  });
  console.log(
    "feature drag, resize, undo and projection passed",
    colors,
    viewer,
  );
}
