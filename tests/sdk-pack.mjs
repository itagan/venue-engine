import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  realpathSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

const cwd = realpathSync(mkdtempSync(join(tmpdir(), "venue-sdk-")));
let browser, server;
try {
  const [pack] = JSON.parse(
    execFileSync(
      "npm",
      [
        "pack",
        "--json",
        "--ignore-scripts",
        "--offline",
        "--pack-destination",
        cwd,
      ],
      { cwd: resolve("packages/venue-engine"), encoding: "utf8" },
    ),
  );
  assert.ok(
    pack.files.every(
      (f) =>
        f.path.startsWith("dist/") ||
        ["README.md", "LICENSE", "package.json"].includes(f.path),
    ),
  );
  for (const { path } of pack.files) {
    assert.doesNotMatch(path, /meeting|performance|scenarios/);
    if (/\.(js|ts)$/.test(path)) {
      assert.doesNotMatch(
        readFileSync(resolve("packages/venue-engine", path), "utf8"),
        /@ep\/scenarios|meetingDocument|MeetingScene|stageDistance|bestRun|orphanChecker|SaleGroup|findContiguousSeats|星河剧院/,
      );
    }
  }
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({ type: "module", private: true }),
  );
  const run = (cmd, args) => execFileSync(cmd, args, { cwd, stdio: "inherit" });
  run("npm", [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--offline",
    "./" + pack.filename,
  ]);
  run(process.execPath, [
    "--input-type=module",
    "-e",
    `
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    const pkg = JSON.parse(readFileSync("./node_modules/@itagan/venue-engine/package.json", "utf8"));
    assert.deepEqual(Object.keys(pkg.exports).sort(), [".", "./core", "./editor", "./geometry", "./interaction", "./layout", "./objects", "./viewer"]);
    import * as sdk from "@itagan/venue-engine";
    import * as core from "@itagan/venue-engine/core";
    assert.equal(typeof core.createEditor, "function");
    assert.equal(typeof core.createInteraction, "function");
    assert.equal(typeof core.validate, "function");
    assert.equal(typeof core.numberConflict, "function");
    assert.equal(typeof core.clone, "function");
    assert.ok(!("sample" in sdk));
    for (const path of ["meeting", "performance"]) {
      await assert.rejects(import("@itagan/venue-engine/" + path), {code:"ERR_PACKAGE_PATH_NOT_EXPORTED"});
    }
    import { clockwiseDegToYawRad, yawRadToClockwiseDeg, gridStep, viewportCull, entityBounds, documentBounds, createMinimapProjection } from "@itagan/venue-engine/geometry";
    for (const deg of [-135, -90, -15, 0, 15, 45, 90, 135]) {
      assert.equal(yawRadToClockwiseDeg(clockwiseDegToYawRad(deg)), deg);
    }
    assert.equal(clockwiseDegToYawRad(90), -Math.PI / 2);
    assert.equal(gridStep(0.05), 2);
    assert.equal(gridStep(0.2), 5);
    assert.equal(viewportCull([{minX:0,maxX:2,minZ:0,maxZ:2},{minX:20,maxX:25,minZ:20,maxZ:25}],{x:0,z:0,width:10,depth:10}).length, 1);
    const eb = entityBounds({ x: 10, z: 20, width: 4, depth: 2, rotation: 90 });
    assert.ok(Math.abs(eb.width - 2) < 1e-6 && Math.abs(eb.depth - 4) < 1e-6);
    const wb = documentBounds([{ x: 0, z: 0, width: 10, depth: 6 }], 0.1);
    assert.ok(Math.abs(wb.width - 12) < 1e-6 && Math.abs(wb.depth - 7.2) < 1e-6);
    const proj = createMinimapProjection(wb, 120, 72);
    assert.equal(proj.width, 120);
    assert.equal(proj.height, 72);
    const pt = proj.toWorld(60, 36);
    assert.ok(Math.abs(pt.x) < 1e-6 && Math.abs(pt.z) < 1e-6);
    const mp = proj.toMap(0, 0);
    assert.ok(Math.abs(mp.x - 60) < 1e-6 && Math.abs(mp.y - 36) < 1e-6);
    assert.equal(typeof sdk.diffSeatStates, "function");
    const prevStates = new Map([["a", { colorKey: "x" }], ["b", { colorKey: "y" }]]);
    const nextStates = new Map([["a", { colorKey: "x" }], ["c", { colorKey: "z" }]]);
    assert.deepEqual(sdk.diffSeatStates(prevStates, prevStates), []);
    assert.deepEqual(sdk.diffSeatStates(prevStates, nextStates), [["c", { colorKey: "z" }], ["b", null]]);
    assert.equal(typeof sdk.validateVenueDocument, "function");
  `,
  ]);
  const plan =
    '{version:1,id:"demo",name:"Demo",metersPerUnit:0.03,bands:[{id:"a",name:"A",color:"#21877e"}],areas:[{id:"f",name:"F",elevation:0,blocks:[b]}]}';
  run(process.execPath, [
    "--input-type=module",
    "-e",
    `import {toVenueDocument,createViewer} from "@itagan/venue-engine";import {createGestures} from "@itagan/venue-engine/interaction";createGestures({camera(){}}).cancel();import {local,world} from "@itagan/venue-engine/geometry";import {block,seats,splitRows} from "@itagan/venue-engine/layout";const b=block("rows","T",2,3,"a");const pt=seats(b)[0];if(local(b,world(b,pt)).x!==pt.x||splitRows(b,4).length!==2)throw Error("layout");createViewer(toVenueDocument(${plan})).destroy()`,
  ]);
  // Simulate a browser host providing the single optional peerDependency (pixi.js).
  symlinkSync(
    resolve("node_modules", "pixi.js"),
    join(cwd, "node_modules", "pixi.js"),
    "dir",
  );
  writeFileSync(
    join(cwd, "index.html"),
    '<main style="width:640px;height:480px"></main><script type="module" src="/main.ts"></script>',
  );
  writeFileSync(
    join(cwd, "main.ts"),
    `
 import {toVenueDocument,validateVenueDocument,type VenueDocument,type VenueRoomBounds,type VenueSpatialFeature,type Plan} from "@itagan/venue-engine";
 import {block} from "@itagan/venue-engine/layout";
 import {createPixiViewer} from "@itagan/venue-engine/viewer";
 import {mountObjectEditor} from "@itagan/venue-engine/objects";
 import {VenueEditor} from "@itagan/venue-engine/editor";
 async function test(){
 const container=document.querySelector("main")!;
 const b=block("rows","T",2,3,"a");
 const data:Plan=${plan};
 const original=JSON.stringify(data);
 const editor=new VenueEditor({container,data});
 await editor.ready;
 const doc:VenueDocument=editor.exportDocument();
 editor.destroy();
 if(JSON.stringify(doc)!==JSON.stringify(toVenueDocument(data)))throw Error("projection mismatch");
 const snapshot:VenueDocument=JSON.parse(JSON.stringify(doc));
 // @ts-expect-error Editable plans must be projected by the host.
 if(false)createPixiViewer(data);
 const viewer=createPixiViewer(snapshot);
 await viewer.mount(container);
 const id=doc.seats.at(-1)!.id;
 viewer.focusSeat(id);
 viewer.select([id]);
 viewer.setSeatOverlays({[id]:{label:"VIP",ringColor:"#2563eb",badgeColor:"#e11d48"}});
 viewer.patchSeatOverlays([[id,null]]);
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const rect=container.getBoundingClientRect();
 const hit=viewer.pick({clientX:rect.left+320,clientY:rect.top+240});
 if(hit!==id||viewer.selection[0]!==id||"undo" in viewer)throw Error("focus or selection mismatch");
 viewer.destroy();
 // Standalone document with room bounds and spatial features (no authoring parameters).
 const origin={x:0,y:1,z:0};
 const room:VenueRoomBounds={width:20,depth:16,height:6,origin:"northwest-floor"};
 const features:VenueSpatialFeature[]=[{id:"col-1",floorId:"f",role:"obstacle",name:"Pillar",position:{x:2,y:0,z:2},rotation:0,width:1,depth:1,locked:true}];
 const raw:VenueDocument={schemaVersion:1,id:"venue",name:"demo",coordinates:doc.coordinates,room,features,floors:[{id:"f",name:"F",elevation:1}],entities:[{id:"zone",floorId:"f",kind:"standing",name:"Z",position:origin,width:5,depth:2,height:0,rotation:30}],seats:[]};
 if(validateVenueDocument(raw))throw Error("valid document rejected");
 if(!validateVenueDocument({...raw,room:{width:0,depth:10}}))throw Error("invalid room accepted");
 if(!validateVenueDocument({...raw,features:[...features,features[0]]}))throw Error("duplicate feature accepted");
 const zone=createPixiViewer(raw);
 await zone.mount(container);
 if(zone.pick({clientX:rect.left+320,clientY:rect.top+240})!=="zone")throw Error("standalone document failed");
 zone.destroy();
 const frozen=JSON.stringify(snapshot);
 const initial={document:snapshot,draftId:"venue",revision:1,selection:[],locked:[]};
 const objects=await mountObjectEditor(container,initial,{
   enabled:()=>true,snap:()=>true,select(){},commit(){throw Error("unexpected edit")}
 });
 objects.update({...initial,revision:2});
 objects.fit();
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 if(!container.querySelector("canvas")||JSON.stringify(snapshot)!==frozen)throw Error("object snapshot changed");
 objects.destroy();
 if(container.querySelector("canvas")||JSON.stringify(data)!==original)throw Error("snapshot or cleanup failure");
 document.title="passed";
 }
 void test();
 `,
  );
  run(resolve("node_modules/.bin/tsc"), [
    "--strict",
    "--noEmit",
    "--module",
    "esnext",
    "--moduleResolution",
    "bundler",
    "--target",
    "es2022",
    "main.ts",
  ]);
  server = await createServer({
    root: cwd,
    server: { host: "127.0.0.1", port: 0 },
    optimizeDeps: {
      include: ["pixi.js"],
      exclude: [
        "@itagan/venue-engine",
        "@itagan/venue-engine/editor",
        "@itagan/venue-engine/viewer",
        "@itagan/venue-engine/objects",
      ],
    },
  });
  await server.listen();
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => document.title === "passed", null, {
    timeout: 12000,
  });
  assert.deepEqual(errors, []);
  console.log(
    "Offline npm install, Node, types, vanilla editor and viewer passed",
  );
} finally {
  await browser?.close();
  await server?.close();
  rmSync(cwd, { force: true, recursive: true });
}
