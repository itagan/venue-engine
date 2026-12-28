import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { relative } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";
import { entries } from "./docs-reference.mjs";

const list = entries();
const program = ts.createProgram(
  list.map((e) => e.path),
  {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    types: [],
    target: ts.ScriptTarget.ESNext,
  },
);
const checker = program.getTypeChecker();
const printer = ts.createPrinter({
  removeComments: true,
  newLine: ts.NewLineKind.LineFeed,
});
const declarations = {};
for (const file of program.getSourceFiles()) {
  const path = relative(process.cwd(), file.fileName).replaceAll("\\", "/");
  if (/^packages\/venue-(engine|three|seating)\/dist\/.*\.d\.ts$/.test(path))
    declarations[path] = createHash("sha256")
      .update(printer.printFile(file))
      .digest("hex");
}
// Check the packed declaration, including methods on inferred factory results.
// Only direct references are public contracts. Private implementation fields
// inside a named exported type do not require additional public aliases.
for (const entry of list.filter((e) =>
  ["scene", "profiles", "viewer"].includes(e.id),
)) {
  const file = program.getSourceFile(entry.path);
  const local = new Set(
    file.statements
      .filter(
        (s) => ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s),
      )
      .map((s) => s.name.text),
  );
  for (const statement of file.statements) {
    if (
      !ts.isExportDeclaration(statement) ||
      !ts.isNamedExports(statement.exportClause)
    )
      continue;
    for (const item of statement.exportClause.elements)
      local.delete((item.propertyName ?? item.name).text);
  }
  function check(node) {
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      assert.ok(
        !local.has(node.typeName.text),
        entry.name + " missing public signature type " + node.typeName.text,
      );
    }
    ts.forEachChild(node, check);
  }
  for (const statement of file.statements)
    if (
      ts.isFunctionDeclaration(statement) &&
      entry.values.includes(statement.name?.text)
    )
      check(statement);
}

const shared = {};
for (const kind of ["values", "types"]) {
  const groups = new Map();
  for (const e of list) {
    const file = program.getSourceFile(e.path);
    const mod = checker.getSymbolAtLocation(file);
    const exported = new Map(
      checker.getExportsOfModule(mod).map((s) => [s.name, s]),
    );
    const runtime = kind === "values" ? await import(e.name) : null;
    const retired = {
      geometry: ["Point"],
      space: ["Point", "bounds"],
      core: ["bounds", "editorCommand"],
      interaction: ["bounds", "editorCommand"],
      profiles: ["createSceneSync"],
    };
    for (const key of retired[e.id] ?? []) {
      assert(!exported.has(key), e.name + " still declares " + key);
      if (runtime) assert(!(key in runtime), e.name + " still exports " + key);
    }
    for (const key of e[kind]) {
      const sym = exported.get(key);
      const value = runtime
        ? runtime[key]
        : checker.getDeclaredTypeOfSymbol(
            sym.flags & ts.SymbolFlags.Alias
              ? checker.getAliasedSymbol(sym)
              : sym,
          );
      assert.ok(value !== undefined, key);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push([e.id, value]);
    }
  }
  shared[kind] = {};
  for (const [key, all] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (all.length < 2) continue;
    const [first, ...rest] = all;
    for (const [id, v] of rest) {
      const same = runtimeEqual(first[1], v);
      assert.ok(same, `${kind} ${key} differs in ${first[0]} and ${id}`);
    }
    shared[kind][key] = all.map(([id]) => id).join(" ");
  }
  function runtimeEqual(a, b) {
    if (kind === "values") return a === b;
    if (a.typeParameters?.length || a.aliasTypeArguments?.length) {
      const print = (t) =>
        (t.aliasSymbol ?? t.symbol).declarations
          .map((d) =>
            printer.printNode(ts.EmitHint.Unspecified, d, d.getSourceFile()),
          )
          .join("\n");
      return print(a) === print(b);
    }
    return checker.isTypeAssignableTo(a, b) && checker.isTypeAssignableTo(b, a);
  }
}
const path = "reviews/api-contracts.json";
const result =
  JSON.stringify(
    {
      declarations: Object.fromEntries(Object.entries(declarations).sort()),
      shared,
    },
    null,
    2,
  ) + "\n";
if (process.argv.includes("--write")) writeFileSync(path, result);
else
  assert.equal(
    result,
    readFileSync(path, "utf8"),
    "review changes to public declarations or shared exports",
  );
console.log(
  "contracts ok",
  Object.keys(declarations).length,
  Object.keys(shared.values).length,
  Object.keys(shared.types).length,
);
