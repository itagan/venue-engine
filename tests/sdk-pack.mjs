import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  realpathSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, createServer } from "vite";
import { chromium } from "playwright";
import { Linter } from "eslint";

const cwd = realpathSync(mkdtempSync(join(tmpdir(), "venue-sdk-")));
let browser, server;
try {
  // Verify publish metadata and version alignment across all three publishable packages.
  const publishable = ["venue-engine", "venue-seating", "venue-three"].map(
    (dir) =>
      JSON.parse(
        readFileSync(resolve("packages", dir, "package.json"), "utf8"),
      ),
  );
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
  const expectedVersion = publishable[0].version;
  for (const meta of publishable) {
    const locked = lock["packages/" + meta.name.split("/")[1]];
    assert.equal(locked.version, meta.version, meta.name + " lock version");
    assert.deepEqual(
      locked.peerDependencies,
      meta.peerDependencies,
      meta.name + " lock peers",
    );
    assert.equal(meta.version, expectedVersion, `${meta.name} version drift`);
    assert.equal(meta.private, false, `${meta.name} must not be private`);
    assert.equal(meta.license, "MIT", `${meta.name} missing license`);
    assert.equal(
      meta.publishConfig?.access,
      "public",
      `${meta.name} publishConfig.access`,
    );
    assert.ok(meta.repository?.url, `${meta.name} missing repository`);
    assert.ok(meta.homepage, `${meta.name} missing homepage`);
    assert.ok(meta.bugs?.url, `${meta.name} missing bugs`);
    assert.ok(Array.isArray(meta.files) && meta.files.includes("dist"));
    assert.ok(meta.exports && typeof meta.exports === "object");
    if (meta !== publishable[0]) {
      assert.equal(
        meta.peerDependencies?.["@itagan/venue-engine"],
        expectedVersion,
        `${meta.name} peerDependency version drift`,
      );
    }
  }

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
  // The SDK compacts final ESM in renderChunk. Check the emitted syntax even
  // when the Node and Chromium versions used by the suite are more recent.
  const parser = new Linter();
  for (const { path } of pack.files) {
    assert.doesNotMatch(path, /meeting|performance|scenarios/);
    if (/\.(js|ts)$/.test(path)) {
      const source = readFileSync(
        resolve("packages/venue-engine", path),
        "utf8",
      );
      if (path.endsWith(".js")) {
        const errors = parser.verify(source, {
          languageOptions: { ecmaVersion: 2020, sourceType: "module" },
        });
        assert.deepEqual(errors, [], path + " must parse as ES2020 ESM");
      }
      assert.doesNotMatch(
        source,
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
  const sceneOnly = join(cwd, "scene-only.js");
  writeFileSync(
    sceneOnly,
    'export {createSceneSync,createSeatOverlaySync} from "@itagan/venue-engine/scene"',
  );
  const sceneBundle = await build({
    root: cwd,
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      lib: { entry: sceneOnly, formats: ["es"], fileName: "scene-only" },
    },
  });
  for (const chunk of [sceneBundle].flat().flatMap((b) => b.output)) {
    assert.equal(chunk.type, "chunk");
    assert.deepEqual(chunk.imports, []);
    assert.ok(!Object.keys(chunk.modules).some((id) => id.includes("pixi.js")));
  }
  // Import one helper from the packed ESM. Unused scene and spatial code must disappear.
  const tiny = join(cwd, "only-diff.js");
  writeFileSync(tiny, 'export {diffMarkers} from "@itagan/venue-engine/scene"');
  const bundle = await build({
    root: cwd,
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      lib: { entry: tiny, formats: ["es"], fileName: "tiny" },
    },
  });
  const output = [bundle].flat().flatMap((b) => b.output);
  assert.equal(output.length, 1);
  assert.deepEqual(output[0].exports, ["diffMarkers"]);
  assert.ok(output[0].code.length < 2000, "unused scene code retained");
  run(process.execPath, [
    "--input-type=module",
    "-e",
    `
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    const pkg = JSON.parse(readFileSync("./node_modules/@itagan/venue-engine/package.json", "utf8"));
    assert.deepEqual(Object.keys(pkg.exports).sort(), [".", "./core", "./editor", "./geometry", "./interaction", "./layout", "./objects", "./profiles", "./routing", "./scene", "./space", "./viewer"]);
    import * as sdk from "@itagan/venue-engine";
    import * as core from "@itagan/venue-engine/core";
    assert.equal(typeof core.createEditor, "function");
    assert.equal(typeof core.createInteraction, "function");
    assert.equal(typeof core.validate, "function");
    assert.equal(typeof core.numberConflict, "function");
    assert.equal(typeof core.clone, "function");
    assert.ok(!("sample" in sdk));
    for (const path of ["meeting", "performance", "seating"]) {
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
  // Reinstall the three tarballs together in a fresh consumer with strict peers.
  rmSync(join(cwd, "node_modules"), { recursive: true });
  rmSync(join(cwd, "package-lock.json"), { force: true });
  const extensions = [
    "packages/venue-seating",
    "packages/venue-three",
    "node_modules/three",
  ].map((dir) => {
    const [info] = JSON.parse(
      execFileSync(
        "npm",
        [
          "pack",
          "--json",
          "--offline",
          "--ignore-scripts",
          "--pack-destination",
          cwd,
        ],
        { cwd: resolve(dir), encoding: "utf8" },
      ),
    );
    return "./" + info.filename;
  });
  run("npm", [
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-fund",
    "--no-audit",
    "--strict-peer-deps",
    "--no-legacy-peer-deps",
    "./" + pack.filename,
    ...extensions,
  ]);
  run("npm", ["ls", "--all"]);
  for (const file of ["consumer.mjs", "venue-0.48.json"])
    copyFileSync(resolve("tests/fixtures", file), join(cwd, file));
  run(process.execPath, ["consumer.mjs"]);
  symlinkSync(resolve("node_modules/@types"), join(cwd, "node_modules/@types"));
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
    join(cwd, "solver.js"),
    'import {solveWorkerJob} from "@itagan/venue-seating"; self.onmessage=async e=>self.postMessage(await solveWorkerJob(e.data))',
  );
  writeFileSync(
    join(cwd, "main.ts"),
    `
 import {toVenueDocument,validateVenueDocument,type VenueDocument,type VenueRoomBounds,type VenueSpatialFeature,type Plan} from "@itagan/venue-engine";
 import {block} from "@itagan/venue-engine/layout";
 import {createPixiViewer} from "@itagan/venue-engine/viewer";
 import {createSceneProfiles,createSceneViewer} from "@itagan/venue-engine/profiles";
 import {createEditor,type EditorCommand} from "@itagan/venue-engine/core";
 import {syncVenueDocumentFromPlan} from "@itagan/venue-engine";
 function checkContracts(plan:Plan){
   const editor=createEditor(plan);
   const registry=createSceneProfiles();
   registry.define("tenant",{minHitRadiusPx:0,showRoom:false});
   const command:EditorCommand={op:"pose",blockId:"a",value:{x:1}};
   const base=editor.editBase;
   // @ts-expect-error edit references are immutable
   base.revision=0;
   const change=editor.execute([command],base);
   editor.execute([],0);
   const receipt=editor.captureSavePoint();
   const clean:boolean=editor.markSaved(receipt);
   void clean;
   if(change){
     syncVenueDocumentFromPlan(toVenueDocument(plan),plan,change);
     // @ts-expect-error changes are immutable
     change.blockIds.push("unsafe");
   }
   // @ts-expect-error topology is not a pose field
   editor.execute([{op:"pose",blockId:"a",value:{cols:2}}]);
   // @ts-expect-error revision metadata must be complete
   syncVenueDocumentFromPlan(toVenueDocument(plan),plan,{documentId:plan.id,blockIds:[]});
 }
 void checkContracts;
 import {mountObjectEditor} from "@itagan/venue-engine/objects";
 import {createWorkerSolver, createRoundTable, type RoundTableOptions} from "@itagan/venue-seating";
 const tableOptions: RoundTableOptions = {name:"A", seats:8};
 if(createRoundTable(tableOptions).block.capacity!==8) throw Error("packed presets");
 import {createThreeVenue,mountThreeVenue} from "@itagan/venue-three";
 import {WebGLRenderer,Scene,PerspectiveCamera} from "three";
 import {createExtensions,openSceneCheckpoints,sceneSnapshot,createSceneSync,type SceneSyncPatch} from "@itagan/venue-engine/scene";
 import {VenueEditor} from "@itagan/venue-engine/editor";
 async function test(){
 const allocate=createWorkerSolver(()=>new Worker(new URL("./solver.js",import.meta.url),{type:"module"}),{poolSize:1,maxConcurrency:2,maxQueue:4});
 const job={people:["p"],seats:["s"],candidates:[{personId:"p",seatId:"s",cost:3}],revision:"r"};
 if((await allocate(job)).cost!==3)throw Error("Worker result mismatch");
 const controller=new AbortController();
 const pending=allocate(job,{signal:controller.signal});controller.abort();
 try{await pending;throw Error("cancel lost")}catch(e){if(!(e instanceof DOMException&&e.name==="AbortError"))throw e}
 allocate.dispose();
 const container=document.querySelector("main")!;
 const b=block("rows","T",2,3,"a");
 const data:Plan=${plan};
 const original=JSON.stringify(data);
 const editor=new VenueEditor({container,data});
 await editor.ready;
 function checkTool(kit:typeof editor.toolkit){
   const canvas=container.querySelector("canvas")!;
   const events:string[]=[];
   const remove=kit.register("local.probe",{
     start(){events.push("start")},
     cancel(){events.push("cancel")},
     end({x,z}){if(!Number.isFinite(x+z))throw Error("projection");events.push("end")},
     dispose(){events.push("dispose")}
   });
   kit.activate("local.probe");
   const pointer=(name:string)=>canvas.dispatchEvent(new PointerEvent(name,{pointerId:7,pointerType:"mouse",button:0,isPrimary:true,clientX:130,clientY:110,bubbles:true}));
   pointer("pointerdown");
   window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));
   pointer("pointerup");
   pointer("pointerdown");pointer("lostpointercapture");pointer("pointerup");
   pointer("pointerdown");pointer("pointerup");
   pointer("pointerdown");remove();pointer("pointerup");
   if(kit.busy||events.join()!=="start,cancel,start,cancel,start,end,start,cancel,dispose")throw Error("tool lifecycle "+events);
 }
 const issues:string[]=[];
 const settle=()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
 async function checkEditorSurface(kit:typeof editor.toolkit,fit:()=>void,name:string){
   await settle();
   const canvas=container.querySelector("canvas")!;
   const gl=canvas.getContext("webgl2")??canvas.getContext("webgl")!;
   let clears=0;
   const clear=gl.clear;
   gl.clear=(mask)=>{clears++;clear.call(gl,mask)};
   try{
     await settle();await settle();
     if(clears)issues.push(name+" idle clears "+clears);
     clears=0;
     fit();fit();fit();await settle();
     if(clears!==1)issues.push(name+" fit clears "+clears);
   }finally{gl.clear=clear}
   const points:number[][]=[];
   const unregister=kit.register("local.coordinates",{end:({x,z})=>points.push([x,z])});
   kit.activate("local.coordinates");
   const sample=()=>{
     const r=canvas.getBoundingClientRect();
     // WheelEvent rounds fractional client coordinates. Use a shared integer anchor before and after CSS scaling.
     const init={clientX:r.left+r.width*96/canvas.clientWidth,clientY:r.top+r.height*120/canvas.clientHeight,pointerType:"mouse",pointerId:42,isPrimary:true,button:0};
     for(const type of ["pointerdown","pointerup"])canvas.dispatchEvent(new PointerEvent(type,init));
     return init;
   };
   sample();
   canvas.style.transformOrigin="top left";
   canvas.style.transform="scale(.5,.75)";
   canvas.dispatchEvent(new WheelEvent("wheel",{...sample(),deltaY:-120,cancelable:true}));
   sample();
   if(points.length!==3||points.some(([x,z])=>Math.hypot(x-points[0][0],z-points[0][1])>1e-5))
     issues.push(name+" transformed projection "+JSON.stringify(points));
   canvas.style.transform="";
   canvas.style.transformOrigin="";
   const ext=gl.getExtension("WEBGL_lose_context")!;
   const waitContext=(type:string)=>new Promise<void>((resolve,reject)=>{
     const timer=setTimeout(()=>reject(Error(name+" "+type+" timeout")),10000);
     canvas.addEventListener(type,()=>{clearTimeout(timer);resolve()},{once:true});
   });
   canvas.dispatchEvent(new PointerEvent("pointerdown",{pointerId:42,isPrimary:true,button:0}));
   if(!kit.busy)throw Error(name+" missing preview");
   const lost=waitContext("webglcontextlost");
   ext.loseContext();await lost;await settle();
   sample();
   if(kit.busy||points.length!==3)throw Error(name+" active during loss");
   const restored=waitContext("webglcontextrestored");
   clears=0;
   gl.clear=(mask)=>{clears++;clear.call(gl,mask)};
   try{
     ext.restoreContext();await restored;await settle();
     if(!clears||gl.isContextLost())throw Error(name+" missing recovery draw");
   }finally{gl.clear=clear}
   sample();
   if(Number(points.length)!==4)throw Error(name+" missing input after recovery");
   unregister();fit();
 }
 checkTool(editor.toolkit);
 await checkEditorSurface(editor.toolkit,()=>editor.fit(),"editor");
 const doc:VenueDocument=editor.exportDocument();
 editor.destroy();
 if(JSON.stringify(doc)!==JSON.stringify(toVenueDocument(data)))throw Error("projection mismatch");
 const snapshot:VenueDocument=JSON.parse(JSON.stringify(doc));
 // @ts-expect-error Editable plans must be projected by the host.
 if(false)createPixiViewer(data);
 const viewer=createSceneViewer(snapshot,{profile:"high-density"});
 await viewer.mount(container);
 const id=doc.seats.at(-1)!.id;
 viewer.focusSeat(id);
 viewer.select([id]);
 viewer.setMarkers([{id:"pin",label:"VIP",anchor:{kind:"seat",id}}]);
 viewer.setSeatOverlays({[id]:{label:"VIP",ringColor:"#2563eb",badgeColor:"#e11d48"}});
 viewer.patchSeatOverlays([[id,null]]);
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const rect=container.getBoundingClientRect();
 const hit=viewer.pick({clientX:rect.left+320,clientY:rect.top+240});
 if(viewer.projectMarkers()[0]?.id!=="pin")throw Error("marker projection mismatch");
 if(hit!==id||viewer.selection[0]!==id||"undo" in viewer)throw Error("focus or selection mismatch");
 // Carry visual state through a real Pixi -> Three -> Pixi remount.
 const outgoing=createSceneSync(viewer);
 const delta:SceneSyncPatch={
   markers:[["state",{id:"state",label:"A",anchor:{kind:"seat",id}}]],
   seatStates:[[id,{flags:1,color:"#123456"}]],
   seatOverlays:[[id,{label:"A"}]]
 };
 outgoing.patch(delta);
 const savedVisual=outgoing.snapshot();
 viewer.destroy();
 let rejectedMount=false;
 try{mountThreeVenue(container,doc,{validate:()=>["reject"]})}catch{rejectedMount=true}
 if(!rejectedMount||container.querySelector("canvas"))throw Error("failed mount retained canvas");
 const spatial=mountThreeVenue(container,doc);
 const live=spatial.venue;
 spatial.fit(false);
 const fitX=spatial.controls.target.x;
 const savedRoom=doc.room;
 doc.room={width:fitX*2+20,depth:20};
 spatial.fit(false);
 if(spatial.controls.target.x!==fitX)throw Error("uncommitted room moved 3D camera");
 doc.room=savedRoom;
 let rejectedUpdate=false;
 try{spatial.update({...doc,seats:[...doc.seats,doc.seats[0]]})}catch{rejectedUpdate=true}
 if(!rejectedUpdate||spatial.venue!==live||!live.focus(id))throw Error("failed update lost live scene");
 const middle=createSceneSync(spatial);
 middle.update(savedVisual);
 spatial.fit(false);
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 if(!spatial.projectMarkers().some(m=>m.id==="state"))throw Error("3D marker missing after replay");
 middle.patch({seatStates:[[id,{flags:2,color:"#123456"}]]});
 const restoredVisual=middle.snapshot();
 if(spatial.venue!==live)throw Error("color patch rebuilt venue");
 const replacement=structuredClone(doc);
 replacement.seats.at(-1)!.id="replacement";
 spatial.update(replacement);
 if(spatial.venue===live||spatial.venue.focus(id)||!spatial.venue.focus("replacement"))throw Error("same-count seat replacement failed");
 spatial.dispose();spatial.dispose();
 if(container.querySelector("canvas"))throw Error("3D canvas retained");
 const restoredViewer=createSceneViewer(snapshot,{profile:"high-density"});
 await restoredViewer.mount(container);
 const incoming=createSceneSync(restoredViewer);
 incoming.update(restoredVisual);
 restoredViewer.focusSeat(id);
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const restoredState=incoming.snapshot();
 if(!restoredViewer.projectMarkers().some(m=>m.id==="state")||
   restoredState.seatStates.get(id)?.flags!==2||restoredState.seatOverlays.get(id)?.label!=="A")throw Error("2D visual replay mismatch");
 // 24 more physical round trips through the SDK handoff, including
 // changes to the non-rendering channel in Three.
 let carry=incoming;
 restoredViewer.destroy();
 const frames=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
 const memory:number[]=[];
 for(let turn=2;turn<=25;turn++){
   const model=mountThreeVenue(container,doc);
   try{
     const sync=carry.fork(model);
     if(sync.seatOverlays!==undefined)throw Error("unexpected overlay adapter");
     model.fit(false);
     await frames();
     if(!model.projectMarkers().some(m=>m.id==="state"))throw Error("lost marker in Three");
     sync.patch({seatStates:[[id,{flags:turn}]],seatOverlays:[[id,turn%2?{label:String(turn)}:null]]});
     carry=sync;
   }finally{
     model.dispose();
     const m=model.renderer.info.memory;
     memory.push(m.geometries+m.textures);
   }
   if(container.querySelector("canvas"))throw Error("3D canvas retained");
   const flat=createSceneViewer(snapshot,{profile:"high-density"});
   try{
     await flat.mount(container);
     const sync=carry.fork(flat);
     flat.focusSeat(id);
     await frames();
     carry=sync;
     const frame=sync.snapshot({requireConfirmed:true});
     if(!flat.projectMarkers().some(m=>m.id==="state")||
        frame.seatStates.get(id)?.flags!==turn||
        frame.seatOverlays.get(id)?.label!==(turn%2?String(turn):undefined))
       throw Error("visual roundtrip failed at "+turn);
     if(turn===25){
       sync.clear();
       if(flat.projectMarkers().length)throw Error("2D marker remained after clear");
     }
   }finally{flat.destroy()}
   if(container.querySelector("canvas"))throw Error("2D canvas retained");
 }
 if(memory.some(n=>n>memory[0]))throw Error("Three resources grew after disposal: "+memory);
 document.body.dataset.roundtrips=JSON.stringify({turns:25,memory});
 // Standalone document with room bounds and spatial features (no authoring parameters).
 const origin={x:0,y:1,z:0};
 const room:VenueRoomBounds={width:20,depth:16,height:6,origin:"northwest-floor"};
 const features:VenueSpatialFeature[]=[{id:"col-1",floorId:"f",role:"obstacle",name:"Pillar",position:{x:2,y:0,z:2},rotation:0,width:1,depth:1,locked:true}];
 const raw:VenueDocument={schemaVersion:1,id:"venue",name:"demo",coordinates:doc.coordinates,room,features,floors:[{id:"f",name:"F",elevation:1}],entities:[{id:"zone",floorId:"f",kind:"standing",capacity:12,name:"Z",position:origin,width:5,depth:2,height:0,rotation:30}],seats:[]};
 if(validateVenueDocument(raw))throw Error("valid document rejected");
 if(!validateVenueDocument({...raw,room:{width:0,depth:10}}))throw Error("invalid room accepted");
 if(!validateVenueDocument({...raw,features:[...features,features[0]]}))throw Error("duplicate feature accepted");
 const labelDoc={...raw,schemaVersion:2 as const,floors:[...raw.floors,{id:"upper",name:"Upper",elevation:5}],
  features:[{...features[0],showLabel:true},{...features[0],id:"hidden",position:{x:15,y:0,z:12},showLabel:false}]};
 let renderCount=0;
 const mountedLabels=mountThreeVenue(container,labelDoc,{lazyFloors:true,onRender:()=>renderCount++});
 const drawFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
 mountedLabels.fit(false);
 await drawFrame();
 const zones=()=>mountedLabels.labels(20,"feature");
 if(zones().length!==1||zones()[0].text!=="Pillar")throw Error("mounted feature labels missing");
 const beforeFloor=renderCount;
 mountedLabels.switchFloor("upper");
 await drawFrame();
 if(zones().length||renderCount<=beforeFloor)throw Error("floor visibility or redraw failed");
 let rejectedFloor=false;
 try{mountedLabels.switchFloor("unknown")}catch{rejectedFloor=true}
 if(!rejectedFloor||zones().length)throw Error("invalid floor changed visibility");
 mountedLabels.update(labelDoc);
 if(zones().length!==1)throw Error("new document did not restore initial floor");
 mountedLabels.switchFloor();
 mountedLabels.dispose();
 if(zones().length||mountedLabels.switchFloor())throw Error("disposed mount retained projections");
 const adapter=createThreeVenue({...raw,underlays:[{floorId:"f",url:"memory",width:10,depth:10}],
   entities:[...raw.entities,{...raw.entities[0],id:"sign",kind:"text",name:"Entry"}]});
 const plan=document.createElement("canvas");
 plan.getContext("2d")!.fillRect(0,0,300,150);
 adapter.setUnderlayImages(new Map([["memory",plan]]));
 adapter.setMarkers([{id:"here",label:"Here",anchor:{kind:"entity",id:"zone"}}]);
 const renderer=new WebGLRenderer();
 const scene=new Scene(),camera=new PerspectiveCamera(60,1,0.1,100);
 camera.position.set(0,8,5);camera.lookAt(adapter.focus("zone"));
 scene.add(adapter.group);
 renderer.setSize(128,128);
 renderer.render(scene,camera);
 if(adapter.projectText(camera,128,128)[0]?.text!=="Entry"||adapter.projectMarkers(camera,128,128)[0]?.id!=="here")throw Error("3D projection failed");
 if(renderer.info.render.calls<2)throw Error("3D scene blank");
 adapter.dispose();
 // Read real WebGL output for an alpha-only patch and its reset.
 const chairs=createThreeVenue({...raw,features:undefined,entities:[{...raw.entities[0],kind:"rows",rotation:0}],
   seats:[{...doc.seats[0],id:"chair",floorId:"f",entityId:"zone",position:origin,rotation:0,disabled:true}]},
   {theme:{seat:{disabled:{color:"#ff0000"}}}});
 scene.add(chairs.group);
 camera.position.set(0,2.5,0.01);camera.lookAt(0,1,0);
 const gl=renderer.getContext(),pixel=new Uint8Array(4);
 function sampleChair(){
   renderer.render(scene,camera);
   if(renderer.info.render.calls!==1)throw Error("unexpected chair batches");
   gl.readPixels(64,64,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
   return pixel[0];
 }
 const red=sampleChair();
 chairs.patch([["chair",{alpha:0.5}]]);
 const half=sampleChair();
 chairs.patch([["chair",{alpha:0}]]);
 const clear=sampleChair();
 chairs.patch([["chair",null]]);
 if(red!==255||Math.abs(half-128)>2||clear!==0||sampleChair()!==red)
   throw Error("3D alpha pixels "+[red,half,clear]);
 chairs.patch([["chair",{alpha:0.25}]]);
 if(Math.abs(sampleChair()-64)>2)throw Error("3D alpha reactivation");
 chairs.patch([["chair",{alpha:1}]]);
 if(sampleChair()!==red)throw Error("3D opaque restore");
 // Three must recreate the per-instance attribute from current CPU state.
 const loss=gl.getExtension("WEBGL_lose_context")!;
 const contextEvent=(name:string)=>new Promise<void>((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error("Three "+name+" timeout")),10000);
   renderer.domElement.addEventListener(name,()=>{clearTimeout(timeout);resolve()},{once:true});
 });
 const lostThree=contextEvent("webglcontextlost");
 loss.loseContext();await lostThree;await frames();
 chairs.patch([["chair",{alpha:0.5}]]);
 const restoredThree=contextEvent("webglcontextrestored");
 loss.restoreContext();await restoredThree;
 if(Math.abs(sampleChair()-half)>2)throw Error("3D lost alpha after context recovery");
 chairs.patch([["chair",null]]);
 if(sampleChair()!==red)throw Error("3D reset after context recovery");
 chairs.dispose();renderer.dispose();
 const zone=createPixiViewer(raw);
 await zone.mount(container);
 if(zone.pick({clientX:rect.left+320,clientY:rect.top+240})!=="zone")throw Error("standalone document failed");
 zone.destroy();
 const plugins=createExtensions([{key:"test",tools:[{type:"stand",version:1,describe:()=>({height:2,name:"Stand",color:"#223344"})}]}])
 const draft=plugins.begin("stand");
 for(const [x,z] of [[-2,-2],[2,-2],[2,-1],[-1,-1],[-1,2],[-2,2]])draft.add(x,z)
 const custom=createPixiViewer({...raw,entities:[draft.finish("stand","f",1)]},plugins)
 await custom.mount(container)
 if(custom.pickEntity({clientX:rect.left+320,clientY:rect.top+240}))throw Error("concave picking")
 custom.destroy();plugins.dispose()

 const count=new URLSearchParams(location.search).get("size")==="100000"?100000:50000;
 const center=count/2+125;
 // One large entity. Selection and hit testing must keep original seat identity.
 const large:VenueDocument={...raw,entities:[{...raw.entities[0],kind:"rows",rotation:0,width:180,depth:count===50000?150:300}],
   seats:Array.from({length:count},(_,i)=>({...doc.seats[0],id:"s"+i,floorId:"f",entityId:"zone",
    position:{x:(i%250-125)*.72,z:(Math.floor(i/250)-count/500)*.72,y:1},rotation:0,autoRow:"",seatLabel:String(i)}))};
 const params=new URLSearchParams(location.search)
 const mobile=params.has("mobile"),curved=params.has("curved")
 if(mobile){container.style.width="390px";container.style.height="760px"}
 if(curved){
   const a=17*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
   const entity=large.entities[0]
   entity.rotation=17;entity.depth+=40;entity.appearance={color:"#145448",fan:true,stadium:true}
   large.seats.forEach((seat,i)=>{
     const x=seat.position.x,z=seat.position.z+0.002*x*x
     seat.position={x:c*x-s*z,y:1,z:s*x+c*z}
     seat.rotation=17+Math.atan(.004*x)*180/Math.PI
     seat.autoRow=String(Math.floor(i/250));seat.customRowLabel=false
     seat.seatLabel=i%5===0?"A-"+(i%250):String(i%250)
     seat.hasNote=i%157===0;seat.accessible=i%251===0
   })
 }
 if(params.has("mixed")){
   const e=large.entities[0]
   const object=(id:string,kind:"stage"|"table"|"standing",x:number,z:number)=>({...e,id,kind,position:{x,y:0,z},rotation:0,width:7,depth:4,appearance:{color:"#254461"},...(kind==="standing"?{capacity:100}:{})})
   large.entities.unshift(object("stage","stage",0,0))
   large.entities.push(object("bar","standing",-14,-4),object("desk","table",16,5))
   // Spread changes include s0 and clustered changes include a different block.
   for(let i=0;i<8;i++){
     const a=i*Math.PI/4
     Object.assign(large.seats[i],{entityId:"desk",position:{x:16+3.8*Math.cos(a),z:5+2.3*Math.sin(a),y:1}})
   }
 }
 const key="venue-"+crypto.randomUUID()
 const aStore=await openSceneCheckpoints(key),bStore=await openSceneCheckpoints(key)
 const grouped={...raw,groups:[{id:"child",members:["zone"],name:"Zone"},{id:"parent",name:"Hall",members:["child"]}]}
 await aStore.save(sceneSnapshot(grouped,1),null)
 const writes=await Promise.allSettled([aStore.save(sceneSnapshot(grouped,2),1),bStore.save(sceneSnapshot(grouped,3),1)])
 if(writes.filter(x=>x.status==="fulfilled").length!==1)throw Error("stale scene accepted")
 aStore.close();bStore.close()
 const reopened=await openSceneCheckpoints(key)
 if((await reopened.load(raw.id,"previous"))?.geometryRevision!==1||(await reopened.load(raw.id))?.document.groups?.[1].members[0]!=="child")throw Error("checkpoint recovery failed")
 reopened.close();indexedDB.deleteDatabase(key)
 const rendered:number[]=[];
 const started=performance.now();
 let warnings=0
 const big=createPixiViewer(large,{chunkSize:128,textureWarningBytes:5000000,onTexturePressure:()=>warnings++,onPaint:(_,n)=>{if(n>0&&rendered.length<200)rendered.push(n)}});
 await big.mount(container);await frames();
 const load=performance.now()-started;
 const budget=big.textureBudget()
 if(mobile&&(!budget.compact||budget.overviewBytes>4*1024**2||budget.limits.stampBytes>2*1024**2||budget.staticCanvasBytes>2*1024**2||!budget.overviewBytes))throw Error("overview budget")

 big.focusSeat(("s"+center));await frames();
 rendered.length=0;
 const patchStart=performance.now();
 big.patchSeatStates([[("s"+center),{color:"#ff0000"}]]);
 await frames();
 if(rendered.length!==1||rendered[0]>128||rendered[0]<1)throw Error("unexpected repaint: "+rendered.join(","));
 if(big.pick({clientX:rect.left+container.clientWidth/2,clientY:rect.top+container.clientHeight/2})!==("s"+center))throw Error("chunk hit mismatch");
 const patch=performance.now()-patchStart;
 const detailBudget=big.textureBudget()
 if(mobile){
   big.trimCaches()
   if(big.textureBudget().overviewBytes||detailBudget.rowBytes>12*1024**2)throw Error("trim failed")
 }
 if(mobile){
   const canvas=container.querySelector("canvas")!
   const box=canvas.getBoundingClientRect()
   const taps:string[]=[]
   const stop=big.onPick(id=>taps.push(id))
   const touch=(type:string,pointerId:number,x:number)=>canvas.dispatchEvent(new PointerEvent(type,{pointerId,pointerType:"touch",clientX:box.left+box.width/2+x,clientY:box.top+box.height/2,buttons:type==="pointerup"?0:1,bubbles:true}))
   touch("pointerdown",1,0);touch("pointerup",1,0);touch("lostpointercapture",1,0);touch("click",1,0)
   touch("pointerdown",2,-20);touch("pointerdown",3,20)
   touch("pointermove",2,-50);touch("pointermove",3,50)
   touch("pointercancel",2,-50);touch("pointerup",3,50);touch("click",3,50)
   if(taps.length!==1||taps[0]!=="s"+center)throw Error("tap or pinch cancellation mismatch "+JSON.stringify({taps,box,rect,hit:big.pick({clientX:box.left+box.width/2,clientY:box.top+box.height/2})}))
   stop();big.focusSeat("s"+center);await frames()
 }
 const heap=()=> (performance as any).memory?.usedJSHeapSize
 const heapReady=heap()
 if(!warnings)throw Error("missing texture warning")
 async function recover(){
   const canvas=container.querySelector("canvas")!
   const gl=canvas.getContext("webgl2")!
   const ext=gl.getExtension("WEBGL_lose_context")!
   let draws=0
   const extLayer=big.registerLayer("aisles",{before:"venue",draw(){draws++}})
   await frames()
   const prior=big.textureBudget()
   const ready=new Promise<void>(resolve=>{const off=big.onContextRestored(()=>{off();resolve()})})
   const lost=new Promise<void>(resolve=>{const off=big.onContextLost(()=>{off();resolve()})})
   ext.loseContext();await lost
   big.patchSeatStates([["s"+center,{color:"#77ff00"}]])
   big.select(["s"+center]);await frames()
   if(big.textureBudget().status!=="lost"||big.textureBudget().draws!==prior.draws)throw Error("rendered while lost")
   ext.restoreContext()
   await Promise.race([ready,new Promise((_,reject)=>setTimeout(()=>reject(Error("restore timeout")),10000))])
   if(big.textureBudget().restores!==prior.restores+1||big.selection[0]!=="s"+center||gl.isContextLost())throw Error("lost state")
   if(draws!==2) throw Error("layer recovery mismatch: "+draws)
   extLayer.dispose()
   big.select([]);await frames()
 }
 if(params.has("restore")){
    await recover();big.fit();await frames();await recover();big.focusSeat("s"+center);await frames()
 }

 const overviewUpdates:number[]=[],atlasOps:number[]=[],atlasTimes:number[]=[]
 let atlasDiff=0, maxPixelDelta=0,gpuDelta=0,sourceDelta=0,uploadPixels=0,uploads=0,fullPixels=0
 if(new URLSearchParams(location.search).has("atlas")){
   big.fit();await frames();
   const proto=CanvasRenderingContext2D.prototype
   const glProto=WebGL2RenderingContext.prototype
   const sub=glProto.texSubImage2D
   let atlasGL:WebGL2RenderingContext|undefined,texture:WebGLTexture|undefined
   glProto.texSubImage2D=function(this:WebGL2RenderingContext,...args:any[]){

     if(args.length===9&&raster&&(args[8]===raster.canvas||(mobile&&args[8] instanceof Uint8Array&&args[8].length===args[4]*args[5]*4))){
       if(!atlasGL){atlasGL=this;texture=this.getParameter(this.TEXTURE_BINDING_2D)}
       uploadPixels+=args[4]*args[5]; uploads++
     }
     Reflect.apply(sub,this,args)
   }
   const gpuPixels=()=>{
     const gl=atlasGL!
     const old=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)
     const fb=gl.createFramebuffer()
     gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb)
     try{
       gl.framebufferTexture2D(gl.READ_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture!,0)
       const {width,height}=raster!.canvas
       const result=new Uint8Array(width*height*4)
       gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,result)
       if(gl.getError()!==gl.NO_ERROR||!result.some(Boolean))throw Error("invalid atlas framebuffer")
       return result
     }finally{gl.bindFramebuffer(gl.READ_FRAMEBUFFER,old);gl.deleteFramebuffer(fb)}
   }
   const original=proto.fillRect
   let fills=0
   let raster:CanvasRenderingContext2D|undefined
   proto.fillRect=function(x,y,w,h){
     if(w===14&&h===14){fills++;raster=this}
     original.call(this,x,y,w,h)
   }
   try{
   for(let step=0;step<20;step++){
     fills=0
     const start=performance.now()
     big.patchSeatStates(Array.from({length:100},(_,i)=>["s"+(step%2?i*(count/100-1):center-50+i),{color:step%4<2?"#ffee33":"#2080ff",alpha:step%4<2?0.35:1}] as const))
     await new Promise(resolve=>requestAnimationFrame(resolve))
     atlasTimes.push(performance.now()-start)
     await new Promise(resolve=>requestAnimationFrame(resolve))
     atlasOps.push(fills)
     overviewUpdates.push(performance.now()-start)
   }
   const pixels=()=>raster!.getImageData(0,0,raster!.canvas.width,raster!.canvas.height).data
   fullPixels=20*raster!.canvas.width*raster!.canvas.height
   if(!uploads||uploadPixels>=fullPixels/10)throw Error("unexpected texture upload "+uploads+" "+uploadPixels)
   const gpu=gpuPixels()
   const incremental=pixels()
   // Compare the GPU to the very same backing canvas before triggering a new rasterization.
   for(let i=0;i<gpu.length;i+=4){
     const alpha=incremental[i+3]
     sourceDelta=Math.max(sourceDelta,Math.abs(gpu[i+3]-alpha))
     for(let c=i;c<i+3;c++)sourceDelta=Math.max(sourceDelta,Math.abs(gpu[c]-Math.round(incremental[c]*alpha/255)))
   }
   if(sourceDelta>1)throw Error("GPU upload differs from source: "+sourceDelta)
   big.setPalette(large.presentation?.palette??[])
   await frames()
   const full=pixels()
   const checkGPU=gpuPixels()
   for(let i=0;i<gpu.length;i++)gpuDelta=Math.max(gpuDelta,Math.abs(gpu[i]-checkGPU[i]))
   if(gpuDelta>1){const dif=gpu.findIndex((v,i)=>Math.abs(v-checkGPU[i])===gpuDelta);throw Error("GPU texture mismatch "+[gpuDelta,Math.floor(dif/4)%raster!.canvas.width,Math.floor(dif/4/raster!.canvas.width),gpu[dif],checkGPU[dif]])}
   for(let i=0;i<full.length;i++)if(full[i]!==incremental[i])atlasDiff++
   if(atlasOps.some(n=>n<=0||n>=count))throw Error("expected sparse atlas updates")
   // Canvas 裁剪边缘的预乘颜色取整允许相差一个 8 位色阶。
   for(let i=0;i<full.length;i+=4){
      const a=full[i+3], b=incremental[i+3]
      maxPixelDelta=Math.max(maxPixelDelta,Math.abs(a-b))
      for(let c=i;c<i+3;c++)maxPixelDelta=Math.max(maxPixelDelta,Math.abs(Math.round(full[c]*a/255)-Math.round(incremental[c]*b/255)))
   }
   if(maxPixelDelta>1)throw Error("atlas mismatch: "+maxPixelDelta)
   // 重置超过稀疏更新上限的座位，必须回退至全层。
   fills=0
   big.patchSeatStates(Array.from({length:300},(_,i)=>["s"+i,{color:"#776655"}] as const))
   await frames()
   if(fills!==count)throw Error("atlas fallback missed seats")
   fills=0
   big.patchSeatStates([["s0",null]])
   big.patchSeatStates([["s1",null]])
   await frames()
   if(!fills||fills>=count)throw Error("sparse atlas did not resume")
   }finally{proto.fillRect=original;glProto.texSubImage2D=sub}
   big.focusSeat("s"+center);await frames()
 }
 const returns:number[]=[],warm:number[]=[],combined:number[]=[];let coldReturn:number|undefined
 if(params.has("switch")){
   big.trimCaches()
   const cold=performance.now();big.fit();await new Promise(resolve=>requestAnimationFrame(resolve))
   coldReturn=performance.now()-cold;await frames()
   for(let i=0;i<24;i++){
     big.focusSeat("s"+center);await frames()
     big.patchSeatStates([["s"+center,{color:i%2?"#ffff00":"#000000"}]])
     const beforeWarm=performance.now()
     if(!big.prepareOverview())throw Error("prewarm failed")
     const start=performance.now()
     warm.push(start-beforeWarm)
     big.fit();await new Promise(resolve=>requestAnimationFrame(resolve))
     combined.push(performance.now()-beforeWarm);returns.push(performance.now()-start);await frames()
     if(big.textureBudget().rowBytes&&mobile)throw Error("hidden rows retained")
   }
   big.focusSeat("s"+center);await frames()
 }
 const selectionFrames:number[]=[];
 if(new URLSearchParams(location.search).has("stress")){
  big.fit();await frames();
  const paints=rendered.length;
  for(let i=0;i<10;i++){
    const t=performance.now();
    big.select(["s"+(center+i)]);
    await frames();
    selectionFrames.push(performance.now()-t);
  }
  if(rendered.length!==paints)throw Error("overview redrew seats");
  big.select([]);big.focusSeat("s"+center);await frames();
 }
 const timings:number[]=[];
 for(let i=0;i<30;i++){
   const start=performance.now();big.moveCenter(i*.4,0);
   await new Promise(resolve=>requestAnimationFrame(resolve));timings.push(performance.now()-start);
 }
 timings.sort((a,b)=>a-b);
 const continuous=new URLSearchParams(location.search).has("continuous")
 const stress=new URLSearchParams(location.search).has("stress");
 const samples:any[]=[];let minute=0;
 const framesMs:number[]=[],batchMs:number[]=[];
 if(stress){
   if(params.has("overview")){big.fit();await frames()}
   const begin=performance.now();
   let due=begin;
   while(performance.now()-begin<(params.has("hour")?3600000:params.has("long")?300000:params.has("soak")?120000:30000)){
     const start=performance.now(),elapsed=start-begin;
     if(params.has("hour")&&elapsed>=minute*60000){
       const usage=big.textureBudget()
       if(usage.rowBytes>usage.limits.rowBytes||usage.overviewBytes>usage.limits.overviewBytes||usage.staticCanvasBytes>usage.limits.stampBytes)throw Error("texture budget exceeded")
       const sample={minute,elapsed,frames:framesMs.length,heap:heap(),...usage}
       samples.push(sample);console.log("minute "+JSON.stringify(sample))
       if(minute%2===1)big.fit();else big.focusSeat("s"+center)
       minute++
     }
     big.moveCenter(14*Math.sin(elapsed/1600),5*Math.sin(elapsed/830));
     const update=continuous||start>=due;
     if(update){
       due+=100;
       const across=batchMs.length%2===0;
       big.patchSeatStates(Array.from({length:100},(_,i)=>[
         "s"+(across?i*(count/100-1):center-55+i),
         {color:batchMs.length%4<2?"#117754":"#ff3377"}
       ] as const));
     }
     await new Promise(resolve=>requestAnimationFrame(resolve));
     const ms=performance.now()-start;
     framesMs.push(ms);if(update)batchMs.push(ms);
   }
 }
 const p95=(a:number[])=>a.sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1];
 document.body.dataset.bench=JSON.stringify({count,mobile,curved,coldReturn,warmP95:p95(warm),combinedP95:p95(combined),returnP95:p95(returns),returnMax:returns.at(-1),mixed:params.has("mixed"),samples,usage:big.textureBudget(),budget,detailBudget,dpr:devicePixelRatio,buffer:[container.querySelector("canvas")!.width,container.querySelector("canvas")!.height],uploads,uploadPixels,fullPixels,gpuDelta,sourceDelta,maxPixelDelta,atlasDiff,atlasOps:atlasOps.slice(0,4),atlasFrameP95:p95(atlasTimes),overviewUpdateP95:p95(overviewUpdates),heapReady,heapEnd:heap(),overviewSelectP95:p95(selectionFrames),load,patch,repainted:rendered[0],panP95:p95(timings),
  stress:stress?{continuous,overview:params.has("overview"),over20:framesMs.filter(ms=>ms>=20).length,frames:framesMs.length,batches:batchMs.length,p95:p95(framesMs),updateFrameP95:p95(batchMs),max:framesMs.at(-1)}:undefined});
 big.destroy();
 if(params.has("multilevel")){
   // Two tiers share world coordinates. A floor switch must not pick through to the other tier.
   const lower=large.entities.find(e=>e.id==="zone")!;
   const upper={...lower,id:"balcony",floorId:"top",position:{...lower.position,y:5}};
   const layered:VenueDocument={...large,
     floors:[...large.floors,{id:"top",name:"Balcony",elevation:5}],
     entities:[...large.entities,upper],
     seats:large.seats.map((seat,i)=>i<count-2500?seat:{...seat,floorId:"top",entityId:upper.id,
       position:{...large.seats[center-1250+i-(count-2500)].position,y:5}})};
   const tiers=createSceneViewer(layered,{profile:"high-density"});
   try{
     await tiers.mount(container);
     const hits:string[]=[];
     for(const [floor,index] of [["f",center],["top",count-1250],["f",center]] as const){
       tiers.switchFloor(floor);
       tiers.focusSeat("s"+index);
       await frames();
       const box=container.getBoundingClientRect();
       const hit=tiers.pick({clientX:box.left+container.clientWidth/2,clientY:box.top+container.clientHeight/2});
       if(hit!=="s"+index)throw Error("wrong floor hit "+floor+" "+hit);
       hits.push(hit);
     }
     document.body.dataset.bench=JSON.stringify({...JSON.parse(document.body.dataset.bench!),floorHits:hits});
   }finally{tiers.destroy()}
 }
 const constrained=createSceneViewer(large,{profile:"compact",cacheBudget:{overviewBytes:1048576,rowBytes:0,stampBytes:0,releaseInactive:true}});
 await constrained.mount(container);await frames();
 const used=constrained.textureBudget();
 if(!used.overviewBytes||used.overviewBytes>1048576||used.staticCanvasBytes||used.limits.rowBytes)throw Error("cache cap "+JSON.stringify(used));
 constrained.focusSeat("s"+center);await frames();
 const detailUsed=constrained.textureBudget();
 if(detailUsed.rowBytes||detailUsed.overviewBytes||constrained.prepareOverview())throw Error("inactive cache retained");
 constrained.fit();await frames();
 if(!constrained.textureBudget().overviewBytes)throw Error("atlas not rebuilt");
 constrained.destroy();
 if(big.textureBudget().rowBytes||big.textureBudget().overviewBytes)throw Error("textures retained");
 if(new URLSearchParams(location.search).has("memory")){
   const samples:number[]=[]
   let created=0,deleted=0
   const restore:(()=>void)[]=[]
   for(const Context of [WebGLRenderingContext,WebGL2RenderingContext]){
     const proto=Context.prototype as any
     for(const key of ["createTexture","deleteTexture"]){
       const original=proto[key]
       proto[key]=function(...args:any[]){
          const value=original.apply(this,args)
          if(key==="createTexture"&&value)created++
          if(key==="deleteTexture"&&args[0])deleted++
          return value
       }
       restore.push(()=>proto[key]=original)
     }
   }
   try{
     for(let cycle=0;cycle<(mobile?20:12);cycle++){
        const instance=createPixiViewer(large,{chunkSize:128})
        await instance.mount(container);await frames()
        instance.focusSeat("s"+center);await frames()
        instance.destroy();await frames()
        if(container.querySelector("canvas"))throw Error("canvas retained")
        ;(window as any).gc()
        samples.push(heap())
     }
     document.body.dataset.bench=JSON.stringify({...JSON.parse(document.body.dataset.bench!),cycles:{samples,created,deleted}})
   }finally{restore.reverse().forEach(fn=>fn())}
 }

 const frozen=JSON.stringify(snapshot);
 let projections=0; const initial={geometryRevision:1,document:snapshot,draftId:"venue",revision:1,selection:[],locked:[]};
 const objects=await mountObjectEditor(container,initial,{
   onProject(){projections++},enabled:()=>true,snap:()=>true,select(){},commit(){throw Error("unexpected edit")}
 });
 objects.update({...initial,revision:2,document:structuredClone(snapshot),selection:[snapshot.entities[0].id]});
 if(projections!==1) throw Error("selection reprojected");
 objects.update({...initial,revision:3,geometryRevision:2});
 if(Number(projections)!==2) throw Error("geometry not updated");
 const mutable=structuredClone(snapshot);
 const external={...initial,geometryRevision:undefined,document:mutable};
 objects.update(external);
 objects.update({...external,document:structuredClone(mutable)});
 if(Number(projections)!==3)throw Error("identical geometry reprojected");
 mutable.seats[0].position.x+=0.1;
 objects.update(external);
 if(Number(projections)!==4)throw Error("in-place move missed");
 objects.update({...initial,previewSequence:1});
 objects.update({...initial,previewSequence:2});
 if(Number(projections)!==6)throw Error("preview missed");
 objects.update({...initial,geometryRevision:2});
 checkTool(objects.toolkit);
 await checkEditorSurface(objects.toolkit,objects.fit,"objects");
 if(issues.length)throw Error(issues.join("; "));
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
  writeFileSync(
    join(cwd, "contracts.ts"),
    readFileSync("tests/fixtures/public-contracts.ts"),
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
    "contracts.ts",
  ]);
  server = await createServer({
    root: cwd,
    server: { host: "127.0.0.1", port: 0 },
    optimizeDeps: {
      include: ["pixi.js", "three"],
      exclude: [
        "@itagan/venue-engine",
        "@itagan/venue-engine/editor",
        "@itagan/venue-engine/viewer",
        "@itagan/venue-engine/profiles",
        "@itagan/venue-engine/objects",
      ],
    },
  });
  await server.listen();
  browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--enable-unsafe-swiftshader",
      ...(process.env.VENUE_MOBILE === "1" ? ["--use-angle=swiftshader"] : []),
      "--enable-precise-memory-info",
      ...(process.env.VENUE_PIXELS === "1"
        ? ["--disable-accelerated-2d-canvas"]
        : []),
      ...(process.env.VENUE_MEMORY === "1" ? ["--js-flags=--expose-gc"] : []),
    ],
  });
  const page = await browser.newPage(
    process.env.VENUE_MOBILE === "1"
      ? {
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: 3,
          hasTouch: true,
        }
      : {},
  );
  page.on("console", (msg) => {
    if (msg.text().startsWith("minute ")) console.log(msg.text());
  });
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  const url = new URL(server.resolvedUrls.local[0]);
  url.searchParams.set(
    "size",
    process.env.VENUE_SIZE === "100000" ? "100000" : "50000",
  );
  for (const flag of [
    "atlas",
    "pixels",
    "stress",
    "memory",
    "continuous",
    "mobile",
    "curved",
    "soak",
    "long",
    "overview",
    "switch",
    "hour",
    "restore",
    "mixed",
    "multilevel",
  ]) {
    if (process.env["VENUE_" + flag.toUpperCase()] === "1")
      url.searchParams.set(flag, "1");
  }
  if (url.searchParams.has("pixels")) url.searchParams.set("atlas", "1");
  if (url.searchParams.has("continuous")) url.searchParams.set("stress", "1");
  await page.goto(url.href);
  await Promise.race([
    page.waitForFunction(() => document.title === "passed", null, {
      timeout: url.searchParams.has("hour") ? 3900000 : 390000,
    }),
    page
      .waitForEvent("pageerror", {
        timeout: url.searchParams.has("hour") ? 3900000 : 390000,
      })
      .then((e) => {
        throw e;
      }),
  ]);
  assert.deepEqual(errors, []);
  const metrics = await page.evaluate(() => document.body.dataset.bench);
  console.log("viewer metrics", metrics);
  const replay = await page.evaluate(() => document.body.dataset.roundtrips);
  assert.equal(JSON.parse(replay).turns, 25);
  console.log("Packed visual round trips", replay);
  if (url.searchParams.has("mobile"))
    assert.deepEqual(JSON.parse(metrics).buffer, [390, 760]);
  if (process.env.VENUE_GATE === "1") {
    const { stress } = JSON.parse(metrics);
    assert.ok(
      stress &&
        stress.frames >=
          (url.searchParams.has("hour")
            ? 180000
            : url.searchParams.has("long")
              ? 15000
              : url.searchParams.has("soak")
                ? 6000
                : 1500) &&
        stress.batches >= (stress.continuous ? stress.frames : 299),
      "insufficient samples",
    );
    assert.ok(
      stress.p95 < 20 && stress.updateFrameP95 < 20,
      "p95 exceeds target",
    );
  }
  console.log(
    "Offline npm install, Node, types, vanilla editor and viewer passed",
  );
} finally {
  await browser?.close();
  await server?.close();
  rmSync(cwd, { force: true, recursive: true });
}
