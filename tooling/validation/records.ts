import { qualified, type Evidence } from "./evidence.ts";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { z } from "zod";

export function front(text: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  assert(match, "missing frontmatter");
  return z.record(z.string(), z.unknown()).parse(parse(match[1]!));
}
const stages = {
  CAP: ["proposed", "planned", "active", "retired"],
  ADR: ["proposed", "accepted", "superseded", "rejected"],
  PLAN: ["draft", "approved", "active", "completed", "superseded", "cancelled"],
  requirement: ["planned", "active", "retired"],
};
const schema = z.strictObject({
  id: z.string(),
  title: z.string().trim().min(1),
  status: z.string(),
  created: z.iso.date(),
  capabilities: z.array(z.string()).optional(),
  decisions: z.array(z.string()).optional(),
  issues: z.array(z.number().int().positive()).optional(),
  superseded_by: z.string().optional(),
});
type Entry = { path: string; status: string; parent?: string };
export function records(files: Record<string, string>) {
  const entries = new Map<string, Entry>(),
    refs = new Map<string, string>();
  function add(
    id: string,
    path: string,
    status: string,
    kind: keyof typeof stages,
    parent?: string,
  ) {
    assert(!entries.has(id), "duplicate " + id);
    assert(stages[kind].includes(status), "invalid status " + id);
    entries.set(id, { path, status, parent });
  }
  for (const [path, text] of Object.entries(files)) {
    const m = schema.parse(front(text));
    const kind = path.includes("/capabilities/")
      ? "CAP"
      : path.includes("/decisions/")
        ? "ADR"
        : "PLAN";
    assert(new RegExp("^" + kind + "-[0-9]{" + (kind === "CAP" ? 3 : 4) + "}$").test(m.id), path);
    add(m.id, path, m.status, kind);
    for (const [prefix, list] of [
      ["CAP", m.capabilities],
      ["ADR", m.decisions],
    ] as const)
      for (const id of list ?? []) {
        assert(id.startsWith(prefix + "-"), id);
        refs.set(id, path);
      }
    assert.equal(m.status === "superseded", m.superseded_by !== undefined, m.id);
    if (m.superseded_by) {
      assert(m.superseded_by.startsWith(kind + "-"), m.id);
      refs.set(m.superseded_by, path);
    }
    if (kind !== "CAP") continue;
    let req = "",
      count = 0,
      active = false;
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith("## ")) {
        if (req) assert(count, "no criteria " + req);
        req = "";
        count = 0;
        if (!/^## \S+-\d|^## .*\[/.test(line)) continue;
        const match = /^## ([A-Z][A-Z0-9]*-\d{2,}) \[([a-z]+)\] .+/.exec(line);
        assert(match, line);
        req = match[1]!;
        add(req, path, match[2]!, "requirement", m.id);
        if (match[2] === "active") active = true;
        if (m.status === "retired") assert.equal(match[2], "retired", req);
      } else if (/^\s*[-*]\s+\S+-\d/.test(line)) {
        const id = line.split(" ")[1];
        assert(
          req &&
            id &&
            id.split(".").length === 2 &&
            id.split(".")[0] === req &&
            /\.([1-9]\d*)$/.test(id) &&
            line.split(" ").length > 2,
          line,
        );
        add(id, path, entries.get(req)!.status, "requirement", req);
        count++;
      }
    }
    if (req) assert(count, "no criteria " + req);
    assert.equal(active, m.status === "active", m.id);
  }
  for (const [id, path] of refs) assert(entries.has(id), path + " unknown " + id);
  for (const [id, entry] of entries) {
    if (entry.status !== "superseded") continue;
    const seen = new Set<string>();
    let next = id;
    while (entries.get(next)?.status === "superseded") {
      assert(!seen.has(next), "supersession cycle " + id);
      seen.add(next);
      next = String(front(files[entries.get(next)!.path]!).superseded_by);
    }
    assert(
      ["accepted", "approved", "active", "completed"].includes(entries.get(next)!.status),
      next,
    );
  }
  return entries;
}
const transitions: Record<string, string[]> = {
  proposed: ["planned", "active", "accepted", "rejected", "retired"],
  planned: ["active", "retired"],
  active: ["retired", "completed", "superseded", "cancelled"],
  accepted: ["superseded"],
  draft: ["approved", "active", "completed", "cancelled"],
  approved: ["active", "completed", "superseded", "cancelled"],
  completed: ["superseded"],
};
export function compare(before: Map<string, Entry>, after: Map<string, Entry>) {
  for (const [id, old] of before) {
    const now = after.get(id);
    assert(now && old.path === now.path && old.parent === now.parent, "removed or moved " + id);
    assert(
      old.status === now.status || transitions[old.status]?.includes(now.status),
      "invalid transition " + id,
    );
  }
}
export function coverage(entries: Map<string, Entry>, reports: Evidence[]) {
  const passed = new Set<string>();
  for (const report of reports)
    for (const { file, title, status } of report.results) {
      assert(
        ["passed", "pending", "skipped", "todo", "disabled"].includes(status),
        "failed " + report.runner + " " + title,
      );
      for (const id of title.match(/\b[A-Z][A-Z0-9]*-\d+(?:\.\d+)?\b/g) ?? []) {
        assert(entries.has(id), "unknown test reference " + id);
        if (
          id.includes(".") &&
          title.startsWith(id + " ") &&
          status === "passed" &&
          qualified(file, report.files)
        )
          passed.add(id);
      }
    }
  const missing = [];
  for (const [id, e] of entries) {
    if (e.status === "planned" && e.parent && !id.includes(".")) console.warn("Planned:", id);
    if (id.includes(".") && e.status === "active" && !passed.has(id)) missing.push(id);
  }
  assert(!missing.length, "uncovered " + missing.join(", "));
}
