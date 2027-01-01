import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { globSync, readFileSync, existsSync } from "node:fs";
import { dirname, resolve, basename } from "node:path";
import MarkdownIt from "markdown-it";
import { metadata, transition, requiredSkills, starterSkills } from "./metadata.ts";
import { z } from "zod";
import { front, records, compare } from "./records.ts";
const read = (path: string) => readFileSync(path, "utf8");
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" });
export function documents(deployed = true) {
  const meta = metadata(read(".starter.yaml"));
  const md = new MarkdownIt();
  const skills = new Set<string>();
  const files = globSync([
    "*.md",
    "docs/**/*.md",
    ".agents/skills/**/*.md",
    ".github/**/*.md",
    "scenarios/**/*.md",
  ]);
  for (const file of files) {
    const text = read(file);
    if (text.startsWith("---\n")) front(text);
    if (file.endsWith("/SKILL.md") && starterSkills.includes(basename(dirname(file)))) {
      const name = basename(dirname(file));
      const info = z
        .object({ name: z.literal(name), description: z.string().min(10) })
        .parse(front(text));
      assert(
        !skills.has(info.name) && text.includes("docs/playbook/") && /^1\. /m.test(text),
        file,
      );
      skills.add(name);
    }
    for (const token of md.parse(text, {}).flatMap((t) => t.children ?? [])) {
      const url = token.attrGet("href") ?? token.attrGet("src");
      if (typeof url !== "string" || !url || /^\w+:/.test(url)) continue;
      const [path, hash] = decodeURIComponent(url).split("#");
      const target = path ? resolve(dirname(file), path) : file;
      assert(existsSync(target), file + " broken link " + url);
      if (hash)
        assert(
          read(target)
            .split("\n")
            .some(
              (line) =>
                /^#+ /.test(line) &&
                line
                  .replace(/^#+ /, "")
                  .trim()
                  .toLowerCase()
                  .replace(/[^\w -]/g, "")
                  .replaceAll(" ", "-") === hash,
            ),
          url,
        );
    }
  }
  for (const name of requiredSkills(meta.status, deployed)) assert(skills.has(name), name);
  const relevant = (p: string) => /^docs\/(capabilities|decisions|plans)\/.+\.md$/.test(p);
  const current = records(Object.fromEntries(files.filter(relevant).map((p) => [p, read(p)])));
  const base = process.env.BASE_REF;
  if (base && !/^0+$/.test(base)) {
    const paths = git("ls-tree", "-r", "--name-only", base).split("\n");
    if (paths.includes(".starter.yaml")) {
      const old = metadata(git("show", base + ":.starter.yaml"));
      transition(old, meta);
      const prior = Object.fromEntries(
        paths.filter(relevant).map((p) => [p, git("show", base + ":" + p)]),
      );
      compare(records(prior), current);
    }
  }
  return current;
}
if (import.meta.main) {
  assert(
    process.argv.length === 2,
    "Use runJob and coverage for test reports. See docs/playbook/testing.md",
  );
  documents();
}
