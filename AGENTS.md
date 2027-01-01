# Tidbytr repository guidance

For screen design, pixel artwork, renderer/template changes, or visual defects, read and apply [.agents/skills/64x32-display-design/SKILL.md](.agents/skills/64x32-display-design/SKILL.md). Inspect actual rendered output; dimensions and passing tests alone do not establish visual quality.

Read Git status, remotes and .starter.yaml first. This is an existing Home Assistant add-on. Keep the installation, dashboard, renderer and delivery contracts in [Project](docs/PROJECT.md). Search record metadata before details. Use the matching skill or linked workflow.

- plan-feature, implement-feature and fix-bug follow [development](docs/playbook/development.md) and [engineering](docs/playbook/engineering.md). Resolve new conflicts with Daric. He merges.
- audit-capabilities follows [testing](docs/playbook/testing.md). Keep capability records and behavioral evidence current in the same PR.
- review and verify-preview follow [review](docs/playbook/review.md) and [operations](docs/OPERATIONS.md).
- upgrade-template follows [maintenance](docs/playbook/maintenance.md) only on explicit request.

Every PR bumps package.json and tidbytr/config.yaml together, adds tidbytr/CHANGELOG.md notes and rebuilds tidbytr/source.tar.gz with pnpm package:addon. Check open PRs for collisions. Use Node 24 and pinned pnpm. Run pnpm verify:release, commit, push and open a PR. Track CI and verify the matching preview. Never use real credentials, devices or production data for verification.
