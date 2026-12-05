import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configFilePath, loadRuntimeConfig, normalizeOptions, sanitizeConfig, writeRuntimeOptions } from "../src/core/config.js";
import { buildApp } from "../src/server/app.js";
import { FakeCloudTransport, FakeRenderer, testConfig } from "./helpers/fakes.js";

let directory: string;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "tidbytr-configuration-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("runtime configuration", () => {
  it("loads built-in defaults when no configuration exists", () => {
    vi.spyOn(process, "cwd").mockReturnValue(directory);
    vi.stubEnv("TZ", undefined);
    const config = loadRuntimeConfig();
    expect(config).toMatchObject({
      dataDir: path.join(directory, ".tidbytr"), host: "0.0.0.0", port: 8787,
      timezone: "America/Chicago", favoriteTeams: [], starfieldEnabled: true,
    });
    expect(sanitizeConfig(config)).toMatchObject({ apiTokenConfigured: false });
  });

  it("loads a private options file and gives populated environment settings precedence", () => {
    const dataDir = path.join(directory, "data");
    writeRuntimeOptions(dataDir, normalizeOptions({
      tidbytApiToken: "stored-token", tidbytDeviceId: "stored-device", timezone: "UTC",
      favoriteTeams: ["KC"], quietHours: { start: "22:00", end: "06:00" },
    }));
    writeRuntimeOptions(dataDir, normalizeOptions({
      ...loadOptions(), favoriteTeams: " KC, , DEN ",
    }));
    function loadOptions() {
      const contents = fs.readFileSync(configFilePath(dataDir), "utf8");
      return JSON.parse(contents);
    }
    expect(fs.statSync(configFilePath(dataDir)).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(dataDir)).toEqual(["config.json"]);
    expect(loadOptions().favoriteTeams).toEqual(["KC", "DEN"]);

    vi.stubEnv("TZ", undefined);
    vi.stubEnv("TIDBYTR_DATA_DIR", directory);
    vi.stubEnv("TIDBYTR_CONFIG_PATH", configFilePath(dataDir));
    vi.stubEnv("TIDBYTR_API_TOKEN", "replacement-token");
    vi.stubEnv("TIDBYTR_DEVICE_ID", "");
    vi.stubEnv("TIDBYTR_INSTALLATION_ID", "newinstall");
    vi.stubEnv("TIDBYTR_CHILDREN", '[{"name":"Sample","birthDate":"2026-01-02"}]');
    vi.stubEnv("TIDBYTR_BABY_BIRTH_DATE", "2026-01-02");
    vi.stubEnv("TIDBYTR_BABY_NAME", "Legacy");
    vi.stubEnv("TIDBYTR_STARFIELD_ENABLED", "false");
    vi.stubEnv("TIDBYTR_TIMEZONE", "America/New_York");
    vi.stubEnv("TIDBYTR_LATITUDE", "41");
    vi.stubEnv("TIDBYTR_LONGITUDE", "-96");
    vi.stubEnv("TIDBYTR_NWS_CONTACT", "sample@example.com");
    vi.stubEnv("TIDBYTR_FAVORITE_TEAMS", "  KC,, SEA ");
    vi.stubEnv("TIDBYTR_HOST", "127.0.0.1");
    vi.stubEnv("TIDBYTR_PORT", "8080");

    const config = loadRuntimeConfig();
    expect(config).toMatchObject({
      tidbytApiToken: "replacement-token", tidbytDeviceId: "stored-device", installationId: "newinstall",
      timezone: "America/New_York", latitude: 41, longitude: -96, nwsContact: "sample@example.com",
      children: [{ name: "Sample", birthDate: "2026-01-02", style: "neutral" }],
      babyBirthDate: "2026-01-02", babyName: "Legacy", starfieldEnabled: false,
      favoriteTeams: ["KC", "SEA"], quietHours: { start: "22:00", end: "06:00" },
      dataDir: directory, host: "127.0.0.1", port: 8080,
    });
    expect(sanitizeConfig(config)).not.toHaveProperty("tidbytApiToken");
    vi.stubEnv("TZ", "UTC");
    vi.stubEnv("TIDBYTR_STARFIELD_ENABLED", "true");
    expect(loadRuntimeConfig()).toMatchObject({ timezone: "UTC", starfieldEnabled: true });
  });

  it.each([
    [{ timezone: "Not/AZone" }, /timezone/],
    [{ nowPlaying: { spotifyEntity: "sensor.music" } }, /media_player/],
    [{ nowPlaying: { steamEntity: "media_player.steam" } }, /sensor entity/],
    [{ screenPolicy: { clockSeconds: 20, screenSeconds: 20 } }, /Clock duration/],
    [{ latitude: 91 }, /latitude/],
    [{ quietHours: { start: "24:00", end: "06:00" } }, /HH:mm/],
  ])("rejects invalid configuration %j", (options, error) => {
    expect(() => normalizeOptions(options)).toThrow(error);
  });

  it("persists ticker settings through the configuration API and a runtime restart", async () => {
    const config = testConfig({ dataDir: directory, logLevel: "error" });
    const nowPlaying = { spotifyEntity: "media_player.music", steamEntity: "sensor.game" };
    const build = () => buildApp({ config, startScheduler: false, transport: new FakeCloudTransport(), renderer: new FakeRenderer() });
    const app = await build();
    try {
      const saved = await app.inject({ method: "PUT", url: "/api/config", payload: { nowPlaying } });
      expect(saved.statusCode).toBe(200);
      expect(saved.json().nowPlaying).toEqual(nowPlaying);
      expect(saved.json()).not.toHaveProperty("tidbytApiToken");
    } finally {
      await app.close();
    }
    const restarted = await build();
    try {
      expect((await restarted.inject("/api/config")).json().nowPlaying).toEqual(nowPlaying);
      const cleared = await restarted.inject({ method: "PUT", url: "/api/config", payload: { nowPlaying: { spotifyEntity: "", steamEntity: "" } } });
      expect(cleared.json().nowPlaying).toEqual({ spotifyEntity: "", steamEntity: "" });
    } finally {
      await restarted.close();
    }
  });
});

