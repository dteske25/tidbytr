import type { ForecastDay, WeatherObservation } from "../core/panels.js";

/** Native 16x16 weather art shared by Pixlet and Sharp. */
export const WEATHER_PALETTE: Record<string, string> = {
  s: "#FFD15C", o: "#EFA43B", w: "#E4EDF5", c: "#A6BBD0",
  d: "#708CA8", b: "#65BFFF", m: "#D7E7FF",
  a: "#AE772B", r: "#37739F", n: "#384D64",
};
export const WEATHER_FRAME_DELAY_MS = 125;
export const WEATHER_FRAME_COUNT = 16;
const CURRENT_FRAME_COUNT = 4000 / WEATHER_FRAME_DELAY_MS;
const FORECAST_FRAME_COUNT = 11000 / WEATHER_FRAME_DELAY_MS;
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
  const days = (forecast.days ?? []).slice(0, 3).flatMap((day) => {
    const date = new Date(day.date);
    if (!Number.isFinite(date.getTime())) return [];
    const dayIcon = condition(day.shortForecast ?? "", true).icon;
    return [{ name: weekday.format(date).toUpperCase(), high: temperature(day.high), low: temperature(day.low), icon: dailyIcons[dayIcon] }];
  });
  return {
    temp: `${temperature(current?.temperature ?? forecast.temperature)}F`, high: `HI ${temperature(forecast.high)}`,
    low: `LO ${temperature(forecast.low)}`, summary: label, iconKind: icon, icon: frames[0]!,
    badge: current ? "NOW" : days.length ? "FCST" : "", days, iconFrames: frames,
    currentFrameCount: days.length ? CURRENT_FRAME_COUNT : frames.length,
    forecastFrameCount: days.length ? FORECAST_FRAME_COUNT : 0,
    animationDelayMs: WEATHER_FRAME_DELAY_MS, palette: WEATHER_PALETTE,
  };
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
  const stamp = (rows: string[], left: number, top: number) => {
    rows.forEach((row, y) => [...row].forEach((color, x) => {
      if (color !== "." && pixels[top + y]?.[left + x] !== undefined) pixels[top + y]![left + x] = color;
    }));
  };
  const step = phase % WEATHER_FRAME_COUNT;
  const drift = step >= 5 && step < 13 ? 1 : 0;
  const sun = ["....s....", ".s.....s.", "...sss...", "..sssss..", "s.ssoos.s", "..ssoos..", "...sss...", ".s.....s.", "....s...."];
  const ray = ["s", "s", "s", "s", "o", "o", "a", "a", "a", "a", "o", "o", "s", "s", "s", "s"];
  for (const [x, y, offset] of [[4, 0, 0], [7, 1, 2], [8, 4, 4], [7, 7, 6], [4, 8, 8], [1, 7, 10], [0, 4, 12], [1, 1, 14]] as const) {
    const row = sun[y]!;
    sun[y] = row.slice(0, x) + ray[(step + offset) % WEATHER_FRAME_COUNT] + row.slice(x + 1);
  }
  const moon = ["....mmm..", "..mmmm...", ".mmmc....", ".mmmc....", "mmmmc....", "mmmmmc...", ".mmmmmm..", "..mmmmmm.", "....mmm.."];
  const cloud = [".....cccc......", "....cwwwwc.....", "..ccwwwwwwccc..", ".cwwwwwwwwwwwc.", "cwwwwwwwwwwwwwc", "cwwwwwwwwwwwwwc", ".ddddddddddddd."];
  const rain = (bases: number[]) => {
    for (const [index, base] of bases.entries()) {
      const fall = ((step + 3 * index) % 8) - 1;
      const x = base - Math.floor(fall / 2);
      if (fall > 0) stamp(["r"], x + 1, 8 + fall);
      if (fall >= 0 && fall < 7) stamp([fall === 0 || fall === 6 ? "r" : "b"], x, 9 + fall);
    }
  };
  const flakes = (bases: number[], color: string) => {
    for (const [index, base] of bases.entries()) {
      const fall = Math.floor(((step + 5 * index) % WEATHER_FRAME_COUNT) / 2);
      const x = base + (fall >= 2 && fall < 6 ? 1 : 0);
      if (fall === 0 || fall === 7) stamp(["d"], x + 1, 8 + fall);
      else stamp(["." + color + ".", color + color + color, "." + color + "."], x, 7 + fall);
    }
  };
  if (kind === "sun" || kind === "moon") {
    stamp(kind === "sun" ? sun : moon, 3, 3);
    if (kind === "moon") {
      stamp([step < 4 ? "m" : step < 8 ? "c" : "d"], 13, 3);
      stamp([step < 8 ? "d" : step < 12 ? "c" : "m"], 12, 7);
    }
  } else if (kind === "unknown") stamp([".cccc.", "cw..wc", "....wc", "...wc.", "..wc..", "..c...", "......", "..c..."], 5, 4);
  else if (kind === "wind") {
    stamp(["........cc..", ".......c..c.", ".cccccccccc.", "............", "cccccccc....", "........c...", "..ccccccc...", "............", ".ccccc......"], 2, 4);
    stamp(["dd"], 2 + Math.floor(step / 4), 6);
    stamp(["ww"], 4 + Math.floor((step + 8) % WEATHER_FRAME_COUNT / 4), 10);
  } else if (kind === "fog") {
    stamp(cloud, 0, 1);
    stamp([".cccccc.ccccc.", "..............", "ccc.ccccccc...", "..............", "..cccccc.ccccc"], drift, 10);
  } else {
    const partly = kind === "partly" || kind === "partly-night";
    if (partly) stamp(kind === "partly" ? sun : moon, 1, 0);
    if (kind === "partly-night") stamp([step < 8 ? "m" : "d"], 12, 3);
    stamp(cloud, kind === "cloud" || partly ? drift : 0, partly ? 7 : 2);
    if (kind === "rain") rain([4, 9, 13]);
    if (kind === "snow") flakes([3, 10], "w");
    if (kind === "storm") {
      rain([13]);
      const bolt = ["...ss", "..ss.", ".sss.", "..s..", ".s..."];
      const color = step === 2 ? "s" : step === 1 || step === 3 ? "o" : "a";
      stamp(bolt.map((row) => row.replaceAll("s", color)), 3, 9);
    }
    if (kind === "ice") flakes([4, 11], "m");
    if (kind === "mix") { rain([5]); flakes([10], "w"); }
  }
  return pixels.map((row) => row.join(""));
}

