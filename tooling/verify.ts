import { documents } from "./validation/check.ts";
import { runJob } from "./validation/evidence.ts";
import { coverage } from "./validation/records.ts";

coverage(documents(true), [
  runJob({
    runner: "vitest",
    files: ["tests/api.test.ts", "tests/dashboard.test.ts", "tests/reliability.test.ts", "tests/now-playing.test.ts"],
    command: ["pnpm", "test:coverage", "--maxWorkers=2", "--reporter=default", "--reporter=json", "--outputFile.json=.reports/tests.json"],
    report: ".reports/tests.json",
  }),
]);
