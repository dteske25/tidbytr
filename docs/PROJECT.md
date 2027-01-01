# Tidbytr

A household operator uses Home Assistant Ingress to manage one installation on a stock Gen 2 Tidbyt. The add-on schedules locally, renders 64×32 WebP frames and pushes them through the Tidbyt cloud API. Store apps coexist on the device. Installation, configuration and troubleshooting are in the [README](../README.md).

A **panel** is a candidate with data and a screen kind. A **slot** is a scheduled interval. A **frame** is the rendered image. **Accepted** describes the cloud response. Only a person looking at the device can confirm physical display.

Read [screen delivery](capabilities/0001-display.md) and [dashboard management](capabilities/0002-dashboard.md) for the first verified behavior inventory. Keep [historical specification](spec.md) and prior reviews for context. Where older transport assumptions conflict with the stock firmware path, follow the current README and tests and raise unresolved differences.

Consult [architecture](ARCHITECTURE.md), [design](DESIGN.md), [operations](OPERATIONS.md) and the [adoption decision](decisions/0001-preserve-stack.md) before changing those contracts.