describe("Home Assistant options entry point", () => {
  async function convert(input?: Record<string, unknown>) {
    const inputPath = path.join(directory, "options.json");
    const outputPath = path.join(directory, "config.json");
    if (input) fs.writeFileSync(inputPath, JSON.stringify(input));
    const argv = process.argv;
    try {
      process.argv = ["node", "ha-options", inputPath, outputPath];
      await import("../src/server/ha-options.js");
    } finally {
      process.argv = argv;
    }
    expect(fs.statSync(outputPath).mode & 0o777).toBe(0o600);
    return JSON.parse(fs.readFileSync(outputPath, "utf8"));
  }

  it("translates Supervisor fields, child profiles, and quiet hours into app options", async () => {
    const options = await convert({
      tidbyt_api_token: "token", tidbyt_device_id: "device", installation_id: "home",
      timezone: "UTC", latitude: 41, longitude: -96, nws_contact: "sample@example.com",
      favorite_teams: ["KC"], children: [{ id: "sample", name: "Sample", birth_date: "2026-01-02", style: "girl" }],
      starfield_enabled: false, schedule_mode: "priority", clock_seconds: 45, screen_seconds: 20,
      log_level: "warn", scheduler_interval_seconds: 30, refresh_interval_seconds: 300,
      quiet_hours_start: "22:00", quiet_hours_end: "05:00",
    });
    expect(options).toMatchObject({
      tidbytApiToken: "token", tidbytDeviceId: "device", installationId: "home",
      timezone: "UTC", latitude: 41, longitude: -96, nwsContact: "sample@example.com",
      favoriteTeams: ["KC"], children: [{ id: "sample", name: "Sample", birthDate: "2026-01-02", style: "girl" }],
      starfieldEnabled: false, screenPolicy: { mode: "priority", clockSeconds: 45, screenSeconds: 20 },
      logLevel: "warn", schedulerIntervalSeconds: 30, refreshIntervalSeconds: 300,
      quietHours: { start: "22:00", end: "05:00" },
    });
  });

  it("preserves the legacy child when Supervisor added an empty children list", async () => {
    const options = await convert({ children: [], baby_birth_date: "2026-01-02", baby_name: "Legacy", quiet_hours_start: "22:00" });
    expect(options).toMatchObject({ babyBirthDate: "2026-01-02", babyName: "Legacy", quietHours: null });
    expect(options).not.toHaveProperty("children");
  });

  it("retains an explicitly empty children list without a legacy profile", async () => {
    expect(await convert({ children: [], quiet_hours_start: "", quiet_hours_end: "" })).toMatchObject({ children: [], quietHours: null });
  });

  it("writes default options if Supervisor has not provided an input file", async () => {
    expect(await convert()).toMatchObject({ installationId: "tidbytrmain", favoriteTeams: [], quietHours: null });
  });
});
