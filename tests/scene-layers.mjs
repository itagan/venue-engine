import assert from "node:assert/strict";
import { resolve } from "node:path";

export async function checkSceneLayers(page) {
  const root = "/@fs" + resolve("packages/venue-engine/dist");
  for (const kind of ["viewer", "profiles", "scene", "editor", "objects"]) {
    await page.evaluate(
      async ({ root, kind }) => {
        const { createSceneViewer, createPixiViewer, doc, waitRaf } =
          window.__custom;
        const host = document.querySelector("#host");
        const { createScene, createEditor, VenueEditor } = await import(
          root + "/editor.js"
        );
        const { mountObjectEditor } = await import(root + "/objects.js");
        const { block } = await import(root + "/layout.js");
        const { Graphics } = window.__custom;
        const plan = {
          id: "p",
          version: 1,
          name: "P",
          metersPerUnit: 0.05,
          bands: [{ id: "a", name: "A", color: "#888888" }],
          areas: [
            {
              id: "f1",
              name: "F",
              elevation: 0,
              blocks: [block("rows", "A", 0, 0, "a", { rows: 4, cols: 6 })],
            },
          ],
        };
        let errors = 0;
        const onError = () => errors++;
        const v =
          kind === "viewer"
            ? createPixiViewer(doc)
            : kind === "profiles"
              ? createSceneViewer(doc)
              : kind === "scene"
                ? createScene(createEditor(plan), { onError })
                : kind === "editor"
                  ? new VenueEditor({ container: host, data: plan, onError })
                  : await mountObjectEditor(
                      host,
                      {
                        document: doc,
                        draftId: "d",
                        revision: 1,
                        selection: [],
                        locked: [],
                        floorId: "f1",
                      },
                      {
                        enabled: () => true,
                        snap: () => false,
                        commit() {},
                        select() {},
                        onError,
                      },
                    );
        v.onRenderError?.(onError);
        const check = (ok, msg) => {
          if (!ok) throw Error(kind + " " + msg);
        };
        let screens = 0,
          worlds = 0,
          last,
          viewport;
        const bg = v.registerLayer("fixed-bg", {
          space: "screen",
          position: "background",
        });
        const world = v.registerLayer("pattern", {
          space: "world",
          before: "venue",
          draw(node, f) {
            worlds++;
            last = f;
          },
        });
        const screen = v.registerLayer("watermark", {
          space: "screen",
          draw(node, f) {
            screens++;
            viewport = f;
            if (!node.children.length)
              node.addChild(new Graphics().rect(0, 0, 20, 20).fill(0xff0088));
            node.position.set(f.width - 28, 8);
          },
        });
        if (kind === "editor") await v.ready;
        else if (kind !== "objects") await v.mount(host);
        await waitRaf();
        const second = v.registerLayer("second", { space: "screen" });
        const late = v.registerLayer("late-bg", {
          space: "screen",
          position: "background",
        });
        const camera = world.container.parent,
          stage = camera.parent;
        const order = [
          bg.container,
          late.container,
          camera,
          screen.container,
          second.container,
        ].map((node) => stage.getChildIndex(node));
        check(
          order.every((n, i) => !i || n > order[i - 1]),
          "stage " + order,
        );
        check(v.layerOrder().slice(-2).join() === "watermark,second", "order");
        check(
          viewport.width === 300 &&
            viewport.height === 300 &&
            last.toDraw(-1, 2).y === 40,
          "units",
        );
        check(
          Math.abs(last.worldStrokeWidth(2) * last.scale - 2) < 1e-5,
          "stroke",
        );
        check(
          screen.container.eventMode === "none" &&
            world.container.eventMode === "none",
          "hit",
        );
        const initial = screens,
          prev = worlds;
        v.scale(0.7);
        await waitRaf();
        check(
          screens === initial && worlds > prev,
          "camera " + [screens, initial, worlds, prev],
        );
        v.setLayerVisible("watermark", false);
        screen.invalidate();
        await waitRaf();
        check(screens === initial, "hidden");
        v.setLayerVisible("watermark", true);
        screen.invalidate();
        screen.invalidate();
        await waitRaf();
        check(screens === initial + 1, "coalescing");
        const bad = v.registerLayer("bad", {
          space: "screen",
          draw() {
            throw Error("fixture");
          },
        });
        await waitRaf();
        bad.dispose();
        check(errors === 1, "error isolation " + errors);
        for (const options of [
          { space: "screen", before: "venue" },
          { space: "world", position: "foreground" },
          { space: "invalid" },
          { space: "screen", position: "wrong" },
        ]) {
          let code;
          try {
            v.registerLayer("invalid", options);
          } catch (e) {
            code = e.code;
          }
          check(code === "INVALID_ARGUMENT", "invalid options");
        }
        host.style.width = "280px";
        await waitRaf();
        await waitRaf();
        check(viewport.width === 280, "resize " + viewport.width);
        if (v.switchFloor) {
          v.switchFloor("f2");
          await waitRaf();
          check(viewport.floorId === "f2", "floor");
        }
        check(!v.dirty, "dirty document");
        window.finishLayers = () => {
          second.dispose();
          second.dispose();
          v.destroy();
          screen.invalidate();
          screen.dispose();
          check(
            screen.container.destroyed &&
              world.container.destroyed &&
              bg.container.destroyed,
            "leak",
          );
          let code;
          try {
            v.registerLayer("late");
          } catch (e) {
            code = e.code;
          }
          check(code === "DISPOSED", "after destroy");
          host.style.width = "300px";
        };
      },
      { root, kind },
    );
    const png = await page.screenshot({
      clip: { x: 259, y: 15, width: 2, height: 2 },
    });
    const rgb = await page.evaluate(async (src) => {
      const i = new Image();
      i.src = "data:image/png;base64," + src;
      await i.decode();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(i, 0, 0);
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, png.toString("base64"));
    assert.deepEqual(rgb, [255, 0, 136], kind);
    await page.evaluate(() => window.finishLayers());
    console.log("scene layers passed", kind);
  }
}
