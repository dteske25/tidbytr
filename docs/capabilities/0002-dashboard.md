---
id: CAP-002
title: Dashboard management
status: active
created: 2027-01-01
decisions: [ADR-0001]
---

# Dashboard management

An operator admitted through Home Assistant Ingress manages the household installation. Keep device credentials out of responses. Treat the local service as trusted-network only.

## ACCESS-01 [active] Protect configuration and communicate failures

- ACCESS-01.1 The system omits the API token and preserves it through config round trips.
- ACCESS-01.2 The system validates config updates.
- ACCESS-01.3 The system shows a cloud delivery failure separately from an offline dashboard.

## MANAGE-01 [active] Manage screens through Ingress

- MANAGE-01.1 The system loads through Ingress, previews without pushing, and handles manual display, skip and snooze.
- MANAGE-01.2 The system toggles screens independently, blocks manual display, and keeps saved content.
- MANAGE-01.3 The system adds, edits, and removes child profiles.
- MANAGE-01.4 The system saves clock-led and priority rotation options and turns quiet hours on and off.
- MANAGE-01.5 The system saves screen preferences, Spotify and Steam settings, and favorite teams.

## MANAGE-02 [active] Navigate the dashboard with a keyboard

- MANAGE-02.1 A keyboard user can skip navigation to the current view without changing the Ingress route. The current destination is marked and an empty preview cannot be sent.
