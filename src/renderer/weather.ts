import { WEATHER_FORECAST_SECONDS, WEATHER_OVERVIEW_SECONDS, type ForecastDay, type WeatherObservation } from "../core/panels.js";
import { glyphFor } from "./pixelFont.js";

/** Native weather art shared by Pixlet and Sharp. */
export const WEATHER_PALETTE: Record<string, string> = {
  s: "#FFD15C", o: "#EFA43B", w: "#E4EDF5", c: "#A6BBD0",
  d: "#708CA8", b: "#65BFFF", m: "#D7E7FF",
  a: "#AE772B", r: "#37739F", n: "#384D64", t: "#F5F4ED", p: "#4D9DD8",
};
export const WEATHER_FRAME_DELAY_MS = 125;
export const WEATHER_FRAME_COUNT = 16;
const CURRENT_FRAME_COUNT = WEATHER_OVERVIEW_SECONDS * 1000 / WEATHER_FRAME_DELAY_MS;
const FORECAST_FRAME_COUNT = WEATHER_FORECAST_SECONDS * 1000 / WEATHER_FRAME_DELAY_MS;
const weekday = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" });
export interface ForecastDisplayInput {
  temperature?: number;
  shortForecast?: string;
  high?: number;
  low?: number;
  isDaytime?: boolean;
  current?: WeatherObservation;
  days?: ForecastDay[];
}
export type WeatherIcon = "sun" | "moon" | "partly" | "partly-night" | "cloud" | "rain" | "snow" | "storm" | "fog" | "wind" | "ice" | "mix" | "unknown";
export function weatherDisplay(forecast: ForecastDisplayInput) {
  const current = forecast.current;
  const { icon, label } = condition(current?.shortForecast ?? forecast.shortForecast ?? "", (current?.isDaytime ?? forecast.isDaytime) !== false);
  const frames = weatherIconFrames(icon);
  const parsedDays = (forecast.days ?? []).slice(0, 3).flatMap((day, index) => {
    const date = new Date(day.date);
    if (!Number.isFinite(date.getTime())) return [];
    const dayIcon = condition(day.shortForecast ?? "", true).icon;
    const phaseOffset = dayIcon === "sun" || dayIcon === "partly" ? 0 : index * 5;
    const iconFrames = Array.from({ length: dayIcon === "unknown" ? 1 : WEATHER_FRAME_COUNT }, (_, phase) =>
      forecastIcon(dayIcon, (phase + phaseOffset) % WEATHER_FRAME_COUNT));
    return [{ name: weekday.format(date).toUpperCase(), high: temperature(day.high), low: temperature(day.low), iconFrames }];
  });
  const days = parsedDays.map((day, index) => {
    const center = forecastCenter(index, parsedDays.length);
    const labels = [
      centeredLabel(day.name, center, 2, "t"),
      centeredLabel(day.high, center, 19, "s"),
      centeredLabel(day.low, center, 25, "b"),
    ];
    return {
      ...day,
      labels,
      iconX: centeredIconX(day.iconFrames, center),
      dividerX: index ? Math.floor(index * 64 / parsedDays.length) : null,
    };
  });
  const digits = temperature(current?.temperature ?? forecast.temperature);
  const featured = days.length > 0 ? featuredTemperature(digits) : undefined;
  const transition = featured ? weatherTransition(icon, frames, forecastCenter(0, days.length)) : [];
  return {
    temp: `${digits}F`, high: `HI ${temperature(forecast.high)}`,
    low: `LO ${temperature(forecast.low)}`, summary: label, iconKind: icon, icon: frames[0]!,
    badge: current ? "NOW" : days.length ? "FCST" : "", days, iconFrames: frames, featured, transition,
    currentFrameCount: days.length ? CURRENT_FRAME_COUNT : frames.length,
    forecastFrameCount: days.length ? FORECAST_FRAME_COUNT : 0,
    animationDelayMs: WEATHER_FRAME_DELAY_MS, palette: WEATHER_PALETTE,
  };
}
type WeatherTransitionFrame =
  | { kind: "outgoing"; icon: string[]; x: number; y: number; text: string }
  | { kind: "incoming"; phase: number; columns: number }
  | { kind: "handoff"; icon: string[]; x: number; y: number };

