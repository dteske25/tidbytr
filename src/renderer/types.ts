import type { FrameBundle, NowPlaying, Panel, RuntimeConfig } from "../core/types.js";

export interface DisplayRenderer {
  render(panel: Panel, now: Date, config: RuntimeConfig, nowPlaying?: readonly NowPlaying[]): Promise<FrameBundle>;
}

