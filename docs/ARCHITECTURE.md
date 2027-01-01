# Tidbytr architecture

Fastify serves the React dashboard and API. The server composes scheduling, provider adapters, rendering, transport and local SQLite storage. Keep public response types sanitized. Validate config on entry. Keep secrets server-side and handle provider failures independently. Test persistence changes against existing data and provide a recovery path before approval.

The graph below comes from pnpm check:architecture. The two-way directory relationship is limited on the core side to the HTTP deadline helper. The [accepted exception](decisions/0001-preserve-stack.md) concerns a separate type-only file cycle.

```mermaid
flowchart LR
core --> providers
providers --> core
renderer --> core
server --> core
server --> providers
server --> renderer
server --> storage
storage --> core
web --> core
```

The analyzer scans src for TS and TSX including type imports and literal dynamic imports. Vite checks the HTML entry and styles. Pixlet checks Starlark templates separately. Build scripts and preview fixtures run outside the application graph. Review new source formats before extending the policy.
