import sharp from "sharp";
import type { FrameBundle, NowPlaying, Panel, RuntimeConfig } from "../core/types.js";
import type { SportsGame, WeatherAlert } from "../core/panels.js";
import { renderScoreboard } from "./scoreboard.js";
import { clockDisplay, babyAgeDisplay } from "./local-screens.js";
import { starfieldFrames, STARFIELD_DELAY_MS } from "./starfield.js";
import { weatherDisplay, WEATHER_FRAME_COUNT, WEATHER_FRAME_DELAY_MS, type ForecastDisplayInput } from "./weather.js";
import { COLORS, PixelCanvas, type Rgba } from "./canvas.js";
import { glyphWidth } from "./pixelFont.js";
import { tickerFrames } from "./now-playing.js";
import type { DisplayRenderer } from "./types.js";

export class SharpRenderer implements DisplayRenderer {
  async render(panel: Panel, now: Date, config: RuntimeConfig, nowPlaying?: readonly NowPlaying[]): Promise<FrameBundle> {
    return renderPanel(panel, now, config.timezone, nowPlaying);
  }
}

export async function renderPanel(panel: Panel, now = new Date(), timeZone = "UTC", nowPlaying: readonly NowPlaying[] = []): Promise<FrameBundle> {
  const canvas = new PixelCanvas(COLORS.black);
  let canvases = [canvas];
  let frameDelay = WEATHER_FRAME_DELAY_MS;

  switch (panel.kind) {
    case "clock":
      renderClock(canvas, now, (panel.payload as { timezone?: string } | null)?.timezone, nowPlaying.length > 0);
      break;
    case "baby-age": {
      const baby = panel.payload as { birthDate: string; name: string; timezone: string; style?: "boy" | "girl" | "neutral" };
      renderBabyAge(canvas, babyAgeDisplay(baby.birthDate, baby.name, now, baby.timezone, baby.style));
      break;
    }
    case "starfield":
      canvases = starfieldFrames();
      frameDelay = STARFIELD_DELAY_MS;
      break;
    case "nws-alert":
      renderAlert(canvas, panel.payload as unknown as WeatherAlert);
      break;
    case "forecast": {
      const display = weatherDisplay(panel.payload as ForecastDisplayInput);
      const currentPages = display.iconFrames.map((icon) => {
        const page = new PixelCanvas(COLORS.black);
        if (display.featured) renderFeaturedWeather(page, display, icon, 4, 7);
        else renderWeatherOverview(page, display, icon);
        return page;
      });
      canvases = Array.from({ length: display.currentFrameCount }, (_, index) => currentPages[index % currentPages.length]!);
      if (display.forecastFrameCount) {
        const forecastPages = Array.from({ length: WEATHER_FRAME_COUNT }, (_, phase) => {
          const page = new PixelCanvas(COLORS.black);
          renderWeatherDays(page, display, phase);
          return page;
        });
        for (const frame of display.transition) {
          const page = new PixelCanvas(COLORS.black);
          if (frame.kind === "outgoing") {
            renderFeaturedWeather(page, display, frame.icon, frame.x, frame.y, frame.text);
          } else if (frame.kind === "handoff") {
            drawWeatherIcon(page, frame.icon, frame.x, frame.y, display.palette);
          } else {
            renderWeatherDays(page, display, frame.phase, frame.columns);
          }
          canvases.push(page);
        }
        const continuingPhase = 2;
        const remaining = display.forecastFrameCount - display.transition.length;
        for (let index = 0; index < remaining; index++) {
          const phase = index + continuingPhase;
          canvases.push(forecastPages[phase % forecastPages.length]!);
        }
      }
      break;
    }
    case "upcoming-game":
    case "live-score":
    case "final-score":
      renderScoreboard(canvas, panel.payload as SportsGame, panel.kind, now, timeZone);
      break;
    default:
      renderFallback(canvas, panel.title);
  }

  const { frames, delays } = panel.kind === "clock" && nowPlaying.length
    ? tickerFrames(canvas, nowPlaying)
    : { frames: canvases.map((page) => page.raw()), delays: Array(canvases.length).fill(frameDelay) };
  const webp = await sharp(Buffer.concat(frames), {
    raw: {
      width: 64,
      height: 32 * frames.length,
      pageHeight: 32,
      channels: 4,
    },
  })
    .webp({ lossless: true, quality: 100, loop: 0, delay: delays })
    .toBuffer();

  return {
    panelId: panel.id,
    width: 64,
    height: 32,
    mimeType: "image/webp",
    encoding: "webp",
    webp,
    renderedAt: now.toISOString(),
  };
}

function renderClock(canvas: PixelCanvas, now: Date, timezone = "UTC", compact = false): void {
  const display = clockDisplay(now, timezone);
  canvas.drawText(display.time, Math.floor((64 - canvas.measureText(display.time, 3)) / 2), compact ? 1 : 3, COLORS.white, 3);
  if (compact) {
    canvas.drawText(display.date, Math.floor((64 - canvas.measureText(display.date)) / 2), 18, COLORS.muted);
    return;
  }
  canvas.fillRect(2, 21, 60, 1, COLORS.red);
  canvas.drawText(display.date, Math.floor((64 - canvas.measureText(display.date)) / 2), 25, COLORS.white);
}

