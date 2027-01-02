/** Optional clean-room compatibility probe. No Vue dependency in SDK workspaces. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const cwd = mkdtempSync(join(tmpdir(), "venue-webpack-"));
let browser;
try {
  const [pack] = JSON.parse(
    execFileSync(
      "npm",
      ["pack", "--json", "--ignore-scripts", "--pack-destination", cwd],
      { cwd: resolve("packages/venue-engine"), encoding: "utf8" },
    ),
  );
  writeFileSync(join(cwd, "package.json"), '{"private":true}');
  execFileSync(
    "npm",
    [
      "install",
      "--prefer-offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--strict-peer-deps",
      "./" + pack.filename,
      "webpack@5.110.3",
      "vue@2.7.16",
    ],
    { cwd, stdio: "inherit" },
  );
  const entry = join(cwd, "entry.js");
  const webpack = createRequire(entry)("webpack");
  writeFileSync(
    entry,
    `
 import Vue,{ref,computed} from 'vue';
 import {createEditor,createEditorProjection} from '@itagan/venue-engine/core';
 import {querySeats} from '@itagan/venue-engine';
 import {block} from '@itagan/venue-engine/layout';
 const ed=createEditor({id:'p',name:'hall',version:1,metersPerUnit:0.05,bands:[{id:'s',name:'A',color:'#abcdef'}],areas:[{id:'a',name:'floor',elevation:0,blocks:[block('rows','row',0,0,'s',{rows:1,cols:2})]}]}, {state:{ref,computed}});
 const projection=createEditorProjection(ed);
 new Vue({render(h){return h('div',ed.plan.value.name+' '+ed.past.value.length+' '+querySeats(projection.view).length)}}).$mount('#app');
 ed.edit(()=>{ed.plan.value.name='edit'});
 Vue.nextTick(()=>{window.edited=document.body.textContent;ed.undo();Vue.nextTick(()=>{projection.dispose();ed.destroy();window.done=true})});
 `,
  );
  const stats = await promisify(webpack)({
    mode: "production",
    context: cwd,
    entry,
    output: { path: cwd, filename: "bundle.js" },
  });
  assert.ok(!stats.hasErrors(), stats.toString({ all: false, errors: true }));
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error(e));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ path: join(cwd, "bundle.js") });
  await page.waitForFunction(() => window.done);
  assert.equal(await page.evaluate(() => window.edited), "edit 1 2");
  assert.equal(await page.locator("div").textContent(), "hall 0 2");
  console.log("webpack 5 + Vue 2.7 packed editor passed");
} finally {
  await browser?.close();
  rmSync(cwd, { recursive: true, force: true });
}
