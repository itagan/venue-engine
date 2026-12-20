import { entries } from "./docs-reference.mjs";
import { build, preview } from "vite";
import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const imports = entries()
  .map(
    ({ name, values }, i) =>
      `import * as sdk${i} from "${name}";if(JSON.stringify(Object.keys(sdk${i}).sort())!==${JSON.stringify(JSON.stringify(values))})throw Error("导出不一致 ${name}")`,
  )
  .join("\n");
const config = {
  configFile: false,
  plugins: [
    {
      name: "verify-public-exports",
      transform(code, id) {
        if (id.endsWith("/examples/docs/main.ts")) return imports + "\n" + code;
      },
    },
  ],
  root: resolve("examples/docs"),
  logLevel: "error",
  build: { target: "es2022" },
};
await build(config);
const server = await preview({
  ...config,
  preview: { host: "127.0.0.1", port: 0 },
});
let browser;
try {
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(
    () => document.querySelector("output").textContent !== "运行中",
    null,
    { timeout: 30000 },
  );
  assert.deepEqual(errors, []);
  assert.equal(await page.locator("output").textContent(), "通过");
  console.log(
    "文档示例通过 · Chrome 设计、选座、排座、Worker、插件、存储、3D、Vue 2.7 / 3、React",
  );
} finally {
  await browser?.close();
  server.httpServer.close();
}
