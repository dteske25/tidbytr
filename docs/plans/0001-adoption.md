---
id: PLAN-0001
title: Adopt starter workflows in Tidbytr
status: completed
created: 2027-01-01
capabilities: [CAP-001, CAP-002]
decisions: [ADR-0001]
---

# Approved existing-project pilot

Daric approved workflow adoption with behavior and delivery preserved. Baseline f73fdb9bb97ef83e2cf8cf04bf917aa787354485. Candidate dteske25/starter-template 1.1.0, unreleased feat/existing-project-adoption at d4580a55a776f8f89696c272d91e149ae9c0000e from [starter PR 8](https://github.com/dteske25/starter-template/pull/8). Use chore/adopt-starter in the isolated /tmp/tid-pilot checkout.

- Adopt ongoing skills, record templates, document validation and fresh criterion evidence. Add stable IDs for observed behavior. No product requirement changes.
- Adapt static dependency checks to src, the existing type cycle and native TypeScript. Integrate through verify:release. Regenerate the add-on archive for 0.13.2 because PR 25 already proposes 0.13.1.
- Already satisfied by existing display guidance, coverage gates, local persistence, multi-architecture builds and read-only preview. Keep existing ownership.
- Defer toolchain migration and formatting per ADR-0001. Bootstrap, starter CI, source releases, cloud databases and tenant identity are inapplicable.

## Verification and rollback

With Node 24.12.0, frozen pnpm 11.9.0 and pinned Pixlet 0.34.0 the baseline ticker test exceeded five seconds twice. With two workers and a 30-second timeout all 227 tests across 18 files passed. Capture sorted dist SHA-256 lists after build and again after node preview/build.mjs. Check every path and byte against the candidate. Compare unpacked archives allowing only package.json and the lockfile. Require failing boundary and evidence fixtures. Run release verification and exercise the sample preview before marking initialized. Then repeat checks, inspect the deployed preview and report limitations in the PR.

Before merge, close the PR to abandon adoption. After merge revert the workflow changes in a fresh patch release, regenerate the archive and repeat verification. No data migration.

## Pilot outcome

The 18 mapped criteria passed with all 227 original tests. Two workers alone did not resolve the baseline timeout. Native Buffer.equals now checks the identical byte ranges on every frame with the original five-second timeout. The 103 build files and all 109 files after fixture generation matched baseline hashes. Of 57 archive entries only the package manifest and lockfile changed. Chromium exercised the read-only preview at 390 and 1280 pixels, including keyboard focus, next screen and rejected writes. Keep the archive and static preview builds isolated. See the PR for final CI and deployment status.
