import { inventory } from "./inventory.ts";
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, extname } from "node:path";
import { createRequire, isBuiltin } from "node:module";
import ts from "typescript";

export interface Policy {
  roots: string[];
  forbidden: [string, string][];
  aliases?: Record<string, string>;
  assets?: string[];
  framework?: Record<string, (source: string) => string[]>;
}
function imports(file: string, text: string) {
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const diagnostics = (ast as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] })
    .parseDiagnostics;
  assert.equal(diagnostics.length, 0, "parse error " + file);
  const names: {name: string; typeOnly: boolean}[] = [];
  function visit(node: ts.Node) {
    const spec =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
          ? node.argument.literal
          : ts.isExternalModuleReference(node)
            ? node.expression
            : ts.isCallExpression(node) &&
                (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
                  (ts.isIdentifier(node.expression) && node.expression.text === "require"))
              ? node.arguments[0]
              : undefined;
    if (spec) {
      assert(ts.isStringLiteralLike(spec), "nonliteral dependency in " + file);
      names.push({ name: spec.text, typeOnly: ts.isImportDeclaration(node) && !!node.importClause?.isTypeOnly });
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return names;
}
const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"];
const within = (file: string, root: string) =>
  root === "." || file === root || file.startsWith(root + "/");
export function analyze(policy: Policy) {
  const graph = new Map<string, string[]>(),
    excluded: string[] = [];
  const pair = new Set(["src/core/types.ts", "src/core/policy.ts"]);
  for (const file of inventory(policy.roots)) {
    const ext = extname(file);
    if (policy.assets?.includes(ext)) {
      assert(
        !extensions.includes(ext) && !policy.framework?.[ext] && ext !== ".astro",
        "executable exclusion " + file,
      );
      excluded.push(file);
      continue;
    }
    const adapter = policy.framework?.[ext];
    assert(adapter || extensions.includes(ext), "unsupported source " + file);
    const text = readFileSync(file, "utf8");
    const names = adapter ? adapter(text).map(name => ({name, typeOnly: false})) : imports(file, text);
    const edges: string[] = [];
    graph.set(file, edges);
    for (const {name, typeOnly} of names) {
      const alias = Object.entries(policy.aliases ?? {}).find(([prefix]) => within(name, prefix));
      let local: string | undefined;
      if (!alias && !name.startsWith(".") && !name.startsWith("/")) {
        if (isBuiltin(name)) continue;
        local = createRequire(resolve(file)).resolve(name);
        if (local.includes("/node_modules/")) continue;
      }
      const base =
        local ?? (alias ? join(alias[1], name.slice(alias[0].length)) : join(dirname(file), name));
      const candidates = [base, ...extensions.flatMap((e) => [base + e, join(base, "index" + e)])];
      if (base.endsWith(".js"))
        candidates.push(base.slice(0, -3) + ".ts", base.slice(0, -3) + ".tsx");
      const target = candidates.find((p) => existsSync(p) && statSync(p).isFile());
      assert(target, "unresolved " + file + " -> " + name);
      const path = relative(process.cwd(), target);
      for (const [from, to] of policy.forbidden)
        assert(!(within(file, from) && within(path, to)), "forbidden " + file + " -> " + path);
      if (pair.has(file) && pair.has(path) && file !== path) assert(typeOnly, "runtime policy cycle " + file + " -> " + name);
      edges.push(path);
    }
  }
  for (const root of policy.roots)
    assert(
      [...graph.keys()].some((file) => within(file, root)),
      "no analyzed files in " + root,
    );
  // Only the existing mutual type imports are permitted. Check longer paths too.
  for (const file of pair)
    assert(graph.get(file)?.some(target => pair.has(target) && target !== file), "stale policy exception");
  const visiting = new Set<string>();
  function walk(file: string, parent?: string) {
    if (excluded.includes(file)) return;
    assert(!visiting.has(file), "cycle " + file);
    const edges = graph.get(file);
    assert(edges, "outside analyzed sources " + file);
    visiting.add(file);
    for (const target of edges) {
      if (target === parent && pair.has(file) && pair.has(target)) continue;
      walk(target, file);
    }
    visiting.delete(file);
  }
  for (const file of graph.keys()) walk(file);
  return { roots: policy.roots, analyzed: graph.size, excluded, edges: Object.fromEntries(graph) };
}
