import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { readFileSync, rmSync } from "node:fs";
import { relative, resolve, matchesGlob } from "node:path";
import { z } from "zod";
export type Runner = "vitest" | "node" | "playwright";
type Result = { file: string; title: string; status: string };
const title = z.string().trim().min(1);
const test = z.object({ title, status: z.string() });
interface Suite {
  suites?: Suite[];
  specs?: {
    file: string;
    title: string;
    tests: { expectedStatus: string; results: { status: string }[] }[];
  }[];
}
const suite: z.ZodType<Suite> = z.lazy(() =>
  z.object({
    suites: z.array(suite).optional(),
    specs: z
      .array(
        z.object({
          title,
          file: title,
          tests: z
            .array(
              z.object({ expectedStatus: title, results: z.array(z.object({ status: title })) }),
            )
            .min(1),
        }),
      )
      .optional(),
  }),
);
export function normalize(runner: Runner, raw: unknown) {
  const results: Result[] = [];
  if (runner === "playwright") {
    const report = z
      .object({
        config: z.object({ rootDir: title }).optional(),
        errors: z.array(z.unknown()).max(0).optional(),
        suites: z.array(suite),
      })
      .parse(raw);
    function visit(s: Suite) {
      for (const spec of s.specs ?? [])
        for (const t of spec.tests) {
          const ok =
            t.expectedStatus === "passed" &&
            t.results.length === 1 &&
            t.results[0]?.status === "passed";
          results.push({
            file: resolve(report.config?.rootDir ?? ".", spec.file),
            title: spec.title,
            status: ok ? "passed" : "failed",
          });
        }
      s.suites?.forEach(visit);
    }
    report.suites.forEach(visit);
  } else if (runner === "node") {
    results.push(
      ...z.object({ nodeTests: z.array(test.extend({ file: title })) }).parse(raw).nodeTests,
    );
  } else {
    const data = z
      .object({
        success: z.literal(true),
        testResults: z.array(
          z.object({
            name: title,
            status: z.literal("passed"),
            assertionResults: z.array(test),
          }),
        ),
      })
      .parse(raw);
    for (const f of data.testResults)
      for (const t of f.assertionResults) results.push({ ...t, file: f.name });
  }
  assert(results.length, "empty " + runner + " report");
  return results;
}
export interface Job {
  runner: Runner;
  files: string[];
  command: [string, ...string[]];
  report: string;
}
export function runJob(job: Job) {
  const [program, ...args] = job.command;
  // Only create evidence after a successful child process and a fresh file.
  assert(
    job.report.startsWith(".reports/") &&
      !job.report.includes("..") &&
      job.report.endsWith(".json"),
    "unsafe report path",
  );
  mkdirSync(".reports", { recursive: true });
  rmSync(job.report, { force: true });
  execFileSync(program, args, { stdio: "inherit" });
  return {
    runner: job.runner,
    files: job.files,
    results: normalize(job.runner, JSON.parse(readFileSync(job.report, "utf8"))),
  };
}
export type Evidence = ReturnType<typeof runJob>;
export function qualified(file: string, patterns: string[]) {
  const path = relative(process.cwd(), file);
  return !path.startsWith("../") && patterns.some((pattern) => matchesGlob(path, pattern));
}
