# Explicit upgrades

On request clone dteske25/starter-template separately. Compare the recorded sourceCommit to the resolved target commit, even when versions match. Check source identity, version and release tag. Preserve the original origin. For a squashed pilot recover the comparison from its PR and [adoption record](../plans/0001-adoption.md). Resolve uncertain provenance with Daric.

Inventory local adaptations, accepted decisions and release checks. Propose specific changes and deferrals. After approval port selected changes in a worktree. Run release checks and inspect the matching preview before advancing version and sourceCommit together. Verify provenance with the pinned starter's tooling/verify-revision.ts. Repeat CI and [review](review.md) on the final commit. Never auto-sync or require starter access from Tidbytr CI.
