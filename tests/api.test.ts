import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DisplayRenderer } from "../src/renderer/types.js";
import { LocalDisplayPublisher } from "../src/core/publisher.js";
import { SCREENS } from "../src/core/screens.js";
import { buildApp } from "../src/server/app.js";
import { TidbytrStore } from "../src/storage/store.js";
import { FakeCloudTransport, FakeRenderer, FakeSportsProvider, FakeWeatherProvider, testConfig } from "./helpers/fakes.js";

describe("api", () => {
  it("returns status and panels", async () => {
    const app = await makeApp();
    const status = await app.inject({ method: "GET", url: "/api/status" });
    const panels = await app.inject({ method: "GET", url: "/api/panels" });

    expect(status.statusCode).toBe(200);
    expect(status.json().scheduler.nextPanel).toBeTruthy();
    expect(panels.json().panels.length).toBeGreaterThan(1);
    await app.close();
  });

  it("ACCESS-01.2 validates config updates", async () => {
    const app = await makeApp();
    const bad = await app.inject({
      method: "PUT",
      url: "/api/config",
      payload: { latitude: 999 },
    });
    expect(bad.statusCode).toBe(400);

    const good = await app.inject({
      method: "PUT",
      url: "/api/config",
      payload: { latitude: 40, longitude: -95, nwsContact: "test@example.com" },
    });
    expect(good.statusCode).toBe(200);
    expect(good.json().latitude).toBe(40);
    await app.close();
  });

  it("serves a WebP preview", async () => {
    const app = await makeApp();
    const preview = await app.inject({ method: "GET", url: "/api/panels/forecast/preview.webp" });

    expect(preview.statusCode).toBe(200);
    expect(preview.headers["content-type"]).toContain("image/webp");
    expect(preview.rawPayload.length).toBeGreaterThan(20);
    await app.close();
  });

  it("returns a concise 500 when preview rendering fails", async () => {
    const app = await makeApp({}, new FailingRenderer("pixlet missing"));
    const preview = await app.inject({ method: "GET", url: "/api/panels/forecast/preview.webp" });

    expect(preview.statusCode).toBe(500);
    expect(preview.json()).toMatchObject({
      error: "Render failed",
      message: "pixlet missing",
    });
    await app.close();
  });

  it("publishes, skips, and snoozes", async () => {
    const app = await makeApp();

    const push = await app.inject({ method: "POST", url: "/api/actions/push", payload: { panelId: "forecast" } });
    const skip = await app.inject({ method: "POST", url: "/api/actions/skip", payload: { panelId: "forecast" } });
    const snooze = await app.inject({ method: "POST", url: "/api/actions/snooze", payload: { minutes: 5 } });

    expect(push.statusCode).toBe(200);
    expect(push.json().decision.result).toBe("published");
    expect(fs.existsSync(path.join(app.dataDir, "display", "current.webp"))).toBe(true);
    expect(skip.json().result).toBe("skipped");
    expect(snooze.json().reason).toBe("Snoozed for 5 minutes");
    await app.close();
  });

  it("MANAGE-01.2 toggles screens independently, blocks manual display, and keeps saved content", async () => {
    const app = await makeApp({ starfieldEnabled: true, children: [{ id: "child", name: "Sam", birthDate: "2026-01-05", style: "neutral" }] });
    const toggle = (kind: string, enabled: boolean) => app.inject({ method: "POST", url: "/api/actions/screen", payload: { kind, enabled } });
    try {
      await app.runtime.publish("baby-age-child");
      expect((await toggle("baby-age", false)).statusCode).toBe(200);
      let status = await app.runtime.getStatus();
      expect(status.config.children).toHaveLength(1);
      expect(status.scheduler.disabledKinds).toEqual(["baby-age"]);
      expect(status.scheduler.manualHold).toBeNull();
      expect((await app.runtime.getPanels()).map(({ kind }) => kind)).toContain("starfield");
      expect((await app.inject({ method: "POST", url: "/api/actions/push", payload: { panelId: "baby-age-child" } })).statusCode).toBe(400);
      expect((await toggle("baby-age", true)).statusCode).toBe(200);
      expect((await app.runtime.getPanels()).map(({ kind }) => kind)).toContain("baby-age");
      for (const { kind } of SCREENS) expect((await toggle(kind, false)).statusCode).toBe(200);
      status = await app.runtime.getStatus();
      expect(status.scheduler.nextPanel).toBeNull();
      expect(status.display.currentPanel).toBeNull();
      expect(app.transport.removals).toEqual(["tidbytrmain"]);
      expect((await toggle("other", true)).statusCode).toBe(400);
    } finally { await app.close(); }
  });

  it("previews the next slot while the current clock slot is still running", async () => {
    const app = await makeApp({ screenPolicy: { mode: "clock-cycle" } });
    try {
      const now = new Date();
      await app.runtime.setScreenEnabled("live-score", false, now);
      const status = await app.runtime.getStatus(new Date(now.getTime() + 1000));
      expect(status.display.currentPanel?.kind).toBe("clock");
      expect(status.scheduler.nextPanel?.kind).toBe("forecast");
    } finally { await app.close(); }
  });

  it("converts legacy source switches without enabling sibling screens", async () => {
    const app = await makeApp({ starfieldEnabled: false });
    try {
      await app.runtime.setSourceEnabled("local", false);
      await app.runtime.setScreenEnabled("starfield", true);
      const status = await app.runtime.getStatus();
      expect(status.config.starfieldEnabled).toBe(true);
      expect(status.scheduler.disabledKinds).toContain("baby-age");
      expect(status.scheduler.disabledKinds).not.toContain("starfield");
      expect(status.scheduler.disabledSources).not.toContain("local");
    } finally { await app.close(); }
  });

  it("runs scheduled publishes in the background", async () => {
    const app = await makeApp({ schedulerIntervalSeconds: 15 });

    await waitFor(() => fs.existsSync(path.join(app.dataDir, "display", "current.webp")));

    const status = await app.inject({ method: "GET", url: "/api/status" });
    expect(status.json().display.lastPublish.panelId).toBeTruthy();
    await app.close();
  });

  it("DISPLAY-01.3 records scheduled render failures and publishes a degraded clock", async () => {
    const app = await makeApp({ schedulerIntervalSeconds: 15 }, new FailingRenderer("render timeout"));

    await waitFor(async () => {
      const status = await app.inject({ method: "GET", url: "/api/status" });
      const body = status.json();
      return body.display.currentPanel?.kind === "clock" && body.display.degradedReason === "render timeout"
        && body.decisions.some((decision: { result: string; reason: string }) => decision.result === "published" && decision.reason === "Degraded clock fallback: render timeout");
    });

    await app.close();
  });

  it("DISPLAY-01.1 serves a passive accepted-screen preview without claiming device connectivity", async () => {
    const app = await makeApp();
    await app.runtime.publish("clock");
    const preview = await app.inject({ method: "GET", url: "/api/display/current.webp" });
    const status = await app.inject({ method: "GET", url: "/api/status" });
    expect(preview.statusCode).toBe(200);
    expect(status.json().display).toMatchObject({ delivery: "tidbyt-cloud", apiAccepted: true });
    expect(status.json().display).not.toHaveProperty("online");
    expect(status.json().display).not.toHaveProperty("lastPull");
    await app.close();
  });

  it("ACCESS-01.1 omits the API token and preserves it through config round trips", async () => {
    const app = await makeApp();
    const config = (await app.inject({ method: "GET", url: "/api/config" })).json();
    expect(config).not.toHaveProperty("tidbytApiToken");
    expect(config.apiTokenConfigured).toBe(true);
    const saved = await app.inject({ method: "PUT", url: "/api/config", payload: { ...config, timezone: "UTC" } });
    expect(saved.statusCode).toBe(200);
    expect(app.runtime.getRuntimeConfig().tidbytApiToken).toBe("test-token");
    expect(saved.body).not.toContain("test-token");
    expect((await app.inject({ method: "GET", url: "/api/status" })).body).not.toContain("test-token");
    await app.close();
  });

  it("DISPLAY-01.2 keeps the previous current frame when a later publish fails", async () => {
    const renderer = new FlakyRenderer();
    const app = await makeApp({}, renderer);

    const first = await app.inject({ method: "POST", url: "/api/actions/push", payload: { panelId: "forecast" } });
    expect(first.statusCode).toBe(200);
    const framePath = path.join(app.dataDir, "display", "current.webp");
    const original = fs.readFileSync(framePath);

    const second = await app.inject({ method: "POST", url: "/api/actions/push", payload: { panelId: "forecast" } });
    expect(second.statusCode).toBe(400);
    expect(fs.readFileSync(framePath)).toEqual(original);
    await app.close();
  });
});

