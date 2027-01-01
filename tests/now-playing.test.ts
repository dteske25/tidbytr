import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { clockPanel } from "../src/core/panels.js";
import { validateDisplayFrame } from "../src/core/publisher.js";
import { readNowPlaying } from "../src/providers/now-playing.js";
import { PixletRenderer } from "../src/renderer/pixlet.js";
import { SharpRenderer } from "../src/renderer/renderer.js";
import { DEFAULT_SCREEN_POLICY } from "../src/core/policy.js";
import { TidbytrRuntime } from "../src/server/runtime.js";
import { TidbytrStore } from "../src/storage/store.js";
import { FakeCloudTransport, FakeSportsProvider, FakeWeatherProvider, testConfig } from "./helpers/fakes.js";

const entities = { spotifyEntity: "media_player.spotify", steamEntity: "sensor.steam_now_playing" };

describe("now playing ticker", () => {
  it("reads active playback and game details through the Supervisor proxy", async () => {
    const fetchEntity = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ state: "playing", attributes: { media_title: "Digital Love", media_artist: "Daft Punk" } }))
      .mockResolvedValueOnce(Response.json({ state: "Portal 2" }));
    await expect(readNowPlaying(entities, "token", fetchEntity)).resolves.toEqual([
      { source: "spotify", title: "Digital Love", artist: "Daft Punk" },
      { source: "steam", title: "Portal 2" },
    ]);
    expect(fetchEntity.mock.calls.map(([url]) => url)).toEqual([
      "http://supervisor/core/api/states/media_player.spotify",
      "http://supervisor/core/api/states/sensor.steam_now_playing",
    ]);
    expect(fetchEntity.mock.calls[0]?.[1]?.headers).toEqual({ Authorization: "Bearer token" });
  });

  it("clears paused and idle activity and isolates a failed source", async () => {
    const fetchEntity = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ state: "paused", attributes: { media_title: "Old song" } }))
      .mockResolvedValueOnce(Response.json({ state: "unknown" }))
      .mockRejectedValueOnce(new Error("Supervisor unavailable"))
      .mockResolvedValueOnce(Response.json({ state: "Portal 2" }));
    await expect(readNowPlaying(entities, "token", fetchEntity)).resolves.toEqual([]);
    await expect(readNowPlaying(entities, "token", fetchEntity)).resolves.toEqual([{ source: "steam", title: "Portal 2" }]);
  });

  it("skips disabled sources and filters non-song playback and failed entity responses", async () => {
    const fetchEntity = vi.fn<typeof fetch>();
    await expect(readNowPlaying(undefined, "token", fetchEntity)).resolves.toEqual([]);
    await expect(readNowPlaying(entities, "", fetchEntity)).resolves.toEqual([]);
    expect(fetchEntity).not.toHaveBeenCalled();

    fetchEntity.mockResolvedValueOnce(Response.json({ state: "playing", attributes: {
      media_title: "A podcast episode", media_content_type: "podcast",
    } }));
    await expect(readNowPlaying({ ...entities, steamEntity: "" }, "token", fetchEntity)).resolves.toEqual([]);
    expect(fetchEntity).toHaveBeenCalledOnce();
    fetchEntity.mockResolvedValueOnce(Response.json({}, { status: 404 }));
    await expect(readNowPlaying({ ...entities, spotifyEntity: "" }, "token", fetchEntity)).resolves.toEqual([]);
    expect(fetchEntity).toHaveBeenCalledTimes(2);
  });

  it("FEED-01.4 refreshes a visible clock when one source changes and leaves a different screen selected", async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), "tidbytr-now-playing-"));
    const config = testConfig({ dataDir, timezone: "UTC", nowPlaying: entities, screenPolicy: DEFAULT_SCREEN_POLICY });
    const store = new TidbytrStore(":memory:");
    const transport = new FakeCloudTransport();
    const renderer = new SharpRenderer();
    const render = vi.spyOn(renderer, "render");
    const runtime = new TidbytrRuntime({
      config, store, transport, renderer,
      weatherProvider: new FakeWeatherProvider({ forecast: { temperature: 72, shortForecast: "Sunny" }, alerts: [] }),
      sportsProvider: new FakeSportsProvider({ games: [] }),
    });
    const now = new Date("2026-06-28T12:07:00Z");
    let spotifyState = "playing";
    let song = "Digital Love";
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(now);
    vi.stubEnv("SUPERVISOR_TOKEN", "token");
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url) => String(url).endsWith(entities.spotifyEntity)
      ? Response.json({ state: spotifyState, attributes: { media_title: song } })
      : Response.json({ state: "Portal 2" })));
    try {
      runtime.startScheduler();
      await vi.waitFor(() => expect(store.getPublishedFrame()?.panel.kind).toBe("clock"));
      const initialState = store.getSchedulerState(null);
      const initialRenderTime = store.getPublishedFrame()?.renderedAt;
      expect(render.mock.lastCall?.[3]).toEqual([
        { source: "spotify", title: song, artist: "" },
        { source: "steam", title: "Portal 2" },
      ]);

      spotifyState = "paused";
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.waitFor(() => expect(store.getPublishedFrame()?.renderedAt).not.toBe(initialRenderTime));
      expect(store.getSchedulerState(null)).toEqual(initialState);
      expect(render.mock.lastCall?.[3]).toEqual([{ source: "steam", title: "Portal 2" }]);
      expect(transport.calls.at(-1)?.options.background).toBe(true);

      const pushes = transport.calls.length;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(transport.calls).toHaveLength(pushes);

      await runtime.publish("forecast");
      const forecastPushes = transport.calls.length;
      expect(store.getPublishedFrame()?.panel.kind).toBe("forecast");
      spotifyState = "playing";
      song = "Aerodynamic";
      await vi.advanceTimersByTimeAsync(5_000);
      expect(transport.calls).toHaveLength(forecastPushes);
      expect(store.getPublishedFrame()?.panel.kind).toBe("forecast");
      await runtime.publish("clock");
      expect(render.mock.lastCall?.[3]).toEqual([
        { source: "spotify", title: song, artist: "" },
        { source: "steam", title: "Portal 2" },
      ]);
    } finally {
      await runtime.close();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      vi.useRealTimers();
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it("retries a failed ticker push and yields when the clock slot has expired", async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), "tidbytr-now-playing-"));
    const config = testConfig({ dataDir, timezone: "UTC", nowPlaying: entities, screenPolicy: DEFAULT_SCREEN_POLICY });
    const store = new TidbytrStore(":memory:");
    const transport = new FakeCloudTransport();
    const runtime = new TidbytrRuntime({
      config, store, transport, renderer: new SharpRenderer(),
      weatherProvider: new FakeWeatherProvider({ forecast: { temperature: 72, shortForecast: "Sunny" }, alerts: [] }),
      sportsProvider: new FakeSportsProvider({ games: [] }),
    });
    const now = new Date("2026-06-28T12:07:00Z");
    let song = "Digital Love";
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(now);
    vi.stubEnv("SUPERVISOR_TOKEN", "token");
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url) => String(url).endsWith(entities.spotifyEntity)
      ? Response.json({ state: "playing", attributes: { media_title: song } })
      : Response.json({ state: "unknown" })));
    try {
      runtime.startScheduler();
      await vi.waitFor(() => expect(store.getPublishedFrame()?.panel.kind).toBe("clock"));
      const initial = store.getPublishedFrame();
      vi.spyOn(transport, "push").mockRejectedValueOnce(new Error("Cloud offline"));
      song = "Aerodynamic";
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.waitFor(() => expect(store.getDecisions().some(({ reason }) => reason === "Cloud offline")).toBe(true));
      expect(store.getPublishedFrame()).toEqual(initial);
      await vi.advanceTimersByTimeAsync(5_000);
      await vi.waitFor(() => expect(store.getDecisions()[0]?.reason).toBe("Now-playing ticker updated"));
      expect(store.getPublishedFrame()?.renderedAt).not.toBe(initial?.renderedAt);

      const schedulerState = store.getSchedulerState(null);
      store.setSchedulerState({ ...schedulerState, showing: {
        ...schedulerState.showing!, startedAt: new Date(Date.now() - 30_000).toISOString(),
      } });
      const pushes = transport.calls.length;
      song = "One More Time";
      await vi.advanceTimersByTimeAsync(5_000);
      expect(transport.calls).toHaveLength(pushes);
      expect(store.getPublishedFrame()?.panel.kind).toBe("clock");
      expect((await runtime.getStatus()).scheduler.nextPanel?.kind).toBe("forecast");
    } finally {
      await runtime.close();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      vi.useRealTimers();
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it("keeps the time and divider and animates both sources in the date row", async () => {
    const now = new Date("2026-06-28T12:07:00Z");
    const config = testConfig({ timezone: "UTC" });
    const panel = clockPanel(now.toISOString(), config.timezone);
    const renderer = new SharpRenderer();
    const activity = [
      { source: "spotify", title: "Harder Better Faster Stronger", artist: "Daft Punk" },
      { source: "steam", title: "Stardew Valley" },
    ] as const;
    const frame = await renderer.render(panel, now, config, activity);
    await validateDisplayFrame(frame);
    const normal = await renderer.render(panel, now, config);
    const normalPixels = await sharp(normal.webp).ensureAlpha().raw().toBuffer();

    const { data, info } = await sharp(frame.webp, { animated: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const pageBytes = 64 * 32 * 4;
    const clockBytes = 64 * 24 * 4;
    expect(info.height / 32).toBeGreaterThan(3);
    const sourceColors = new Set<string>();
    const tickerText = new Set<string>();
    for (let offset = 0; offset < data.length; offset += pageBytes) {
      expect(data.subarray(offset, offset + clockBytes).equals(normalPixels.subarray(0, clockBytes))).toBe(true);
      const sourcePixel = offset + (28 * 64 + 3) * 4;
      sourceColors.add(data.subarray(sourcePixel, sourcePixel + 3).toString("hex"));
      const textPixel = offset + (25 * 64 + 9) * 4;
      tickerText.add(data.subarray(textPixel, textPixel + 50 * 4).toString("hex"));
    }
    expect(sourceColors).toEqual(new Set(["22c55e", "38bdf8"]));
    expect(tickerText.size).toBeGreaterThan(3);
    expect((await sharp(normal.webp).metadata()).pages ?? 1).toBe(1);

    const pixletClock = new URL("../docs/assets/local/pixlet-clock-pm.webp", import.meta.url);
    const pixlet = new PixletRenderer({ runner: { run: async (_command, args) => copyFile(pixletClock, args[2]!) } });
    const pixletFrame = await pixlet.render(panel, now, config, activity);
    await validateDisplayFrame(pixletFrame);
    const pixletPixels = await sharp(pixletClock.pathname).ensureAlpha().raw().toBuffer();
    const animatedPixels = await sharp(pixletFrame.webp, { animated: true }).ensureAlpha().raw().toBuffer();
    for (let offset = 0; offset < animatedPixels.length; offset += pageBytes) {
      expect(animatedPixels.subarray(offset, offset + clockBytes).equals(pixletPixels.subarray(0, clockBytes))).toBe(true);
    }
  });
});
