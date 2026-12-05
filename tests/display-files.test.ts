import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clockPanel } from "../src/core/panels.js";
import { LocalDisplayPublisher, validateDisplayFrame } from "../src/core/publisher.js";
import { COLORS, PixelCanvas } from "../src/renderer/canvas.js";
import { SharpRenderer } from "../src/renderer/renderer.js";
import { renderScoreboard } from "../src/renderer/scoreboard.js";
import { SportsLogoCache, sportsLogos, SPORTS_LOGO_SIZE } from "../src/renderer/sports-logos.js";
import { testConfig } from "./helpers/fakes.js";

const now = new Date("2026-06-28T12:07:00Z");
const logoURL = (id: number) => `https://a.espncdn.com/i/teamlogos/nfl/${id}.png`;
const oneLogo = logoURL(1);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("local display frames", () => {
  it("replaces the current image atomically and leaves no partial image after a failed replacement", async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "tidbytr-display-"));
    const output = new LocalDisplayPublisher({ dataDir });
    try {
      const renderer = new SharpRenderer();
      const panel = clockPanel(now.toISOString(), "UTC");
      const first = await renderer.render(panel, now, testConfig());
      const second = await renderer.render(panel, new Date(now.getTime() + 60_000), testConfig());
      await expect(output.readCurrentFrame()).resolves.toBeNull();
      await expect(output.publish(first)).resolves.toMatchObject({ ok: true, framePath: output.currentFramePath });
      await expect(output.readCurrentFrame()).resolves.toEqual(first.webp);

      vi.spyOn(fs, "rename").mockRejectedValueOnce(new Error("Disk failure"));
      await expect(output.publish(second)).rejects.toThrow("Disk failure");
      await expect(output.readCurrentFrame()).resolves.toEqual(first.webp);
      expect(await fs.readdir(output.displayDir)).toEqual(["current.webp"]);

      await output.publish(second);
      await expect(output.readCurrentFrame()).resolves.toEqual(second.webp);
      vi.spyOn(fs, "readFile").mockRejectedValueOnce(Object.assign(new Error("Read denied"), { code: "EACCES" }));
      await expect(output.readCurrentFrame()).rejects.toThrow("Read denied");
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });

  it("rejects oversized, wrong-format, and wrong-height images", async () => {
    const panel = clockPanel(now.toISOString(), "UTC");
    const frame = await new SharpRenderer().render(panel, now, testConfig());
    await expect(validateDisplayFrame({ ...frame, webp: Buffer.alloc(512 * 1024 + 1) })).rejects.toThrow("512 KiB");
    const png = await sharp(frame.webp).png().toBuffer();
    await expect(validateDisplayFrame({ ...frame, webp: png })).rejects.toThrow("64x32 WebP");
    const wrongHeight = await sharp(frame.webp).resize(64, 16).webp().toBuffer();
    await expect(validateDisplayFrame({ ...frame, webp: wrongHeight })).rejects.toThrow("64x32 WebP");
  });
});

describe("sports display artwork", () => {
  it("draws cached logo pixels, preserves transparency, and uses team color for the fallback stripe", () => {
    const pixels = Buffer.alloc(SPORTS_LOGO_SIZE ** 2 * 4);
    pixels.set([200, 150, 100, 128], 4);
    vi.spyOn(sportsLogos, "get").mockImplementation((url) => url === oneLogo ? pixels : undefined);
    const canvas = new PixelCanvas();
    renderScoreboard(canvas, {
      id: "game", status: "live", startsAt: now.toISOString(), team: "CITY", opponent: "AWAY",
      teamScore: 12345, opponentScore: 0, period: "A VERY LONG STATUS THAT NEEDS TRIMMING",
      teamArtwork: { color: "000000", logo: oneLogo }, opponentArtwork: { color: "ff0000" },
    }, "live-score", now, "UTC");
    const frame = canvas.raw();
    const at = (x: number, y: number) => [...frame.subarray((y * 64 + x) * 4, (y * 64 + x + 1) * 4)];
    expect(at(3, 0)).toEqual(COLORS.black);
    expect(at(4, 0)).toEqual([100, 75, 50, 255]);
    expect(at(3, 14)).toEqual([255, 80, 80, 255]);
    expect(at(0, 24)).toEqual([39, 48, 62, 255]);
  });

  it("rejects untrusted logo URLs without fetching anything", () => {
    const fetchLogo = vi.fn<typeof fetch>();
    const cache = new SportsLogoCache(fetchLogo);
    for (const url of [
      undefined, "not a URL", "http://a.espncdn.com/i/teamlogos/nfl/1.png",
      "https://example.com/i/teamlogos/nfl/1.png", "https://a.espncdn.com/login",
    ]) expect(cache.get(url)).toBeUndefined();
    expect(fetchLogo).not.toHaveBeenCalled();
  });

  it("bounds logo downloads and retries failures after the cache backoff", async () => {
    let clock = now.getTime();
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    const jpeg = await sharp({ create: { width: 4, height: 4, channels: 3, background: "red" } }).jpeg().toBuffer();
    const valid = await sharp({ create: { width: 4, height: 4, channels: 4, background: "green" } }).webp().toBuffer();
    const badResponses = [
      new Response(null, { status: 404 }),
      new Response(new Uint8Array(512 * 1024 + 1)),
      new Response(new Uint8Array(jpeg)),
    ];
    const fetchLogo = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(badResponses[0]!)
      .mockResolvedValueOnce(badResponses[1]!)
      .mockResolvedValueOnce(badResponses[2]!)
      .mockResolvedValueOnce(new Response(new Uint8Array(valid)));
    const cache = new SportsLogoCache(fetchLogo);
    for (let index = 0; index <= badResponses.length; index++) {
      await vi.waitFor(() => {
        clock += 5 * 60_000 + 1;
        cache.get(oneLogo);
        expect(fetchLogo).toHaveBeenCalledTimes(index + 1);
      });
      expect(cache.get(oneLogo)).toBeUndefined();
      expect(fetchLogo).toHaveBeenCalledTimes(index + 1);
    }
    await vi.waitFor(() => expect(cache.get(oneLogo)).toHaveLength(SPORTS_LOGO_SIZE ** 2 * 4));
    expect(fetchLogo).toHaveBeenCalledTimes(4);
  });

  it("caps simultaneous logo loads and evicts a finished entry when there is room", async () => {
    let first!: (value: Response) => void;
    const fetchLogo = vi.fn<typeof fetch>().mockImplementation(() => new Promise(() => {}));
    fetchLogo.mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }));
    const cache = new SportsLogoCache(fetchLogo);
    for (let index = 0; index < 128; index++) cache.get(logoURL(index));
    cache.get(logoURL(128));
    expect(fetchLogo).toHaveBeenCalledTimes(128);
    first(new Response(null, { status: 404 }));
    await vi.waitFor(() => {
      cache.get(logoURL(128));
      expect(fetchLogo).toHaveBeenCalledTimes(129);
    });
  });
});
