import { describe, expect, it } from "vitest";
import { weatherDisplay, weatherIcon, weatherIconFrames, WEATHER_PALETTE } from "../src/renderer/weather.js";

describe("weather display semantics", () => {
  it("preserves zero/negative values and handles fractional, invalid, and missing values", () => {
    expect(weatherDisplay({ temperature: 0, high: 0, low: -12 })).toMatchObject({ temp: "0F", high: "HI 0", low: "LO -12" });
    expect(weatherDisplay({ temperature: 71.6, high: NaN, low: Infinity })).toMatchObject({ temp: "72F", high: "HI --", low: "LO --" });
    expect(weatherDisplay({})).toMatchObject({ temp: "--F", high: "HI --", low: "LO --", summary: "UNAVAILABLE", iconKind: "unknown" });
    expect(weatherDisplay({ temperature: 10000 }).temp).toBe("--F");
  });
  it("fits featured temperatures and the degree unit on the native grid", () => {
    const days = [{ date: "2026-06-28", high: 80 }];
    for (const temperature of [0, -12, 102, -999, undefined]) {
      const { featured } = weatherDisplay({ temperature, days });
      expect(featured?.x).toBeGreaterThanOrEqual(25);
      expect(featured!.x + featured!.rows[0]!.length).toBeLessThanOrEqual(63);
      expect(featured!.y + featured!.rows.length).toBeLessThanOrEqual(24);
      expect(featured!.rows[0]!.endsWith(".t.")).toBe(true);
      expect(featured!.rows[5]!.endsWith("ttt")).toBe(true);
    }
  });
  it.each([
    ["Sunny", true, "sun"], ["Clear", false, "moon"], ["Mostly Clear", false, "partly-night"],
    ["Partly Cloudy", true, "partly"], ["Mostly Cloudy", true, "cloud"], ["Chance Rain Showers", true, "rain"],
    ["Snow Showers", true, "snow"], ["Freezing Rain", true, "ice"], ["Rain And Snow", true, "mix"],
    ["Patchy Fog", true, "fog"], ["Windy", true, "wind"], ["Thunderstorms Likely And Breezy", true, "storm"],
    ["Unrecognized Condition", true, "unknown"],
  ] as const)("selects meaningful artwork for %s", (shortForecast, isDaytime, iconKind) => {
    const display = weatherDisplay({ shortForecast, isDaytime });
    expect(display.iconKind).toBe(iconKind);
    expect(display.summary.length).toBeLessThanOrEqual(13);
    expect(display.icon).toHaveLength(16);
    for (const row of display.icon) {
      expect(row.length).toBe(16);
      expect([...row].every((pixel) => pixel === "." || pixel in WEATHER_PALETTE)).toBe(true);
    }
  });
  it("keeps all animation frames on the grid and missing-data artwork static", () => {
    for (const kind of ["sun", "moon", "partly", "partly-night", "cloud", "rain", "snow", "storm", "fog", "wind", "ice", "mix"] as const) {
      const frames = weatherIconFrames(kind);
      expect(frames).toHaveLength(16);
      expect(frames).toEqual(weatherIconFrames(kind));
      expect(new Set(frames.map((rows) => rows.join(""))).size).toBeGreaterThan(1);
      for (const rows of frames) {
        expect(rows).toHaveLength(16);
        for (const row of rows) {
          expect(row.length).toBe(16);
          expect([...row].every((pixel) => pixel === "." || pixel in WEATHER_PALETTE)).toBe(true);
        }
      }
    }
    expect(weatherIconFrames("unknown")).toHaveLength(1);
  });
  it.each([
    ["Clear", false, "moon"], ["Mostly clear", false, "partly-night"],
    ["Cloudy", true, "cloud"], ["Windy", true, "wind"], ["Unrecognized", true, "unknown"],
  ] as const)("keeps the compact %s handoff inside the forecast column", (shortForecast, isDaytime, kind) => {
    const { iconKind, transition } = weatherDisplay({
      shortForecast, isDaytime, days: [{ date: "invalid" }, { date: "2026-06-28", shortForecast }],
    });
    expect(iconKind).toBe(kind);
    const handoff = transition.find(({ kind }) => kind === "handoff");
    expect(handoff?.kind).toBe("handoff");
    if (handoff?.kind !== "handoff") throw new Error("No current-to-forecast handoff");
    expect(handoff.x).toBeGreaterThan(0);
    expect(handoff.x + handoff.icon[0]!.length).toBeLessThan(64);
    expect(handoff.icon.some((row) => /[^.]/.test(row))).toBe(true);
  });

  it("keeps rain falling straight down below the cloud in both sprite sizes", () => {
    const shortForecast = "Rain Showers";
    const display = weatherDisplay({ shortForecast, days: [{ date: "2026-06-28", shortForecast }] });
    const views = [
      { frames: display.iconFrames, cloudBottom: 9, firstDropX: 4 },
      { frames: display.days[0]!.iconFrames, cloudBottom: 4, firstDropX: 3 },
    ];
    for (const { frames, cloudBottom, firstDropX } of views) {
      expect(new Set(frames.map((frame) => frame.slice(0, cloudBottom).join(""))).size).toBe(1);
      expect(frames.every((frame) => frame.slice(cloudBottom).some((row) => /[bpr]/.test(row)))).toBe(true);
      expect(frames[1]![cloudBottom + 1]![firstDropX]).toBe("b");
      expect(frames[2]![cloudBottom + 2]![firstDropX]).toBe("b");
      expect(frames[2]![cloudBottom + 1]![firstDropX]).toBe("p");
      expect(frames[8]).toEqual(frames[0]);
    }
  });
  it("flashes the storm bolt twice and lights the cloud base in both sprite sizes", () => {
    const shortForecast = "Thunderstorms";
    const display = weatherDisplay({ shortForecast, days: [{ date: "2026-06-28", shortForecast }] });
    const views = [
      { frames: display.iconFrames, cloudBottom: 9 },
      { frames: display.days[0]!.iconFrames, cloudBottom: 4 },
    ];
    for (const { frames, cloudBottom } of views) {
      const flashes = frames.flatMap((frame, index) => /[ts]/.test(frame.slice(cloudBottom).join("")) ? [index] : []);
      expect(flashes).toEqual([1, 3]);
      expect(frames[1]![cloudBottom - 1]).toContain("oso");
      expect(frames[3]![cloudBottom - 1]).toContain("oso");
      expect(frames[2]![cloudBottom - 1]).toBe(frames[0]![cloudBottom - 1]);
      expect(new Set(frames.map((frame) => frame.slice(0, cloudBottom - 1).join(""))).size).toBe(1);
    }
  });
  it.each(["Sunny", "Partly Cloudy"])("blinks two groups of current-condition ray tips for %s", (shortForecast) => {
    const { iconFrames } = weatherDisplay({ shortForecast });
    const pixels = iconFrames.map((frame) => frame.join(""));
    const full = pixels[0]!;
    const first = pixels[4]!;
    const second = pixels[12]!;
    expect(pixels.slice(0, 4)).toEqual(Array(4).fill(full));
    expect(pixels.slice(4, 8)).toEqual(Array(4).fill(first));
    expect(pixels.slice(8, 12)).toEqual(Array(4).fill(full));
    expect(pixels.slice(12)).toEqual(Array(4).fill(second));

    const omitted = (frame: string) => new Set([...full].flatMap((pixel, index) => {
      if (frame[index] === pixel) return [];
      expect(pixel).toBe("s");
      expect(frame[index]).toBe(".");
      return [index];
    }));
    const firstTips = omitted(first);
    const secondTips = omitted(second);
    expect(firstTips.size).toBeGreaterThan(0);
    expect(secondTips.size).toBeGreaterThan(0);
    expect([...firstTips].every((index) => !secondTips.has(index))).toBe(true);
  });
  it("blinks all four forecast sun diagonals together while keeping its straight rays visible", () => {
    const { days } = weatherDisplay({ days: [{ date: "2026-06-28", shortForecast: "Sunny" }] });
    const frames = days[0]!.iconFrames;
    expect(frames).toHaveLength(16);
    for (const [phase, frame] of frames.entries()) {
      const diagonal = phase % 8 < 4 ? "s" : ".";
      expect([frame[1]![3], frame[1]![9], frame[7]![3], frame[7]![9]]).toEqual(Array(4).fill(diagonal));
      expect([frame[0]![6], frame[4]![2], frame[4]![10], frame[8]![6]]).toEqual(["s", "s", "s", "s"]);
    }
  });
  it("syncs the partly sunny diagonal rays with sunny icons in other forecast columns", () => {
    const { days } = weatherDisplay({ days: [
      { date: "2026-06-28", shortForecast: "Sunny" },
      { date: "2026-06-29", shortForecast: "Partly Sunny" },
      { date: "2026-06-30", shortForecast: "Sunny" },
    ] });
    const frames = days[1]!.iconFrames;
    const lit = frames[0]!;
    const rays = new Set(["1,1", "5,1", "1,5"]);
    const dim = lit.map((row, y) => [...row].map((pixel, x) => rays.has(`${x},${y}`) ? "." : pixel).join(""));
    for (const [x, y] of [[1, 1], [5, 1], [1, 5]] as const) expect(lit[y]![x]).toBe("s");
    for (const [phase, frame] of frames.entries()) {
      expect(frame).toEqual(days[0]!.iconFrames[phase]![1]![3] === "s" ? lit : dim);
      expect(days[2]!.iconFrames[phase]).toEqual(days[0]!.iconFrames[phase]);
    }
  });
  it("preserves uncertainty in concise labels and differentiates day/night and precipitation", () => {
    expect(weatherDisplay({ shortForecast: "Slight Chance Thunderstorms" }).summary).toBe("STORM CHANCE");
    expect(weatherDisplay({ shortForecast: "Slight Chance Snow Showers" }).summary).toBe("SNOW CHANCE");
    expect(weatherIcon("sun")).not.toEqual(weatherIcon("rain"));
    expect(weatherIcon("partly")).not.toEqual(weatherIcon("partly-night"));
  });
});