const miniCloud = ["..ccc....", ".cwwwcc..", "cwwwwwwc.", ".dddddd.."];
const miniRain = [...miniCloud, "...b..b..", "..b..b..."];
const miniSnow = [...miniCloud, "..w...w..", ".www.www.", "..w...w.."];
const miniClear = ["....s....", ".s..s..s.", "..sssss..", "..ssoos..", "ssssoosss", "..sssss..", ".s..s..s.", "....s...."];
const dailyIcons: Record<WeatherIcon, string[]> = {
  sun: miniClear,
  moon: ["...mmm..", "..mm....", ".mm.....", ".mm.....", "..mmm...", "...mmm.."],
  partly: ["..s......", "s.s.s....", ".sss.....", "s.s.cc...", "...cwwcc.", "..cwwwwwc", "...ddddd."],
  "partly-night": ["..mm.....", ".mm......", ".mm......", "..mmcc...", "...cwwcc.", "..cwwwwwc", "...ddddd."],
  cloud: miniCloud,
  rain: miniRain,
  snow: miniSnow,
  storm: [...miniCloud, "...ss.b..", "..ss.b...", "...s....."],
  fog: [...miniCloud, ".........", ".dd.ddd..", "..ddd.dd."],
  wind: ["......cc.", ".....c..c", ".ccccccc.", ".........", "...ccccc.", ".........", "cccccc..."],
  ice: [...miniCloud, "..m...m..", "...m.m..."],
  mix: [...miniCloud, "..b...w..", ".b...www.", "......w.."],
  unknown: ["..cccc...", ".c....c..", ".....c...", "...cc....", "...c.....", ".........", "...c....."],
};
