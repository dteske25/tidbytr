import type { NowPlaying } from "../core/types.js";
import { COLORS, PixelCanvas, type Rgba } from "./canvas.js";
import { glyphFor, glyphWidth } from "./pixelFont.js";

const divider: Rgba = [41, 57, 69, 255];
const sourceIcons = {
  spotify: { color: COLORS.green, rows: ["...##", "..#.#", "..#..", "###..", "##..."] },
  steam: { color: COLORS.blue, rows: [".....", ".###.", "##.##", "#####", "#...#"] },
};

export function tickerFrames(clock: PixelCanvas, entries: readonly NowPlaying[]) {
  const delays: number[] = [];
  const frames: Buffer[] = [];
  const base = clock.raw();
  const ticker = new PixelCanvas();
  const left = 9;
  const right = 63;
  const viewport = right - left;
  const top = 27;

  for (const entry of entries) {
    const text = [entry.title, entry.artist].filter(Boolean).join(" - ")
      .normalize("NFKD").replace(/\p{Mark}/gu, "").toUpperCase()
      .replace(/[^A-Z0-9 .:/#-]+/g, " ").replace(/ +/g, " ").trim();
    const label = (text || entry.source.toUpperCase()).slice(0, 72);
    const decorated = text.length > 72 ? label.trimEnd() + "..." : label;
    const width = ticker.measureText(decorated);
    const travel = Math.max(0, width - viewport);
    const offsets = Array.from({ length: Math.ceil(travel / 2) + 1 }, (_, index) => Math.min(index * 2, travel));
    const icon = sourceIcons[entry.source];

    for (const [index, offset] of offsets.entries()) {
      ticker.fillRect(0, 25, 64, 7, COLORS.black);
      ticker.fillRect(0, 25, 64, 1, divider);
      for (const [row, pixels] of icon.rows.entries()) {
        for (const [column, pixel] of [...pixels].entries()) {
          if (pixel === "#") ticker.setPixel(2 + column, top + row, icon.color);
        }
      }
      let x = left - offset;
      for (const char of decorated) {
        if (x >= right) break;
        for (const [row, glyph] of glyphFor(char).entries()) {
          for (const [column, pixel] of [...glyph].entries()) {
            const target = x + column;
            if (pixel === "1" && target >= left && target < right) ticker.setPixel(target, top + row, COLORS.ink);
          }
        }
        x += glyphWidth(char) + 1;
      }
      const frame = ticker.raw();
      base.copy(frame, 0, 0, 25 * 64 * 4);
      frames.push(frame);
      delays.push(offsets.length === 1 ? 3000 : index === 0 || index === offsets.length - 1 ? 1200 : 90);
    }
  }
  return { frames, delays };
}
