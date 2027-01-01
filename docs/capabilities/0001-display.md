---
id: CAP-001
title: Screen delivery
status: active
created: 2027-01-01
decisions: [ADR-0001]
---

# Screen delivery

The local scheduler selects a panel for one configured device. A successful upload proves cloud acceptance only. The dashboard can inspect a preview without starting a push.

## DISPLAY-01 [active] Keep previews truthful

- DISPLAY-01.1 The system serves a passive accepted-screen preview without claiming device connectivity.
- DISPLAY-01.2 The system keeps the previous current frame when a later publish fails.
- DISPLAY-01.3 The system records scheduled render failures and publishes a degraded clock.

## ROTATE-01 [active] Honor interruptions and settings

- ROTATE-01.1 The system expires manual holds and lets critical alerts interrupt them.
- ROTATE-01.2 The system restores dashboard overrides and applies quiet-hours edits after saved controls.
- ROTATE-01.3 The system immediately applies snooze and consumes skip after one successful replacement.

## FEED-01 [active] Keep useful data when feeds change

- FEED-01.1 The system retains a successful warning when forecast fails and accepts zero Fahrenheit.
- FEED-01.2 The system keeps a successful league when another league fails.
- FEED-01.3 The system preserves a live game's score through feed changes that swap the team and the opponent.
- FEED-01.4 The system refreshes a visible clock when one source changes and leaves a different screen selected.
