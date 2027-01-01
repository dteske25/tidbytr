# Behavioral verification

Use Node 24 and the packageManager pin. Install with pnpm install --frozen-lockfile. Use pnpm verify locally and pnpm verify:release before publication with Pixlet 0.34.0 installed as in the [workflow](../../.github/workflows/verify.yml). Set BASE_REF to the merge base with origin/main for record comparisons. Release checks retain tsc, Vitest coverage thresholds, Vite, the server build and deterministic bundle comparison.

Run pnpm check:architecture for the [dependency rules](../ARCHITECTURE.md). Run pnpm check:capabilities for document, negative fixture and fresh integration checks. Prefix the Vitest title with a single active criterion ID and space. Review actual assertions before adding a file to tooling/verify.ts. Only passing cases from the approved files count. Maintain full passing evidence for all active criteria. Never reuse reports. Unit tests supplement integration results.

Keep the existing Vite React plugin, strict NodeNext compiler checks, jsdom dashboard journeys and native Pixlet exercises. Simulate Supervisor, device and provider calls with local fakes. Use disposable SQLite data. Run manual preview journeys through [operations](../OPERATIONS.md). Test failures and authorization boundaries alongside success.
