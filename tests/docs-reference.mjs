import ts from "typescript";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const pages = {
  space: ["通用空间对象", "space"],
  routing: ["多楼层空间寻路", "space"],
  root: ["数据模型与查询", "concepts"],
  core: ["离线编辑核心", "editing"],
  geometry: ["空间计算", "concepts"],
  layout: ["席位布局", "editing"],
  interaction: ["手势和制图", "editing"],
  profiles: ["场景预设与虚拟标记", "viewer"],
  viewer: ["二维查看器", "show"],
  objects: ["受控编辑器", "editing"],
  editor: ["离线设计器", "editing"],
  scene: ["场景与扩展", "scene"],
  seating: ["排座与查座", "seating"],
  presets: ["排座预设工厂", "seating"],
  three: ["三维适配器", "three"],
};
export function entries() {
  const list = [];
  for (const dir of ["venue-engine", "venue-seating", "venue-three"]) {
    const root = "packages/" + dir;
    const pkg = JSON.parse(readFileSync(root + "/package.json", "utf8"));
    for (const [key, entry] of Object.entries(pkg.exports)) {
      const id =
        key === "."
          ? dir === "venue-engine"
            ? "root"
            : dir === "venue-seating"
              ? "presets"
              : "three"
          : key.slice(2);
      const name = pkg.name + (key === "." ? "" : key.slice(1));
      const path = resolve(root, entry.types);
      assert.ok(pages[id], name + " 需要配置文档入口");
      assert.ok(readFileSync(resolve(root, entry.import)).length);
      list.push({ id, path, name, version: pkg.version });
    }
  }
  const program = ts.createProgram(
    list.map((e) => e.path),
    {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      skipLibCheck: true,
      types: [],
    },
  );
  const checker = program.getTypeChecker();
  for (const entry of list) {
    entry.values = [];
    entry.types = [];
    const mod = checker.getSymbolAtLocation(program.getSourceFile(entry.path));
    for (const symbol of checker.getExportsOfModule(mod)) {
      const target =
        symbol.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(symbol)
          : symbol;
      const kind = target.flags & ts.SymbolFlags.Value ? "values" : "types";
      entry[kind].push(symbol.name);
    }
    entry.values.sort();
    entry.types.sort();
  }
  return list;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const list = entries();
  for (const { id, name, path, version, values, types } of list) {
    const [title, guide] = pages[id];
    const names = (keys) =>
      keys.map((k) => "`" + k + "`").join("、") || "无单独导出";
    const file = "docs/reference/" + id + ".md";
    const source = path.slice(process.cwd().length + 1);
    const text = [
      "<!-- 通过 npm run docs:sync 更新 -->",
      "# " + title,
      "",
      "`" +
        name +
        "` · `" +
        version +
        "` · [使用指南](/guide/" +
        guide +
        ") · [入口速查](/guide/api)",
      "",
      "## 运行时导出",
      "",
      names(values),
      "",
      "## 类型导出",
      "",
      names(types),
      "",
      "## 完整声明",
      "",
      "下方包含参数、返回值、实例方法及内部辅助类型。只能直接导入上面列出的公开符号。",
      "",
      "<<< ../../" + source,
      "",
      ...(id === "presets"
        ? [
            "## 工厂声明",
            "",
            "<<< ../../packages/venue-seating/dist/presets.d.ts",
            "",
          ]
        : []),
      ...(id === "three"
        ? [
            "## 手柄声明",
            "",
            "<<< ../../packages/venue-three/dist/handles.d.ts",
            "",
          ]
        : []),
    ].join("\n");
    if (process.argv.includes("--write")) writeFileSync(file, text);
    else
      assert.equal(
        readFileSync(file, "utf8"),
        text,
        "请运行 npm run docs:sync 更新 " + file,
      );
  }
  assert.deepEqual(
    readdirSync("docs/reference")
      .filter((f) => f.endsWith(".md"))
      .sort(),
    list.map((e) => e.id + ".md").sort(),
  );
  console.log(
    "已核对 " +
      list.length +
      " 个入口，含 " +
      list.reduce((n, e) => n + e.values.length, 0) +
      " 个运行时导出项（含跨入口复用）",
  );
}
