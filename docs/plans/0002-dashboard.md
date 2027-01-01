---
id: PLAN-0002
title: Adopt Teske Design dashboard patterns
status: completed
created: 2027-01-01
capabilities: [CAP-002]
decisions: [ADR-0001]
---

Daric approved a dashboard design update following adoption. Preserve the application, renderer, storage, API and deployment choices. Use the reviewed local CSS and font subset in [design](../DESIGN.md). Update navigation, controls and status presentation. Add MANAGE-02.1 for keyboard access. No migrations or product data changes.

Compare both screen sizes, all four routes, blocked preview writes, keyboard focus and reduced motion. Verify native release checks and the packaged source, then inspect the matching deployed preview. Revert the design commit in a new patch and rebuild the bundle to roll back.