function renderBabyAge(canvas: PixelCanvas, display: ReturnType<typeof babyAgeDisplay>): void {
  const accent = hexColor(display.accent);
  canvas.drawText(display.name, 3, 2, accent);
  const heart = [".xx..xx.", "xxxxxxxx", "xxxxxxxx", ".xxxxxx.", "..xxxx..", "...xx..."];
  for (const [y, row] of heart.entries()) for (const [x, pixel] of [...row].entries()) if (pixel === "x") canvas.setPixel(53 + x, 1 + y, accent);
  canvas.drawText(display.primary, Math.floor((64 - canvas.measureText(display.primary, 2)) / 2), 11, COLORS.ink, 2);
  canvas.drawText(display.secondary, 3, 25, hexColor(display.secondaryColor));
}

function renderAlert(canvas: PixelCanvas, alert: WeatherAlert): void {
  const color = alert.severity === "warning" ? COLORS.red : alert.severity === "watch" ? COLORS.orange : COLORS.yellow;
  canvas.drawFrame(color);
  canvas.drawText(alert.severity.toUpperCase(), 3, 3, color, 1);
  const lines = wrapText(`${alert.event} ${alert.headline}`, 58, 3);
  canvas.drawText(lines[0] ?? "NWS ALERT", 3, 11, COLORS.white, 1);
  canvas.drawText(lines[1] ?? "", 3, 18, COLORS.muted, 1);
  canvas.drawText(lines[2] ?? "", 3, 25, COLORS.muted, 1);
}

function renderWeatherOverview(canvas: PixelCanvas, display: ReturnType<typeof weatherDisplay>, icon: string[]): void {
  drawWeatherIcon(canvas, icon, 3, 1, display.palette);
  const digits = display.temp.slice(0, -1);
  canvas.drawText(digits, 26, 1, COLORS.ink, 2);
  canvas.drawText("F", 28 + canvas.measureText(digits, 2), 5, COLORS.ink);
  canvas.drawText(display.badge, 26, 12, COLORS.muted);
  canvas.drawText(display.summary, 3, 18, hexColor("#CBD5DF"));
  canvas.drawText(display.high, 3, 25, hexColor("#FFD15C"));
  canvas.drawText(display.low, 35, 25, hexColor("#65BFFF"));
}

function renderFeaturedWeather(canvas: PixelCanvas, display: ReturnType<typeof weatherDisplay>, icon: string[], x: number, y: number, dimText?: string): void {
  const temperature = display.featured!;
  const palette = dimText ? { ...display.palette, t: dimText } : display.palette;
  canvas.drawText(display.badge, 2, 0, hexColor(dimText ?? "#94A3B8"));
  drawWeatherDivider(canvas);
  drawWeatherIcon(canvas, icon, x, y, palette);
  drawWeatherIcon(canvas, temperature.rows, temperature.x, temperature.y, palette);
  canvas.drawText(display.summary, 2, 26, hexColor(dimText ?? "#CBD5DF"));
}

function drawWeatherDivider(canvas: PixelCanvas): void {
  canvas.fillRect(2, 5, 61, 1, hexColor("#293945"));
}

function renderWeatherDays(canvas: PixelCanvas, display: ReturnType<typeof weatherDisplay>, phase: number, visibleDays = display.days.length): void {
  for (const day of display.days.slice(0, visibleDays)) {
    if (day.dividerX !== null) canvas.fillRect(day.dividerX, 2, 1, 28, hexColor("#293945"));
    for (const label of day.labels) {
      drawWeatherIcon(canvas, label.rows, label.x, label.y, display.palette);
    }
    drawWeatherIcon(canvas, day.iconFrames[phase % day.iconFrames.length]!, day.iconX, 9, display.palette);
  }
}

function drawWeatherIcon(canvas: PixelCanvas, rows: string[], left: number, top: number, palette: Record<string, string>): void {
  for (const [y, row] of rows.entries()) {
    for (const [x, pixel] of [...row].entries()) {
      const hex = palette[pixel];
      if (hex) canvas.setPixel(left + x, top + y, hexColor(hex));
    }
  }
}

function renderFallback(canvas: PixelCanvas, title: string): void {
  canvas.drawFrame(COLORS.blue);
  canvas.drawText(trim(title, 14), 4, 13, COLORS.white, 1);
}

function hexColor(value: string): Rgba {
  return [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16), 255];
}

function trim(value: string, max: number): string {
  const normalized = value.toUpperCase().replaceAll(/[^A-Z0-9:/ -]/g, "");
  return normalized.length > max ? normalized.slice(0, max) : normalized;
}

function fitText(value: string, maxPixels: number): string {
  let normalized = trim(value, 80);
  while (normalized.length > 0 && textWidth(normalized) > maxPixels) {
    normalized = normalized.slice(0, -1).trimEnd();
  }

  return normalized;
}

function wrapText(value: string, maxPixels: number, maxLines: number): string[] {
  const words = trim(value, 160).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (textWidth(candidate) <= maxPixels) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
    }

    current = fitText(word, maxPixels);
    if (lines.length === maxLines - 1) {
      break;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(fitText(current, maxPixels));
  }

  return lines;
}

function textWidth(value: string): number {
  const chars = [...value.toUpperCase()];
  return chars.reduce((total, char, index) => total + glyphWidth(char) + (index === chars.length - 1 ? 0 : 1), 0);
}
