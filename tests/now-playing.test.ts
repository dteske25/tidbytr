import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { clockPanel } from "../src/core/panels.js";
import { validateDisplayFrame } from "../src/core/publisher.js";
import { readNowPlaying } from "../src/providers/now-playing.js";
import { PixletRenderer } from "../src/renderer/pixlet.js";
import { SharpRenderer } from "../src/renderer/renderer.js";
import { testConfig } from "./helpers/fakes.js";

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

  it("keeps the clock still and animates both sources within the bottom seven rows", async () => {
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
    expect((await new PixletRenderer().render(panel, now, config, activity)).webp).toEqual(frame.webp);

    const { data, info } = await sharp(frame.webp, { animated: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const pageBytes = 64 * 32 * 4;
    const clockBytes = 64 * 25 * 4;
    expect(info.height / 32).toBeGreaterThan(3);
    const sourceColors = new Set<string>();
    const tickerText = new Set<string>();
    for (let offset = 0; offset < data.length; offset += pageBytes) {
      expect(data.subarray(offset, offset + clockBytes)).toEqual(data.subarray(0, clockBytes));
      const sourcePixel = offset + (30 * 64 + 3) * 4;
      sourceColors.add(data.subarray(sourcePixel, sourcePixel + 3).toString("hex"));
      const textPixel = offset + (27 * 64 + 9) * 4;
      tickerText.add(data.subarray(textPixel, textPixel + 50 * 4).toString("hex"));
    }
    expect(sourceColors).toEqual(new Set(["22c55e", "38bdf8"]));
    expect(tickerText.size).toBeGreaterThan(3);
    const normal = await renderer.render(panel, now, config);
    expect((await sharp(normal.webp).metadata()).pages ?? 1).toBe(1);
  });
});
