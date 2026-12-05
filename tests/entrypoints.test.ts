import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import { FakeCloudTransport, FakeRenderer, FakeSportsProvider, FakeWeatherProvider, testConfig } from "./helpers/fakes.js";

let dataDir: string;

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "tidbytr-entrypoints-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await fs.rm(dataDir, { recursive: true, force: true });
});

const providers = () => ({
  weatherProvider: new FakeWeatherProvider({ forecast: null, alerts: [] }),
  sportsProvider: new FakeSportsProvider({ games: [] }),
  transport: new FakeCloudTransport(),
  renderer: new FakeRenderer(),
});

describe("HTTP entry points", () => {
  it("serves the built dashboard and SPA routes while leaving unknown API routes as JSON 404s", async () => {
    const web = path.join(dataDir, "dist", "web");
    await fs.mkdir(web, { recursive: true });
    const html = "<!doctype html><title>Tidbytr</title><div id=\"root\"></div>";
    await fs.writeFile(path.join(web, "index.html"), html);
    vi.spyOn(process, "cwd").mockReturnValue(dataDir);
    vi.stubEnv("TIDBYTR_DATA_DIR", dataDir);
    const app = await buildApp(providers());

    try {
      const home = await app.inject("/");
      expect(home.statusCode).toBe(200);
      expect(home.body).toBe(html);
      expect((await app.inject("/client-route")).body).toBe(html);
      const unknown = await app.inject("/api/unknown");
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json()).toEqual({ error: "Not found" });
      expect((await app.inject("/api/status")).json().display.configured).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("reports missing previews, invalid actions, and a superseded show", async () => {
    const app = await buildApp({ ...providers(), config: testConfig({ dataDir, logLevel: "error" }), startScheduler: false });
    try {
      expect((await app.inject("/api/display/current.webp")).statusCode).toBe(404);
      expect((await app.inject("/api/panels/missing/preview.webp")).statusCode).toBe(404);
      const post = (url: string, payload?: object) => app.inject({ method: "POST", url: "/api/actions/" + url, payload });
      expect((await post("skip")).statusCode).toBe(500);
      expect((await post("snooze", { minutes: 0 })).statusCode).toBe(400);
      expect((await post("source", { sourceId: "bad", enabled: false })).statusCode).toBe(400);
      expect((await post("source", { sourceId: "clock", enabled: false })).statusCode).toBe(500);
      expect((await post("source", { sourceId: "sports", enabled: false })).statusCode).toBe(200);
      expect((await app.inject("/api/status")).json().scheduler.disabledSources).toContain("sports");

      vi.spyOn(app.runtime, "publish").mockResolvedValueOnce({
        decision: {
          id: "superseded", decidedAt: new Date().toISOString(), selectedPanelId: "clock", selectedPanelTitle: "Clock",
          reason: "Superseded render", result: "not-shown", skipped: [],
        },
        panel: null,
      });
      const superseded = await post("push", { panelId: "clock" });
      expect(superseded.statusCode).toBe(409);
      expect(superseded.json()).toMatchObject({ error: "Show was superseded", message: "Superseded render" });
      expect((await post("push")).statusCode).toBe(200);
      expect((await post("snooze")).statusCode).toBe(200);
      expect((await post("skip")).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
