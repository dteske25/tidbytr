import type { NowPlaying, NowPlayingOptions } from "../core/types.js";
import { withDeadline } from "./http.js";

interface EntityState {
  state?: string;
  attributes?: {
    media_title?: string;
    media_artist?: string;
    media_content_type?: string;
  };
}

export async function readNowPlaying(
  options: NowPlayingOptions | undefined,
  token = process.env.SUPERVISOR_TOKEN,
  fetchImpl = fetch,
): Promise<NowPlaying[]> {
  if (!options || !token) return [];
  const entries = await Promise.all([
    readEntity(options.spotifyEntity, token, fetchImpl).then((entity): NowPlaying | null => {
      const attributes = entity?.attributes;
      const title = textValue(attributes?.media_title);
      if (entity?.state !== "playing" || !title || ["episode", "podcast"].includes(attributes?.media_content_type ?? "")) return null;
      return { source: "spotify", title, artist: textValue(attributes?.media_artist) };
    }),
    readEntity(options.steamEntity, token, fetchImpl).then((entity): NowPlaying | null => {
      const title = textValue(entity?.state);
      if (!title || ["unknown", "unavailable", "none"].includes(title.toLowerCase())) return null;
      return { source: "steam", title };
    }),
  ]);
  return entries.filter((entry) => entry !== null);
}

async function readEntity(entityId: string, token: string, fetchImpl: typeof fetch): Promise<EntityState | null> {
  if (!entityId) return null;
  try {
    return await withDeadline(async () => {
      const response = await fetchImpl(`http://supervisor/core/api/states/${encodeURIComponent(entityId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(1500),
      });
      return response.ok ? await response.json() as EntityState : null;
    }, 1500);
  } catch {
    return null;
  }
}

function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
