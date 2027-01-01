---
id: ADR-0001
title: Preserve Home Assistant delivery and native verification
status: accepted
created: 2027-01-01
capabilities: [CAP-001, CAP-002]
---

# Keep the installed system compatible

The add-on builds from a self-contained archive and Pages serves a read-only fixture. Preserve Node 24, pnpm 11.9.0, TypeScript 6, Fastify, React, native CSS, SQLite, Pixlet, Sharp, Vite and Vitest. Replacing these or introducing a workspace or new deploy owner would require separate approval and release testing.

Defer Vite+ and repository-wide formatting until a dedicated migration can demonstrate equivalent diagnostics, test identities, coverage thresholds, web and server output, Pages fixtures, archive and multi-architecture builds. Test deliberate failures in both pipelines before switching. Keep the current checks if parity fails.

The policy and types modules import each other's types. Permit only this exact type-only pair while preserving source. Remove the exception when either interface moves. Reject runtime edges and other file cycles. Core transport may continue using providers/http.ts until a separately approved dependency refactor.
