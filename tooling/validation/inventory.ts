import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join, normalize, isAbsolute } from "node:path";
export function inventory(roots: string[]) {
  assert(roots.length, "no source roots");
  function scan(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (["node_modules", ".git"].includes(entry.name)) return [];
      const path = join(dir, entry.name);
      assert(!entry.isSymbolicLink(), "review linked source " + path);
      return entry.isDirectory() ? scan(path) : [path];
    });
  }
  return roots.flatMap((root) => {
    assert(
      root &&
        !isAbsolute(root) &&
        normalize(root) === root &&
        !root.startsWith("..") &&
        !root.endsWith("/"),
      "use canonical relative root " + root,
    );
    const files = scan(root);
    assert(files.length, "empty source root " + root);
    return files;
  });
}
