import { requestJson } from "./http.js";
import type { SourceHealth } from "../core/types.js";
import { MAX_WEATHER_OBSERVATION_AGE_MS, type ForecastDay, type WeatherAlert, type WeatherObservation, type WeatherSnapshot } from "../core/panels.js";

export interface NwsProviderOptions {
  latitude: number;
  longitude: number;
  userAgent: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  initialSnapshot?: WeatherSnapshot;
  forecastRefreshMs?: number;
  timeoutMs?: number;
}

interface NwsPointsResponse {
  properties?: {
    forecast?: string;
    observationStations?: string;
    forecastZone?: string;
  };
}

interface NwsForecastResponse {
  properties?: {
    periods?: Array<{
      temperature?: number;
      shortForecast?: string;
      windSpeed?: string;
      isDaytime?: boolean;
      startTime?: string;
    }>;
  };
}

interface NwsStationsResponse {
  observationStations?: string[];
}

interface NwsObservationResponse {
  properties?: {
    timestamp?: string;
    textDescription?: string;
    icon?: string;
    temperature?: { value?: number | null; unitCode?: string };
  };
}

interface NwsAlertsResponse {
  features?: Array<{
    id?: string;
    properties?: {
      event?: string;
      headline?: string;
      severity?: string;
      expires?: string;
      ends?: string;
    };
  }>;
}

export class NwsProvider {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(private readonly options: NwsProviderOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = options.baseUrl ?? "https://api.weather.gov";
    this.snapshot = options.initialSnapshot ?? { forecast: null, alerts: [] };
  }

