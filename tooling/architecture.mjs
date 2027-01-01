import { analyze } from "./validation/source.ts";
import assert from "node:assert/strict";

const layers = {
  web: ["core"],
  core: ["providers/http.ts"],
  providers: ["core"],
  storage: ["core"],
  renderer: ["core"],
  server: ["core", "providers", "storage", "renderer"],
};

export function architecture() {
  const graph = analyze({ roots: ["src"], assets: [".html", ".css", ".star", ".woff2", ".txt"], forbidden: [] });
  const edges = new Set();
  for (const [file, imports] of Object.entries(graph.edges)) {
    const from = file.split("/")[1];
    assert(Object.hasOwn(layers, from), "unknown layer " + file);
    for (const target of imports) {
      const to = target.split("/")[1];
      if (from === to) continue;
      assert(layers[from].includes(to) || layers[from].includes(target.slice(4)), "forbidden " + file + " -> " + target);
      edges.add(from + " --> " + to);
    }
  }
  console.log(graph.analyzed, "files checked. Excluded assets", graph.excluded);
  console.log("flowchart LR\n" + [...edges].sort().join("\n"));
}
if (import.meta.main) architecture();
