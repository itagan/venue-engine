// Interleave two builds on the same GPU. onRender measures submission, not presentation.
import { chromium } from "playwright";
import { buildSync } from "esbuild";
import { resolve } from "node:path";
const previous = process.env.VENUE_PROJECT;
if (!previous) throw Error("Set VENUE_PROJECT to a built baseline workspace");
(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    args: [
      ...(process.env.SWIFT === "1"
        ? ["--use-gl=angle", "--use-angle=swiftshader"]
        : []),
      "--enable-unsafe-swiftshader",
    ],
  });

  try {
    for (let i = 0; i < 5; i++)
      for (const k of i % 2
        ? ["current", "baseline"]
        : ["baseline", "current"]) {
        const root = resolve(k === "current" ? "." : previous);
        const code = buildSync({
          stdin: {
            resolveDir: root,
            contents: `
import { block } from '@itagan/venue-engine/layout'; import {toVenueDocument} from '@itagan/venue-engine'; import {mountThreeVenue} from '@itagan/venue-three'; import {REVISION} from 'three';
window.ops={block,toVenueDocument,mountThreeVenue,REVISION}`,
          },
          bundle: true,
          write: false,
        }).outputFiles[0].text;
        const p = await browser.newPage({
          deviceScaleFactor: 2,
          viewport: { width: 390, height: 844 },
        });
        await p.setContent('<main style="width:390px;height:620px"></main>');
        await p.addScriptTag({ content: code });
        const r = await p.evaluate(async () => {
          const {
            block,
            toVenueDocument,
            mountThreeVenue,

            REVISION,
          } = window.ops;
          const blocks = Array.from({ length: 4 }, (_, i) =>
            block("rows", "A", (i % 2) * 560, Math.floor(i / 2) * 520, "a", {
              rows: 20,
              cols: 25,
              step: 22,
              gap: 20,
              id: "b" + i,
              seatNamespace: "s" + i,
            }),
          );
          const doc = toVenueDocument({
            version: 1,
            id: "p",
            name: "P",
            metersPerUnit: 0.03,
            bands: [{ id: "a", name: "A", color: "#008877" }],
            areas: [{ id: "f", name: "F", elevation: 0, blocks }],
          });
          let last,
            frames = 0;

          const v = mountThreeVenue(document.querySelector("main"), doc, {
            onRender() {
              frames++;
              last = performance.now();
            },
          });
          const frame = () => new Promise(requestAnimationFrame);
          await frame();
          await frame();
          await frame();
          if (!frames) throw Error("no render");
          const out = [];
          for (const mode of [
            "color",
            "first",
            "repeat",
            "repeat",
            "repeat",
            "repeat",
            "repeat",
            "clear",
            "again",
          ]) {
            const patch = doc.seats.slice(0, 500).map((s) => [
              s.id,
              mode === "clear"
                ? null
                : {
                    color: out.length % 2 ? "#ff0000" : "#00ffaa",
                    alpha: mode === "color" ? 1 : out.length % 2 ? 0.35 : 0.55,
                  },
            ]);
            const before = frames;
            const t = performance.now();
            v.patchSeatStates(patch);
            const sync = performance.now() - t;
            await frame();
            if (frames <= before || last < t)
              throw Error("missing patch render");
            const { geometries, textures } = v.renderer.info.memory;
            out.push([
              mode,
              +sync.toFixed(2),
              +(last - t).toFixed(2),
              geometries,
              textures,
              v.renderer.info.programs.length,
            ]);
            await frame();
          }
          const info = v.getRendererInfo();
          v.dispose();
          if (document.querySelector("canvas")) throw Error("retained canvas");
          if (out.slice(1).some((a) => a[3] > out[1][3] || a[4] > out[1][4]))
            throw Error("resource growth");
          return { revision: REVISION, info, out };
        });
        console.log(
          JSON.stringify({
            build: k,
            trial: i,
            chrome: browser.version(),
            ...r,
          }),
        );
        await p.close();
      }
  } finally {
    await browser.close();
  }
})();
