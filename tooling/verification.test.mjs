import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { coverage } from "./validation/records.ts";
import { runJob } from "./validation/evidence.ts";
import { architecture } from "./architecture.mjs";

test("require fresh passing integration evidence", () => {
  const entries = new Map([["SCREEN-01.1", {status: "active"}]]);
  const report = {runner: "vitest", files: ["tests/api.test.ts"]};
  const result = {file: report.files[0], title: "SCREEN-01.1 preview", status: "passed"};
  const check = results => coverage(entries, [{...report, results}]);
  check([result]);
  assert.throws(() => check([]), /uncovered/);
  assert.throws(() => check([{...result, file: "tests/unit.test.ts"}]), /uncovered/);
  assert.throws(() => check([{...result, status: "skipped"}]), /uncovered/);
  assert.throws(() => check([{...result, status: "failed"}]), /failed/);
  mkdirSync(".reports", { recursive: true });
  const path = ".reports/stale.json";
  writeFileSync(path, "{}");
  assert.throws(() => runJob({...report, report: path, command: ["node", "-e", ""]}), /ENOENT/);
});

test("reject browser access to server and a runtime policy cycle", () => {
  const root = process.cwd();
  const temp = mkdtempSync(join(tmpdir(), "tidbytr-boundaries-"));
  try {
    process.chdir(temp);
    for (const name of ["core", "web", "server"]) mkdirSync("src/" + name, { recursive: true });
    writeFileSync("src/core/types.ts", 'import type { Policy } from "./policy.js";');
    writeFileSync("src/core/policy.ts", 'import type { Kind } from "./types.js";');
    writeFileSync("src/server/app.ts", "export type Secret = string;");
    writeFileSync("src/web/app.tsx", 'import type { Secret } from "../server/app.js";');
    assert.throws(architecture, /forbidden/);
    writeFileSync("src/core/policy.ts", 'import "./types.js";');
    assert.throws(architecture, /runtime policy cycle/);
  } finally {
    process.chdir(root);
    rmSync(temp, {recursive: true});
  }
});