function forecastCenter(index: number, count: number): number {
  return (index + 0.5) * 64 / count - 0.5;
}

function centeredLabel(value: string, center: number, y: number, color: string) {
  const glyphs = [...value].map(glyphFor);
  const rows = Array.from({ length: 5 }, (_, index) => glyphs.map((glyph) =>
    glyph[index]!.replaceAll("1", color).replaceAll("0", ".")).join("."));
  return { rows, x: Math.round(center - (rows[0]!.length - 1) / 2), y };
}

// Use a single alignment for the whole cycle so individual drops and rays do not shift the icon.
function centeredIconX(frames: string[][], center: number): number {
  let left = Infinity;
  let right = -Infinity;
  for (const frame of frames) {
    for (const row of frame) {
      for (const [x, pixel] of [...row].entries()) {
        if (pixel === ".") continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  }
  return Math.round(center - (left + right) / 2);
}

function weatherTransition(kind: WeatherIcon, frames: string[][], center: number): WeatherTransitionFrame[] {
  const phase = CURRENT_FRAME_COUNT % WEATHER_FRAME_COUNT;
  const compact = Array.from({ length: WEATHER_FRAME_COUNT }, (_, step) => forecastIcon(kind, step));
  const destination = centeredIconX(compact, center);
  const shift = Math.round((center - 11.5) / 3);
  return [
    { kind: "outgoing", icon: frames[CURRENT_FRAME_COUNT % frames.length]!, x: 4 + shift, y: 6, text: "#91A0AD" },
    { kind: "outgoing", icon: compact[(phase + 1) % WEATHER_FRAME_COUNT]!, x: destination - shift, y: 8, text: "#4F5E6B" },
    { kind: "handoff", icon: compact[(phase + 2) % WEATHER_FRAME_COUNT]!, x: destination, y: 9 },
    { kind: "incoming", phase: 0, columns: 1 },
    { kind: "incoming", phase: 1, columns: 2 },
  ];
}

function featuredTemperature(digits: string) {
  const scale = digits.length < 3 ? 3 : 2;
  const width = (digits.length * 4 - 1) * scale;
  const height = 5 * scale;
  const unitX = width + 2;
  const pixels = Array.from({ length: height }, () => Array<string>(unitX + 3).fill("."));
  const stamp = iconStamper(pixels);
  for (const [index, digit] of [...digits].entries()) {
    const glyph = glyphFor(digit).flatMap((row) => {
      const scaled = [...row].map((pixel) => (pixel === "1" ? "t" : ".").repeat(scale)).join("");
      return Array<string>(scale).fill(scaled);
    });
    stamp(glyph, index * 4 * scale, 0);
  }
  stamp([".t.", "t.t", ".t."], unitX, 0);
  stamp(glyphFor("F").map((row) => row.replaceAll("1", "t").replaceAll("0", ".")), unitX, 5);
  return { rows: pixels.map((row) => row.join("")), x: 25 + Math.floor((38 - unitX - 3) / 2), y: 7 + Math.floor((17 - height) / 2) };
}

function temperature(value: number | undefined): string {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 999 ? String(Math.round(value)) : "--";
}
function condition(summary: string, day: boolean): { icon: WeatherIcon; label: string } {
  const text = summary.toLowerCase();
  if (/thunder|t-storm/.test(text)) return { icon: "storm", label: /chance|slight/.test(text) ? "STORM CHANCE" : "T-STORMS" };
  if (/wintry|rain.*snow|snow.*rain|sleet/.test(text)) return { icon: "mix", label: "WINTRY MIX" };
  if (/freezing|ice/.test(text)) return { icon: "ice", label: "ICE" };
  if (/snow|flurr/.test(text)) return { icon: "snow", label: /chance|slight/.test(text) ? "SNOW CHANCE" : "SNOW" };
  if (/rain|shower|drizzle/.test(text)) return { icon: "rain", label: /chance|slight/.test(text) ? "RAIN CHANCE" : "RAIN" };
  if (/fog|mist|haze|smoke/.test(text)) return { icon: "fog", label: /smoke/.test(text) ? "SMOKE" : /haze/.test(text) ? "HAZE" : "FOG" };
  if (/partly|few clouds|mostly sunny|mostly clear/.test(text)) return { icon: day ? "partly" : "partly-night", label: /mostly sunny/.test(text) ? "MOSTLY SUNNY" : /mostly clear/.test(text) ? "MOSTLY CLEAR" : "PARTLY CLOUDY" };
  if (/cloud|overcast/.test(text)) return { icon: "cloud", label: /mostly/.test(text) ? "MOSTLY CLOUDY" : "CLOUDY" };
  if (/sunny|clear|fair/.test(text)) return { icon: day ? "sun" : "moon", label: /sunny/.test(text) && day ? "SUNNY" : "CLEAR" };
  if (/wind|breez/.test(text)) return { icon: "wind", label: "WINDY" };
  return { icon: "unknown", label: text && !/unavailable/.test(text) ? "FORECAST" : "UNAVAILABLE" };
}
export function weatherIconFrames(kind: WeatherIcon): string[][] {
  return Array.from({ length: kind === "unknown" ? 1 : WEATHER_FRAME_COUNT }, (_, phase) => weatherIcon(kind, phase));
}
/** Each character is exactly one LED; no scaling or antialiasing. */
export function weatherIcon(kind: WeatherIcon, phase = 0): string[] {
  const pixels = Array.from({ length: 16 }, () => Array<string>(16).fill("."));
  const stamp = iconStamper(pixels);
  const step = phase % WEATHER_FRAME_COUNT;
  const drift = step >= 5 && step < 13 ? 1 : 0;
  const moon = ["....mmm..", "..mmmm...", ".mmmc....", ".mmmc....", "mmmmc....", "mmmmmc...", ".mmmmmm..", "..mmmmmm.", "....mmm.."];
  const cloud = [".....cccc......", "....cwwwwc.....", "..ccwwwwwwccc..", ".cwwwwwwwwwwwc.", "cwwwwwwwwwwwwwc", "cwwwwwwwwwwwwwc", ".ddddddddddddd."];
  const flakes = (bases: number[], color: string) => {
    for (const [index, base] of bases.entries()) {
      const fall = Math.floor(((step + 5 * index) % WEATHER_FRAME_COUNT) / 2);
      const x = base + (fall >= 2 && fall < 6 ? 1 : 0);
      if (fall === 0 || fall === 7) stamp(["d"], x + 1, 8 + fall);
      else stamp(["." + color + ".", color + color + color, "." + color + "."], x, 7 + fall);
    }
  };
  if (kind === "sun") {
    stamp(sunlight(currentSun, step), 1, 1);
  } else if (kind === "partly") {
    stamp(sunlight(currentPartlySun, step), 0, 1);
    stamp([".....cccc...", "...ccwwwwc..", "..cwwwwwwwc.", ".cwwwwwwwwwc", "cwwwwwwwwwwc", ".dddddddddd."], 4, 5);
  } else if (kind === "moon") {
    stamp(moon, 3, 3);
    stamp([step < 4 ? "m" : step < 8 ? "c" : "d"], 13, 3);
    stamp([step < 8 ? "d" : step < 12 ? "c" : "m"], 12, 7);
  } else if (kind === "unknown") stamp([".cccc.", "cw..wc", "....wc", "...wc.", "..wc..", "..c...", "......", "..c..."], 5, 4);
  else if (kind === "wind") {
    stamp(["........cc..", ".......c..c.", ".cccccccccc.", "............", "cccccccc....", "........c...", "..ccccccc...", "............", ".ccccc......"], 2, 4);
    stamp(["dd"], 2 + Math.floor(step / 4), 6);
    stamp(["ww"], 4 + Math.floor((step + 8) % WEATHER_FRAME_COUNT / 4), 10);
  } else if (kind === "fog") {
    stamp(cloud, 0, 1);
    stamp([".cccccc.ccccc.", "..............", "ccc.ccccccc...", "..............", "..cccccc.ccccc"], drift, 10);
  } else {
    const partly = kind === "partly-night";
    if (partly) {
      stamp(moon, 1, 0);
      stamp([step < 8 ? "m" : "d"], 12, 3);
    }
    stamp(cloud, kind === "cloud" || partly ? drift : 0, partly ? 7 : 2);
    if (kind === "rain") rainStreaks(stamp, step, [4, 9, 13], 9, 7);
    if (kind === "snow") flakes([3, 10], "w");
    if (kind === "storm") {
      rainStreaks(stamp, step, [3, 12], 9, 7);
      lightning(stamp, step, ["...xxx", "..xxx.", ".xxx..", "...x..", "..x...", ".x...."], 4, 9);
    }
    if (kind === "ice") flakes([4, 11], "m");
    if (kind === "mix") { rainStreaks(stamp, step, [5], 9, 7); flakes([10], "w"); }
  }
  return pixels.map((row) => row.join(""));
}

function iconStamper(pixels: string[][]) {
  return (rows: string[], left: number, top: number) => {
    rows.forEach((row, y) => [...row].forEach((color, x) => {
      if (color !== "." && pixels[top + y]?.[left + x] !== undefined) pixels[top + y]![left + x] = color;
    }));
  };
}

// Keep each tail on the same path as its head, with lanes staggered through the loop.
function rainStreaks(stamp: ReturnType<typeof iconStamper>, step: number, lanes: number[], top: number, height: number): void {
  const shades = ["b", "p", "r"];
  for (const [lane, x] of lanes.entries()) {
    const head = (step + lane * 3) % 8;
    for (const [distance, shade] of shades.entries()) {
      const row = head - distance;
      if (row >= 0 && row < height) stamp([shade], x, top + row);
    }
  }
}

function lightning(stamp: ReturnType<typeof iconStamper>, step: number, bolt: string[], x: number, y: number): void {
  const shade = step === 1 ? "t" : step === 3 ? "s" : step === 4 ? "o" : "a";
  stamp(bolt.map((row) => row.replaceAll("x", shade)), x, y);
  if (step === 1 || step === 3) stamp(["oso"], x + 2, y - 1);
}

const forecastCloud = ["...ccccc....", "..cwwwwwc...", ".cwwwwwwwcc.", "cwwwwwwwwwwc", ".dddddddddd."];
const currentSun = [
  "......y......",
  ".z....s....z.",
  "..s.......s..",
  ".....sss.....",
  "....sssss....",
  "...sssssss...",
  "ys.sssssss.sy",
  "...sssssss...",
  "....sssss....",
  ".....ooo.....",
  "..s.......s..",
  ".z....s....z.",
  "......y......",
];
const currentPartlySun = [
  ".....y.....",
  ".z...s...z.",
  "..s.....s..",
  "....sss....",
  "...sssss...",
  "..sssssss..",
  "ys.ssssss..",
  "..sssssss..",
  "...sssss...",
  "....ooo....",
];
const forecastSun = [
  "....s....",
  ".z.....z.",
  "...sss...",
  "..sssss..",
  "s.sssss.s",
  "..sssss..",
  "...ooo...",
  ".z.....z.",
  "....s....",
];
const forecastPartlySun = [
  "...s....",
  ".z...z..",
  "..sss...",
  "s.sss...",
  "..oss...",
  ".z...z..",
];

function sunlight(rows: string[], step: number): string[] {
  // Blink the two marked groups on different beats. The unmarked rays and disc stay lit.
  const beat = Math.floor(step / 4);
  return rows.map((row) =>
    row.replaceAll("y", beat === 3 ? "." : "s").replaceAll("z", beat === 1 ? "." : "s"));
}
const forecastMoon = ["...mmm...", "..mm.....", ".mm......", ".mm......", ".mmm.....", "..mmmm...", "...mmm..."];

/** Compact weather art leaves room for the weekday and both temperatures. */
function forecastIcon(kind: WeatherIcon, step: number): string[] {
  const height = kind === "sun" ? forecastSun.length : 8;
  const pixels = Array.from({ length: height }, () => Array<string>(13).fill("."));
  const stamp = iconStamper(pixels);
  const drift = step >= 5 && step < 13 ? 1 : 0;
  const snow = (base: number, offset: number, color: string) => {
    const fall = Math.floor(((step + offset) % WEATHER_FRAME_COUNT) / 4);
    const x = base + (fall === 1 || fall === 2 ? 1 : 0);
    if (fall === 0 || fall === 3) stamp(["d"], x + 1, 4 + fall);
    else stamp(["." + color + ".", color.repeat(3)], x, 4 + fall);
  };

  const rayStep = step % (WEATHER_FRAME_COUNT / 2);
  if (kind === "sun") {
    stamp(sunlight(forecastSun, rayStep), 2, 0);
  } else if (kind === "moon") {
    stamp(forecastMoon, 2, 1);
    stamp([step < 8 ? "c" : "m"], 10, 2);
  } else if (kind === "partly") {
    stamp(sunlight(forecastPartlySun, rayStep), 0, 0);
    stamp(["...ccc...", "..cwwwcc.", ".cwwwwwwc", "cwwwwwwwc", ".ddddddd."], 3, 3);
  } else if (kind === "partly-night") {
    stamp(["..mm.", ".mm..", ".mm..", "..mmm"], 1, 0);
    stamp(["..ccc....", ".cwwwcc..", "cwwwwwwc.", ".dddddd.."], 3 + drift, 4);
  } else if (kind === "rain" || kind === "storm") {
    stamp(["....cccc....", "..ccwwwwcc..", ".cwwwwwwwwc.", "..dddddddd.."], 0, 0);
    if (kind === "storm") {
      rainStreaks(stamp, step, [2, 10], 4, 4);
      lightning(stamp, step, ["..xx", ".xx.", "..x.", ".x.."], 4, 4);
    } else {
      rainStreaks(stamp, step, [3, 7, 10], 4, 4);
    }
  } else if (kind === "cloud") {
    stamp(forecastCloud, drift, 2);
  } else if (kind === "wind") {
    stamp(["........cc..", ".......c..c.", ".cccccccccc.", "............", "..cccccc....", "............", "cccccccccc.."], 0, 0);
    stamp(["ww"], 2 + Math.floor(step / 3), 2);
  } else if (kind === "unknown") {
    stamp(["..ccc..", ".c...c.", ".....c.", "...cc..", "...c...", ".......", "...c..."], 3, 0);
  } else {
    stamp(forecastCloud, 0, 0);
    if (kind === "snow") { snow(2, 0, "w"); snow(8, 7, "w"); }
    if (kind === "fog") stamp(["..dddd.dddd", "...........", "ddd.dddd..."], drift, 5);
    if (kind === "ice") { snow(2, 0, "m"); snow(8, 7, "m"); }
    if (kind === "mix") { rainStreaks(stamp, step, [4], 5, 3); snow(8, 7, "w"); }
  }
  return pixels.map((row) => row.join(""));
}
