import { COLLEGE_TEAMS } from "../src/core/college-teams.js";
import { describe, expect, it, vi } from "vitest";
import { NwsProvider } from "../src/providers/nws.js";
import { EspnSportsProvider } from "../src/providers/sports.js";

describe("providers", () => {
  it("parses NWS forecast and active alerts", async () => {
    const fetchImpl = async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/points/")) {
        return jsonResponse({
          properties: {
            forecast: "https://api.weather.gov/gridpoints/EAX/39,55/forecast",
            forecastZone: "https://api.weather.gov/zones/forecast/MOZ037",
            observationStations: "https://api.weather.gov/gridpoints/EAX/39,55/stations",
          },
        });
      }
      if (url.endsWith("/stations")) {
        return jsonResponse({ observationStations: ["https://api.weather.gov/stations/KOLD", "https://api.weather.gov/stations/KNEW"] });
      }
      if (url.includes("/observations/latest")) {
        return jsonResponse({ properties: {
          timestamp: url.includes("KOLD") ? "2026-06-28T08:00:00Z" : "2026-06-28T11:45:00Z",
          temperature: { value: 10, unitCode: "wmoUnit:degC" },
          textDescription: "Light Rain",
          icon: "https://api.weather.gov/icons/land/day/rain",
        } });
      }
      if (url.includes("/forecast")) {
        return jsonResponse({
          properties: {
            periods: [
              { temperature: 72, shortForecast: "Partly Cloudy", windSpeed: "6 mph", isDaytime: true, startTime: "2026-06-28T07:00:00-05:00" },
              { temperature: 52, shortForecast: "Clear", isDaytime: false, startTime: "2026-06-28T19:00:00-05:00" },
              { temperature: 76, shortForecast: "Sunny", isDaytime: true, startTime: "2026-06-29T06:00:00-05:00" },
              { temperature: 49, shortForecast: "Clear", isDaytime: false, startTime: "2026-06-29T19:00:00-05:00" },
              { temperature: 78, shortForecast: "Rain", isDaytime: true, startTime: "2026-06-30T06:00:00-05:00" },
              { temperature: 57, shortForecast: "Rain", isDaytime: false, startTime: "2026-06-30T19:00:00-05:00" },
              { temperature: 80, shortForecast: "Sunny", isDaytime: true, startTime: "2026-07-01T06:00:00-05:00" },
            ],
          },
        });
      }
      return jsonResponse({
        features: [
          {
            id: "alert-1",
            properties: {
              event: "Severe Thunderstorm Warning",
              severity: "Severe",
              headline: "Storm warning",
              expires: "2026-06-28T13:00:00.000Z",
            },
          },
        ],
      });
    };

    const provider = new NwsProvider({ latitude: 39.0997, longitude: -94.5786, userAgent: "test", fetchImpl });
    const result = await provider.getSnapshot(new Date("2026-06-28T12:00:00.000Z"));

    expect(result.health.status).toBe("ok");
    expect(result.snapshot.forecast).toMatchObject({ temperature: 72, isDaytime: true, high: 72, low: 52 });
    expect(result.snapshot.forecast?.current).toEqual({
      temperature: 50, shortForecast: "Light Rain", isDaytime: true, observedAt: "2026-06-28T11:45:00Z",
    });
    expect(result.snapshot.forecast?.days).toEqual([
      { date: "2026-06-28", high: 72, low: 52, shortForecast: "Partly Cloudy" },
      { date: "2026-06-29", high: 76, low: 49, shortForecast: "Sunny" },
      { date: "2026-06-30", high: 78, low: 57, shortForecast: "Rain" },
    ]);
    expect(result.snapshot.alerts[0]?.severity).toBe("warning");
  });

  it("marks NWS failures as degraded", async () => {
    const provider = new NwsProvider({
      latitude: 39,
      longitude: -94,
      userAgent: "test",
      fetchImpl: async () => new Response("nope", { status: 503 }),
    });
    const result = await provider.getSnapshot();

    expect(result.health.status).toBe("degraded");
    expect(result.snapshot.alerts).toEqual([]);
  });

  it("parses favorite-team games from ESPN-style scoreboards", async () => {
    const provider = new EspnSportsProvider({
      favoriteTeams: ["KC"],
      fetchImpl: async () =>
        jsonResponse({
          events: [
            {
              id: "game-1",
              date: "2026-06-28T18:00:00.000Z",
              status: { type: { state: "in", shortDetail: "Q2 4:11" } },
              competitions: [
                {
                  competitors: [
                    { score: "14", team: { abbreviation: "KC", displayName: "Kansas City" } },
                    { score: "10", team: { abbreviation: "DEN", displayName: "Denver" } },
                  ],
                },
              ],
            },
          ],
        }),
    });
    const result = await provider.getSnapshot(new Date("2026-06-28T12:00:00.000Z"));

    expect(result.health.status).toBe("ok");
    expect(result.snapshot.games[0]).toMatchObject({ team: "KC", opponent: "DEN", status: "live" });
  });

  it("loads the six college favorites by team and hydrates a volleyball set score", async () => {
    const now = new Date("2026-11-14T18:00:00Z");
    const paths: string[] = [];
    const provider = new EspnSportsProvider({
      favoriteTeams: COLLEGE_TEAMS.map(({ key }) => key),
      fetchImpl: async (url) => {
        const endpoint = String(url).split("/sports/")[1]!;
        paths.push(endpoint);
        const team = COLLEGE_TEAMS.find(({ league, teamId }) => endpoint === `${league}/teams/${teamId}/schedule`);
        if (team) {
          const live = team.key === "nebraska-volleyball";
          return jsonResponse({ events: [{
            id: team.key, date: live ? now.toISOString() : "2026-11-14T21:30:00Z", timeValid: team.teamId !== "66",
            competitions: [{ status: { type: { state: live ? "in" : "pre" } }, competitors: [
              { homeAway: "home", records: [{ type: "total", summary: "4-2" }], team: { id: team.teamId, abbreviation: team.teamId === "158" ? "NEB" : "OTHER",
                color: "e31937", logos: [{ href: "https://a.espncdn.com/i/teamlogos/ncaa/500-dark/158.png", rel: ["dark"] }],
              } },
              { records: [{ type: "total", summary: "3-3" }], team: { id: "10", abbreviation: "OPP" } },
            ] }],
          }] });
        }
        if (endpoint === "volleyball/womens-college-volleyball/summary?event=nebraska-volleyball") {
          return jsonResponse({ header: { competitions: [{ status: { period: 2, type: { state: "in", shortDetail: "2nd" } }, competitors: [
            { id: "158", team: { abbreviation: "NEB" }, score: "1", linescores: [{ displayValue: "25" }, { displayValue: "0" }] },
            { id: "10", team: { abbreviation: "IOWA" }, score: "0", linescores: [{ displayValue: "19" }, { displayValue: "7" }] },
          ] }] } });
        }
        throw new Error(`Unexpected endpoint ${endpoint}`);
      },
    });
    const { snapshot, health } = await provider.getSnapshot(now);
    expect(paths).toHaveLength(7);
    expect(health.status).toBe("ok");
    expect(snapshot.games).toHaveLength(6);
    expect(snapshot.games.find(({ id }) => id === "nebraska-volleyball")).toMatchObject({
      status: "live", teamScore: 1, opponentScore: 0, set: 2, teamSetPoints: 0, opponentSetPoints: 7,
      home: true, teamArtwork: { color: "e31937", logo: "https://a.espncdn.com/i/teamlogos/ncaa/500-dark/158.png" },
    });
    expect(snapshot.games.find(({ id }) => id === "iowa-state-football")).toMatchObject({
      status: "scheduled", timeTbd: true, startsAt: "2026-11-14T21:30:00Z",
    });
  });

  it("fills missing pregame records from the game summary and omits unranked markers", async () => {
    const now = new Date("2026-11-14T18:00:00Z");
    let summaryAvailable = true;
    const provider = new EspnSportsProvider({
      favoriteTeams: ["nebraska-volleyball"], cacheTtlMs: 0,
      fetchImpl: async (url) => {
        if (String(url).includes("/summary?")) {
          if (!summaryAvailable) return new Response(null, { status: 404 });
          return jsonResponse({ header: { competitions: [{ competitors: [
            { id: "158", record: [{ type: "total", displayValue: "26-0" }], rank: 1 },
            { id: "2294", record: [{ type: "home", displayValue: "9-7" }, { type: "total", summary: "13-16" }], rank: 99 },
          ] }] } });
        }
        return jsonResponse({ events: [{ id: "match", date: "2026-11-15T00:00:00Z",
          competitions: [{ competitors: [
            { team: { id: "158", abbreviation: "NEB" }, curatedRank: { current: 1 } },
            { team: { id: "2294", abbreviation: "IOWA" }, curatedRank: { current: 99 } },
          ] }],
        }] });
      },
    });
    const first = await provider.getSnapshot(now);
    expect(first.snapshot.games[0]).toMatchObject({
      team: "NEB", opponent: "IOWA", status: "scheduled",
      teamStanding: { rank: 1, record: "26-0" },
      opponentStanding: { record: "13-16" },
    });
    expect(first.snapshot.games[0]?.opponentStanding?.rank).toBeUndefined();
    summaryAvailable = false;
    const second = await provider.getSnapshot(now);
    expect(second.health.status).toBe("ok");
    expect(second.snapshot.games[0]).toMatchObject({ status: "scheduled", teamStanding: { rank: 1 } });
  });

  it("marks sports provider failures as degraded", async () => {
    const provider = new EspnSportsProvider({
      favoriteTeams: ["KC"],
      fetchImpl: async () => new Response("nope", { status: 500 }),
    });
    const result = await provider.getSnapshot();

    expect(result.health.status).toBe("degraded");
    expect(result.snapshot.games).toEqual([]);
  });
});

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("provider edge cases", () => {
  const now = new Date("2026-06-28T12:00:00Z");
  const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);

  it("drops malformed and expired alerts and keeps last known alerts when the feed returns malformed data", async () => {
    const mock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/points/")) return jsonResponse({ properties: {
        forecast: "https://weather.example/forecast", forecastZone: "https://weather.example/zones/test",
      } });
      if (url.endsWith("/forecast")) return jsonResponse({ properties: { periods: [] } });
      return jsonResponse({
        features: [
          {},
          { properties: { event: "Expired", expires: now.toISOString() } },
          { properties: { event: "No expiry" } },
          { properties: { event: "Invalid date", expires: "invalid" } },
          { properties: { event: "Flood Watch", ends: later(600).toISOString() } },
          { id: "heat", properties: { event: "Heat Advisory", expires: later(600).toISOString() } },
        ],
      });
    });
    const provider = new NwsProvider({ latitude: 41, longitude: -96, userAgent: "test", fetchImpl: mock });
    const first = await provider.getSnapshot(now);
    expect(first.snapshot.forecast).toBeNull();
    expect(first.health.detail).toContain("no valid periods");
    expect(first.snapshot.alerts).toEqual([
      { id: "flood-watch", event: "Flood Watch", headline: "Flood Watch", severity: "watch", expiresAt: later(600).toISOString() },
      { id: "heat", event: "Heat Advisory", headline: "Heat Advisory", severity: "advisory", expiresAt: later(600).toISOString() },
    ]);
    mock.mockImplementation(async (url) => String(url).endsWith("/forecast")
      ? jsonResponse({ properties: { periods: [{ temperature: 72, shortForecast: "Sunny" }] } })
      : jsonResponse({ invalid: true }));
    const second = await provider.getSnapshot(later(30));
    expect(second.snapshot.forecast?.temperature).toBe(72);
    expect(second.snapshot.alerts).toBe(first.snapshot.alerts);
    expect(second.health.detail).toContain("alerts response has no features");
  });

  it("falls back to the daily forecast if configured stations have no usable observations", async () => {
    let stations: string[] = [];
    const mock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/points/")) return jsonResponse({ properties: {
        forecast: "https://weather.example/forecast", forecastZone: "https://weather.example/zones/test",
        observationStations: "https://weather.example/stations",
      } });
      if (url.endsWith("/stations")) return jsonResponse({ observationStations: stations });
      if (url.endsWith("/forecast")) return jsonResponse({ properties: {
        periods: [
          { temperature: 72, shortForecast: "Sunny", isDaytime: true, startTime: now.toISOString() },
          { temperature: 51, shortForecast: "Clear", isDaytime: false, startTime: later(3600).toISOString() },
          { temperature: 49, shortForecast: "Clear", isDaytime: false, startTime: later(7200).toISOString() },
        ],
      } });
      if (url.includes("/nearby/")) return jsonResponse({
        properties: { timestamp: later(1000).toISOString(), temperature: { value: 72, unitCode: "wmoUnit:degF" } },
      });
      return jsonResponse({ features: [] });
    });
    const provider = new NwsProvider({ latitude: 41, longitude: -96, userAgent: "test", fetchImpl: mock, forecastRefreshMs: 0 });
    const missing = await provider.getSnapshot(now);
    expect(missing.health.detail).toContain("no nearby stations");
    expect(missing.snapshot.forecast).toMatchObject({ temperature: 72, days: [{ low: 51 }] });
    stations = ["https://weather.example/nearby"];
    const future = await provider.getSnapshot(later(60));
    expect(future.health.detail).toContain("No recent temperature");
    expect(future.snapshot.forecast?.current).toBeUndefined();
    const valid = await provider.getSnapshot(later(1200));
    expect(valid.health.status).toBe("ok");
    expect(valid.snapshot.forecast?.current).toMatchObject({ temperature: 72, shortForecast: "", observedAt: later(1000).toISOString() });
  });

  it("does not fetch unconfigured sports and reuses the last cached batch until it expires", async () => {
    const mock = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse({ events: [] }));
    const disabled = new EspnSportsProvider({ favoriteTeams: [], fetchImpl: mock });
    expect((await disabled.getSnapshot(now)).health.status).toBe("disabled");
    expect(mock).not.toHaveBeenCalled();
    const provider = new EspnSportsProvider({ favoriteTeams: ["KC"], fetchImpl: mock });
    await provider.getSnapshot(now);
    const requestCount = mock.mock.calls.length;
    expect(requestCount).toBeGreaterThan(0);
    expect((await provider.getSnapshot(later(1))).health.detail).toBe("cache");
    expect(mock).toHaveBeenCalledTimes(requestCount);
    await provider.getSnapshot(later(31));
    expect(mock).toHaveBeenCalledTimes(requestCount * 2);
  });

  it("keeps a final's first completion time across repeated ESPN refreshes", async () => {
    const game = {
      id: "final", date: now.toISOString(), status: { type: { completed: true } },
      competitions: [{ competitors: [
        { score: "0", team: { abbreviation: "KC", logo: "https://cdn.example/kc.png" } },
        { score: "-1", team: { abbreviation: "DEN", logos: [{ href: "https://cdn.example/den.png" }] } },
      ] }],
    };
    const provider = new EspnSportsProvider({
      favoriteTeams: ["KC"], cacheTtlMs: 0,
      fetchImpl: async (url) => jsonResponse({ events: String(url).endsWith("football/nfl/scoreboard") ? [game] : [] }),
    });
    const first = await provider.getSnapshot(now);
    expect(first.snapshot.games[0]).toMatchObject({
      status: "final", completedAt: now.toISOString(), teamScore: 0, opponentScore: undefined,
      teamArtwork: { logo: "https://cdn.example/kc.png" }, opponentArtwork: { logo: "https://cdn.example/den.png" },
    });
    const next = await provider.getSnapshot(later(60));
    expect(next.snapshot.games[0]).toMatchObject({ completedAt: now.toISOString(), observedAt: later(60).toISOString() });
  });

  it("restores the last known college result when its live summary cannot be refreshed", async () => {
    const prior = {
      id: "live", team: "NEB", opponent: "IOWA", startsAt: later(-120).toISOString(),
      status: "live" as const, teamScore: 1, opponentScore: 0, teamSetPoints: 21, opponentSetPoints: 20,
      set: 2, observedAt: later(-10).toISOString(), feed: "nebraska-volleyball", league: "volleyball/womens-college-volleyball",
    };
    const provider = new EspnSportsProvider({
      favoriteTeams: ["nebraska-volleyball"], initialSnapshot: { games: [prior] },
      fetchImpl: async (url) => String(url).includes("/summary?")
        ? jsonResponse({ header: {} })
        : jsonResponse({ events: [{
          id: prior.id, date: prior.startsAt, status: { type: { state: "in" } }, competitions: [{ competitors: [
            { team: { id: "158", abbreviation: "NEB" } }, { team: { id: "2294", abbreviation: "IOWA" } },
          ] }],
        }] }),
    });
    const result = await provider.getSnapshot(now);
    expect(result.health.detail).toContain("Game summary has no current scores");
    expect(result.snapshot.games).toEqual([prior]);
  });

  it("ignores canceled and malformed games while retaining a valid matchup with a fallback ID", async () => {
    const gameDate = later(3600).toISOString();
    const competitors = [{ team: { displayName: "Kansas City" }, homeAway: "away" }, {}];
    const provider = new EspnSportsProvider({ favoriteTeams: ["Kansas City"], fetchImpl: async (url) =>
      jsonResponse({ events: String(url).includes("football/nfl") ? [
        { competitions: [{ date: gameDate, competitors, status: { type: { shortDetail: "TBD" } } }] },
        { date: "invalid", competitions: [{ competitors }] },
        { date: gameDate, status: { type: { name: "STATUS_POSTPONED" } }, competitions: [{ competitors }] },
        { date: gameDate, competitions: [{ competitors: [competitors[0]] }] },
        { date: gameDate, competitions: [{ competitors: [{ team: { abbreviation: "SEA" } }, {}] }] },
      ] : [] }),
    });
    const result = await provider.getSnapshot(now);
    expect(result.snapshot.games).toHaveLength(1);
    expect(result.snapshot.games[0]).toMatchObject({
      id: `Kansas City-${gameDate}`, team: "Kansas City", opponent: "OPP",
      home: false, timeTbd: true, status: "scheduled",
    });
  });
});
