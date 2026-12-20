// From repository root, after npm run build. Diagnostic only, no timing assertions.
import { build } from "esbuild";
import { chromium } from "playwright";
import { gzipSync } from "node:zlib";
import { createThreeVenue } from "@itagan/venue-three";
import { Raycaster, Vector3 } from "three";

function fixture(n) {
  const position = { x: 0, y: 0, z: 0 };
  const common = { floorId: "f", rotation: 0, position };
  return {
    schemaVersion: 2, id: "probe", name: "Probe",
    presentation: { metersPerUnit: 0.03, palette: [{id:"a",color:"#ff0000"},{id:"b",color:"#00ff00"}] },
    coordinates: { unit: "m", plane: "XZ", up: "Y", rotation: "clockwise-degrees" },
    floors: [{ id: "f", name: "F", elevation: 0 }],
    layers: [{ id: "hidden", name: "Hidden", visible: false }],
    entities: ["public", "private"].map((id, i) => ({
      ...common, id, name: id, kind: "rows", width: 120, depth: 320, height: 1,
      layerId: i ? "hidden" : undefined,
    })),
    seats: Array.from({length: n + 1}, (_, i) => ({
      ...common, id: String(i), entityId: i === n ? "private" : "public",
      position: i === n ? position : { x: (i % 100 - 49.5), y: 0, z: (Math.floor(i / 100) - n / 200) * .6 },
      rowLabel: String(Math.floor(i / 100)), seatLabel: String(i % 100),
      accessible: false, companion: false, aisleBefore: false,
    })),
  };
}
const scene = createThreeVenue(fixture(100));
console.log("3D center pick", scene.pick(new Raycaster(new Vector3(0,10,0), new Vector3(0,-1,0))));
scene.dispose();
const { outputFiles } = await build({
  stdin: { contents: 'import {createPixiViewer} from "@itagan/venue-engine/viewer"; window.viewerFactory = createPixiViewer;', resolveDir: process.cwd() },
  bundle: true, minify: true, write: false, format: "esm",
});
console.log("viewer + dependencies gzip bytes", gzipSync(outputFiles[0].contents).length);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
try {
  console.log(browser.version());
  for (const n of [1000, 10000, 50000]) {
    const page = await browser.newPage();
    page.on("pageerror", e => console.error(e));
    await page.setContent('<body style="margin:0"><div id="host" style="width:390px;height:700px"></div></body>');
    await page.addScriptTag({ type: "module", content: outputFiles[0].text });
    await page.addScriptTag({content: "window.fixture = " + fixture.toString()});
    await page.waitForFunction(() => window.viewerFactory);
    console.log(await page.evaluate(async (n) => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const doc = window.fixture(n);
      const start = performance.now();
      const v = window.viewerFactory(doc, {renderProfile:"compact"});
      const created = performance.now();
      await v.mount(document.querySelector("#host"));
      await frame();
      await frame();
      const ready = performance.now();
      v.setSeatOverlays({[n]:{label:"hidden-seat"}});
      const labels = v.projectLabels().map(l => l.text);
      const times = {};
      for (const count of [0,1,n]) {
        v.setSeatOverlays(new Map(doc.seats.slice(0,count).map(s => [s.id,{badgeColor:"#00ff00"}])));
        await frame();
        await frame();
        const samples = [];
        for(let i=0;i<32;i++){
          const before = performance.now();
          if (!count) v.patchSeatStates([["0",{colorKey:i%2?"a":"b"}]]);
          else v.patchSeatOverlays([["0",{badgeColor:i%2?"#00ff00":"#ff0000"}]]);
          await frame();
          samples.push(performance.now()-before);
        }
        samples.sort((a,b)=>a-b);
        times[count || "seatState"] = {median:samples[16],p95:samples[30]};
      }
      v.destroy();
      return {n,createMs:created-start,mountPlusTwoFramesMs:ready-created,labels,times};
    }, n));
    await page.close();
  }
} finally {
  await browser.close();
}