  private points: { forecast: string; zone: string; stationList?: string; expiresAt: number } | null = null;
  private stations: { url: string; stations: string[] } | null = null;
  private snapshot: WeatherSnapshot;
  async getSnapshot(now = new Date()): Promise<{ snapshot: WeatherSnapshot; health: SourceHealth }> {
    const errors: string[] = [];
    if (!this.points || this.points.expiresAt <= now.getTime()) {
      try {
        const points = await this.getJson<NwsPointsResponse>(`${this.baseUrl}/points/${this.options.latitude.toFixed(4)},${this.options.longitude.toFixed(4)}`);
        const forecast = points.properties?.forecast;
        const zone = points.properties?.forecastZone?.split("/").at(-1);
        if (!forecast || !zone) throw new Error("NWS location metadata is incomplete");
        this.points = { forecast, zone, stationList: points.properties?.observationStations, expiresAt: now.getTime() + 86400_000 };
      } catch (error) { errors.push(message(error)); }
    }
    const points = this.points;
    if (points) {
      await Promise.all([
        (async () => {
          if (this.snapshot.forecastObservedAt && now.getTime() - Date.parse(this.snapshot.forecastObservedAt) < (this.options.forecastRefreshMs ?? 600_000)) return;
          const [forecast, current] = await Promise.allSettled([
            this.getJson<NwsForecastResponse>(points.forecast).then(parseForecast),
            points.stationList ? this.getCurrent(points.stationList, now) : Promise.resolve(undefined),
          ]);
          if (current.status === "rejected") errors.push(`current weather: ${message(current.reason)}`);
          if (forecast.status === "fulfilled" && forecast.value) {
            this.snapshot = { ...this.snapshot, forecast: {
              ...forecast.value,
              current: current.status === "fulfilled" ? current.value : this.snapshot.forecast?.current,
            }, forecastObservedAt: now.toISOString() };
          } else {
            errors.push(`forecast: ${forecast.status === "rejected" ? message(forecast.reason) : "NWS forecast has no valid periods"}`);
          }
        })(),
        (async () => {
          try {
            const alerts = await this.getJson<NwsAlertsResponse>(`${this.baseUrl}/alerts/active?zone=${encodeURIComponent(points.zone)}`);
            if (!Array.isArray(alerts.features)) throw new Error("NWS alerts response has no features");
            this.snapshot = { ...this.snapshot, alerts: parseAlerts(alerts, now), alertsObservedAt: now.toISOString() };
          } catch (error) { errors.push(`alerts: ${message(error)}`); }
        })(),
      ]);
    }
    return { snapshot: this.snapshot, health: { id: "nws", label: "NWS weather", status: errors.length ? "degraded" : "ok", checkedAt: now.toISOString(), lastSuccessAt: this.snapshot.alertsObservedAt, detail: errors.join("; ") || undefined } };
  }
  private async getCurrent(url: string, now: Date): Promise<WeatherObservation> {
    if (this.stations?.url !== url) {
      const response = await this.getJson<NwsStationsResponse>(url);
      const stations = response.observationStations?.slice(0, 3);
      if (!stations?.length) throw new Error("NWS returned no nearby stations");
      this.stations = { url, stations };
    }
    const results = await Promise.allSettled(this.stations.stations.map(async (station) => {
      const result = await this.getJson<NwsObservationResponse>(`${station}/observations/latest?require_qc=true`);
      const observation = result.properties;
      const observedAt = observation?.timestamp;
      const age = now.getTime() - Date.parse(observedAt ?? "");
      const temperature = observation?.temperature?.value;
      const unit = observation?.temperature?.unitCode;
      if (!observedAt || !Number.isFinite(age) || age < 0 || age >= MAX_WEATHER_OBSERVATION_AGE_MS
        || typeof temperature !== "number" || !Number.isFinite(temperature) || (unit !== "wmoUnit:degC" && unit !== "wmoUnit:degF")) return undefined;
      const daylight = observation.icon?.match(/\/(day|night)\//)?.[1];
      return {
        temperature: unit === "wmoUnit:degC" ? temperature * 9 / 5 + 32 : temperature,
        shortForecast: observation.textDescription ?? "",
        isDaytime: daylight ? daylight === "day" : undefined,
        observedAt,
      };
    }));
    for (const result of results) {
      if (result.status === "fulfilled" && result.value) return result.value;
    }
    throw new Error("No recent temperature from nearby NWS stations");
  }

  private getJson<T>(url: string): Promise<T> {
    return requestJson(this.fetchImpl, url, { "User-Agent": this.options.userAgent, Accept: "application/geo+json, application/json" }, this.options.timeoutMs);
  }

}

function parseForecast(forecast: NwsForecastResponse): WeatherSnapshot["forecast"] {
  const periods = forecast.properties?.periods ?? [];
  const current = periods[0];
  const nextNight = periods.find((period) => period.isDaytime === false);
  const nextDay = periods.find((period) => period.isDaytime === true);

  if (typeof current?.temperature !== "number" || !Number.isFinite(current.temperature) || !current.shortForecast) {
    return null;
  }

  return {
    temperature: current.temperature,
    shortForecast: current.shortForecast,
    windSpeed: current.windSpeed,
    isDaytime: current.isDaytime,
    high: nextDay?.temperature,
    low: nextNight?.temperature,
    days: forecastDays(periods),
  };
}

type NwsPeriod = NonNullable<NonNullable<NwsForecastResponse["properties"]>["periods"]>[number];

function forecastDays(periods: NwsPeriod[]): ForecastDay[] {
  const days = new Map<string, ForecastDay>();
  for (const period of periods) {
    const date = period.startTime?.slice(0, 10);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(period.startTime!))) continue;
    if (period.isDaytime === true && !days.has(date)) {
      days.set(date, { date, high: period.temperature, shortForecast: period.shortForecast });
    } else if (period.isDaytime === false) {
      const day = days.get(date);
      if (day && day.low === undefined) day.low = period.temperature;
    }
  }
  return [...days.values()].slice(0, 3);
}

function parseAlerts(alerts: NwsAlertsResponse, now: Date): WeatherAlert[] {
  return (alerts.features ?? [])
    .map((feature) => {
      const props = feature.properties ?? {};
      const expiresAt = props.expires ?? props.ends;
      if (!props.event || !expiresAt || !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= now.getTime()) {
        return null;
      }

      return {
        id: feature.id ?? props.event.toLowerCase().replaceAll(/\W+/g, "-"),
        event: props.event,
        severity: parseSeverity(props.severity, props.event),
        headline: props.headline ?? props.event,
        expiresAt,
      } satisfies WeatherAlert;
    })
    .filter((alert): alert is WeatherAlert => Boolean(alert));
}

function parseSeverity(input: string | undefined, event: string): WeatherAlert["severity"] {
  const normalized = `${input ?? ""} ${event}`.toLowerCase();
  if (normalized.includes("warning")) {
    return "warning";
  }

  if (normalized.includes("watch")) {
    return "watch";
  }

  return "advisory";
}

function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