async function makeApp(configOverrides = {}, renderer: DisplayRenderer = new FakeRenderer()) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tidbytr-api-test-"));
  const transport = new FakeCloudTransport();
  const app = await buildApp({
    // Seed provider data before starting the timer so initial refreshes cannot supersede the test render.
    startScheduler: false,
    config: testConfig({ dataDir, ...configOverrides }),
    store: new TidbytrStore(":memory:"),
    weatherProvider: new FakeWeatherProvider({
      alerts: [],
      forecast: { temperature: 72, shortForecast: "Partly Cloudy", windSpeed: "6 mph", high: 74, low: 52 },
    }),
    sportsProvider: new FakeSportsProvider({
      games: [{ id: "kc-live", team: "KC", opponent: "DEN", startsAt: "2026-06-28T18:00:00.000Z", status: "live", teamScore: 14, opponentScore: 10 }],
    }),
    publisher: new LocalDisplayPublisher({ dataDir }),
    renderer,
    transport,
  });
  await app.runtime.refreshSources();
  if ("schedulerIntervalSeconds" in configOverrides) app.runtime.startScheduler();
  return Object.assign(app, { dataDir, transport });
}

async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for condition");
}

class FailingRenderer implements DisplayRenderer {
  constructor(private readonly message: string) {}

  async render(): Promise<never> {
    throw new Error(this.message);
  }
}

class FlakyRenderer extends FakeRenderer {
  private calls = 0;

  override async render(...args: Parameters<DisplayRenderer["render"]>) {
    this.calls += 1;
    if (this.calls > 1) {
      throw new Error("render timeout");
    }

    return super.render(...args);
  }
}
