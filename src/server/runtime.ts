import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import type { FastifyBaseLogger } from "fastify";
import { normalizeOptions, sanitizeConfig } from "../core/config.js";
import { buildPanels, clockPanel, type SportsGame, type SportsSnapshot, type WeatherSnapshot } from "../core/panels.js";
import { LocalDisplayPublisher, validateDisplayFrame } from "../core/publisher.js";
import { TidbytCloudTransport, type DisplayTransport } from "../core/transport.js";
import { advanceClockCycle, clockCycleSlotIndex, LIVE_GAME_DISPLAY, SCORE_CHANGE_INTERRUPT, cycleRemainingMilliseconds, choosePanel, isExpired, isScreenEnabled, markSkipped, recordShown, setSourceEnabled, snoozeUntil } from "../core/scheduler.js";
import { SCREENS } from "../core/screens.js";
import type { NowPlaying, Panel, PanelKind, PublishedFrame, RuntimeConfig, SchedulerDecision, SourceHealth, SourceId, TidbytrStatus, SanitizedConfig } from "../core/types.js";
import { createDefaultRenderer } from "../renderer/pixlet.js";
import { SharpRenderer } from "../renderer/renderer.js";
import type { DisplayRenderer } from "../renderer/types.js";
import { TidbytrStore } from "../storage/store.js";
import { NwsProvider } from "../providers/nws.js";
import { EspnSportsProvider } from "../providers/sports.js";
import { readNowPlaying } from "../providers/now-playing.js";
import { withDeadline } from "../providers/http.js";

const NOW_PLAYING_POLL_MS = 5_000;

export interface SnapshotProvider<TSnapshot> {
  getSnapshot(now?: Date): Promise<{ snapshot: TSnapshot; health: SourceHealth }>;
}
export interface TidbytrRuntimeOptions {
  config: RuntimeConfig;
  store?: TidbytrStore;
  weatherProvider?: SnapshotProvider<WeatherSnapshot>;
  sportsProvider?: SnapshotProvider<SportsSnapshot>;
  publisher?: LocalDisplayPublisher;
  transport?: DisplayTransport;
  renderer?: DisplayRenderer;
  logger?: FastifyBaseLogger;
  sourceTimeoutMs?: number;
}

export class TidbytrRuntime {
  private config: RuntimeConfig;
  private readonly store: TidbytrStore;
  private weatherProvider: SnapshotProvider<WeatherSnapshot>;
  private sportsProvider: SnapshotProvider<SportsSnapshot>;
  private readonly publisher: LocalDisplayPublisher;
  private readonly transport: DisplayTransport;
  private readonly renderer: DisplayRenderer;
  private readonly fallback = new SharpRenderer();
  private readonly logger?: FastifyBaseLogger;
  private readonly sourceTimeoutMs: number;
  private weather: WeatherSnapshot;
  private sports: SportsSnapshot;
  private health = new Map<SourceId, SourceHealth>();
  private nowPlayingPoll: AbortController | null = null;
  private nowPlayingTimer: NodeJS.Timeout | null = null;
  private nowPlaying: NowPlaying[] | null = null;
  private publishedClockActivity = "[]";
  private schedulerTimer: NodeJS.Timeout | null = null;
  private sourceTimers = new Map<SourceId, NodeJS.Timeout>();
  private refreshes = new Map<SourceId, Promise<void>>();
  private stopped = true;
  private closed = false;
  private generation = 0;
  private configGeneration = 0;
  private nextSchedulerRunAt: number | null = null;
  private commitTail: Promise<unknown> = Promise.resolve();
  private publications = new Set<Promise<unknown>>();

  constructor(options: TidbytrRuntimeOptions) {
    this.store = options.store ?? new TidbytrStore(path.join(options.config.dataDir, "tidbytr.sqlite"));
    this.config = { ...options.config, ...normalizeOptions(this.store.getOptions(options.config)) };
    this.weather = this.store.getSnapshot<WeatherSnapshot>("nws") ?? { forecast: null, alerts: [] };
    this.sports = this.store.getSnapshot<SportsSnapshot>("sports") ?? { games: [] };
    this.weatherProvider = options.weatherProvider ?? this.makeWeatherProvider();
    this.sportsProvider = options.sportsProvider ?? this.makeSportsProvider();
    this.publisher = options.publisher ?? new LocalDisplayPublisher({ dataDir: this.config.dataDir });
    this.transport = options.transport ?? new TidbytCloudTransport();
    this.renderer = options.renderer ?? createDefaultRenderer();
    this.logger = options.logger;
    this.sourceTimeoutMs = options.sourceTimeoutMs ?? 20_000;
    for (const health of this.store.getSourceHealth()) this.health.set(health.id, health);
  }
  async close(): Promise<void> {
    if (this.closed) return;
    this.stopScheduler();
    this.closed = true;
    this.configGeneration++;
    this.generation++;
    await Promise.allSettled([...this.publications]);
    this.store.close();
  }
  startScheduler(initialDelayMs = 0): void {
    if (!this.stopped || this.closed) return;
    this.stopped = false;
    this.scheduleNextPush(initialDelayMs);
    this.startNowPlayingPolling();
    void this.refreshSources();
  }
  stopScheduler(): void {
    this.stopped = true;
    this.stopNowPlayingPolling();
    if (this.schedulerTimer) clearTimeout(this.schedulerTimer);
    this.schedulerTimer = null;
    for (const timer of this.sourceTimers.values()) clearTimeout(timer);
    this.sourceTimers.clear();
    this.nextSchedulerRunAt = null;
  }
  getRuntimeConfig(): RuntimeConfig { return this.config; }
  getEditableConfig(): SanitizedConfig { return sanitizeConfig(this.config); }

  async updateConfig(input: unknown): Promise<SanitizedConfig> {
    const changes = input as Partial<RuntimeConfig>;
    const policyChanges = changes?.screenPolicy;
    const next = normalizeOptions({ ...this.config, ...changes,
      ...(changes?.children !== undefined ? { babyBirthDate: "", babyName: "" } : {}),
      ...(policyChanges && typeof policyChanges === "object" && !Array.isArray(policyChanges)
        ? { screenPolicy: { ...this.config.screenPolicy, ...policyChanges } } : {}),
    });
    const weatherChanged = next.latitude !== this.config.latitude || next.longitude !== this.config.longitude || next.nwsContact !== this.config.nwsContact || next.refreshIntervalSeconds !== this.config.refreshIntervalSeconds;
    const sportsChanged = JSON.stringify(next.favoriteTeams) !== JSON.stringify(this.config.favoriteTeams);
    const activityOptionsChanged = JSON.stringify(next.nowPlaying) !== JSON.stringify(this.config.nowPlaying);
    const modeChanged = next.screenPolicy.mode !== this.config.screenPolicy.mode;
    this.store.setOptions(next);
    this.config = { ...this.config, ...next };
    if (activityOptionsChanged && !this.stopped) this.startNowPlayingPolling();
    this.configGeneration++;
    this.generation++;
    if (modeChanged) this.store.setSchedulerState({ ...this.state(), showing: null, cycleNextIndex: 0, manualHold: null });
    const state = this.state();
    if (state.manualHold && !this.panels(new Date()).some((panel) => panel.id === state.manualHold!.panelId)) {
      this.store.setSchedulerState({ ...state, manualHold: null });
    }
    if (weatherChanged) {
      this.weather = { forecast: null, alerts: [] };
      this.store.setSnapshot("nws", this.weather);
      this.health.delete("nws");
      this.weatherProvider = this.makeWeatherProvider();
    }
    if (sportsChanged) {
      this.sports = { games: [] };
      this.store.setSnapshot("sports", this.sports);
      this.health.delete("sports");
      this.sportsProvider = this.makeSportsProvider();
    }
    this.refreshes.clear();
    for (const timer of this.sourceTimers.values()) clearTimeout(timer);
    this.sourceTimers.clear();
    await this.publish().catch((error: unknown) => this.logger?.warn({ error: message(error) }, "Settings saved; cloud push failed"));
    if (!this.stopped) void this.refreshSources();
    return sanitizeConfig(this.config);
  }

  /** Source I/O is independent of status reads and screen publication. */
  async refreshSources(now = new Date()): Promise<void> {
    await Promise.allSettled([this.refreshSource("nws", now), this.refreshSource("sports", now)]);
  }
  private refreshSource(source: "nws" | "sports", now: Date): Promise<void> {
    const existing = this.refreshes.get(source);
    if (existing) return existing;
    if (this.closed) return Promise.resolve();
    const timer = this.sourceTimers.get(source);
    if (timer) clearTimeout(timer);
    this.sourceTimers.delete(source);
    const revision = this.configGeneration;
    if (this.state().disabledSources.includes(source)) {
      this.health.set(source, { id: source, label: source, status: "disabled", checkedAt: now.toISOString() });
      return Promise.resolve();
    }
    const job = (async () => {
      try {
        const result = await withDeadline<{ snapshot: WeatherSnapshot | SportsSnapshot; health: SourceHealth }>(() => source === "nws" ? this.weatherProvider.getSnapshot(now) : this.sportsProvider.getSnapshot(now), this.sourceTimeoutMs);
        if (this.closed || revision !== this.configGeneration || this.state().disabledSources.includes(source)) return;
        const before = JSON.stringify(this.panels(now).map(({ id, version }) => ({ id, version })));
        if (source === "nws") {
          const snapshot = result.snapshot as WeatherSnapshot;
          this.weather = { ...snapshot,
            forecastObservedAt: snapshot.forecastObservedAt ?? (result.health.status === "ok" ? now.toISOString() : this.weather.forecastObservedAt),
            alertsObservedAt: snapshot.alertsObservedAt ?? (result.health.status === "ok" ? now.toISOString() : this.weather.alertsObservedAt),
          };
          this.store.setSnapshot(source, this.weather);
        } else {
          const previous = this.sports.games;
          this.sports = { games: (result.snapshot as SportsSnapshot).games.map((game) => {
            const old = previous.find((candidate) => candidate.id === game.id && candidate.league === game.league);
            const observedAt = game.observedAt ?? (result.health.status === "ok" ? now.toISOString() : old?.observedAt);
            return {
              ...game,
              observedAt,
              completedAt: game.status === "final" ? old?.completedAt ?? game.completedAt ?? now.toISOString() : undefined,
              scoreChangedAt: old && observedAt && Date.parse(observedAt) > Date.parse(old.observedAt ?? "") && scoreChanged(old, game) ? observedAt : old?.scoreChangedAt,
            };
          }) };
          this.store.setSnapshot(source, this.sports);
        }
        this.health.set(source, { ...result.health, lastSuccessAt: result.health.lastSuccessAt ?? (result.health.status === "ok" ? now.toISOString() : this.health.get(source)?.lastSuccessAt) });
        if (before !== JSON.stringify(this.panels(now).map(({ id, version }) => ({ id, version })))) this.generation++;
      } catch (error) {
        if (this.closed || revision !== this.configGeneration) return;
        this.health.set(source, { id: source, label: source, status: "degraded", checkedAt: now.toISOString(), lastSuccessAt: this.health.get(source)?.lastSuccessAt, detail: message(error) });
      } finally {
        if (!this.closed && revision === this.configGeneration) {
          try { this.store.setSourceHealth([...this.health.values()]); }
          catch (error) { this.logger?.warn({ error: message(error) }, "Could not persist source health"); }
          this.wake();
          if (!this.stopped) {
            const interval = source === "nws" ? Math.min(60, this.config.refreshIntervalSeconds)
              : this.sports.games.some((game) => game.status === "live" || game.status === "scheduled" && Date.parse(game.startsAt) - now.getTime() < 900_000) ? 30 : this.config.refreshIntervalSeconds;
            this.sourceTimers.set(source, setTimeout(() => { void this.refreshSource(source, new Date()); }, interval * 1000));
          }
        }
      }
    })().catch((error: unknown) => { this.logger?.warn({ error: message(error) }, "Source refresh failed"); });
    this.refreshes.set(source, job);
    void job.finally(() => { if (this.refreshes.get(source) === job) this.refreshes.delete(source); });
    return job;
  }

  async getPanels(now = new Date()): Promise<Panel[]> {
    const state = this.state();
    return this.panels(now).filter((panel) => isScreenEnabled(panel, state));
  }
  async getPanel(panelId: string, now = new Date()): Promise<Panel | null> { return this.panels(now).find((panel) => panel.id === panelId) ?? null; }
  async getStatus(now = new Date()): Promise<TidbytrStatus> {
    const panels = this.panels(now);
    const state = this.state();
    const request = { panels, now, state, policy: this.config.screenPolicy, timeZone: this.config.timezone };
    const next = choosePanel(request);
    const remaining = cycleRemainingMilliseconds(request);
    const nextAt = remaining && next.selectedPanelId === state.showing?.panelId
      ? new Date(now.getTime() + remaining) : now;
    const upcomingPanels = nextAt === now ? panels : this.panels(nextAt);
    const scheduled = nextAt === now ? next : choosePanel({ ...request, now: nextAt, panels: upcomingPanels });
    const frame = this.store.getPublishedFrame();
    const lastPublish = this.store.getLastPublish();
    const configured = Boolean(this.config.tidbytApiToken && this.config.tidbytDeviceId);
    const accepted = Boolean(configured && lastPublish?.ok && lastPublish.deviceId === this.config.tidbytDeviceId && lastPublish.installationId === this.config.installationId);
    const acceptedFrame = Boolean(configured && frame?.delivery === "tidbyt-cloud" && frame.deviceId === this.config.tidbytDeviceId && frame.installationId === this.config.installationId);
    return {
      display: {
        delivery: "tidbyt-cloud", width: 64, height: 32, configured,
        currentFrame: acceptedFrame && frame ? { panelId: frame.panel.id, renderedAt: frame.renderedAt } : null,
        currentPanel: acceptedFrame ? frame?.panel ?? null : null,
        fresh: acceptedFrame && this.isFrameFresh(frame, now), degradedReason: acceptedFrame ? frame?.degradedReason ?? null : null,
        apiAccepted: accepted, lastPublish,
      },
      config: sanitizeConfig(this.config),
      sourceHealth: (["clock", "nws", "sports", "local"] as const).map((id) => state.disabledSources.includes(id)
        ? { id, label: id, status: "disabled", checkedAt: now.toISOString() }
        : id === "clock" || id === "local" ? { id, label: id === "clock" ? "Clock baseline" : "Personal & ambient", status: "ok", checkedAt: now.toISOString() }
        : this.health.get(id) ?? { id, label: id, status: "degraded", checkedAt: now.toISOString(), detail: "Awaiting first refresh" }),
      decisions: this.store.getDecisions(),
      scheduler: {
        snoozedUntil: state.snoozedUntil, skippedPanelIds: state.skippedPanelIds, disabledSources: state.disabledSources,
        disabledKinds: SCREENS.filter((screen) => !isScreenEnabled(screen, state)).map(({ kind }) => kind),
        nextDecisionInSeconds: this.nextSchedulerRunAt ? Math.max(0, Math.ceil((this.nextSchedulerRunAt - now.getTime()) / 1000)) : this.decisionInterval(),
        nextPanel: upcomingPanels.find((panel) => panel.id === scheduled.selectedPanelId) ?? null, nextReason: scheduled.reason,
        manualHold: state.manualHold && Date.parse(state.manualHold.until) > now.getTime() ? state.manualHold : null,
      },
    };
  }
  async preview(panelId: string, now = new Date()): Promise<Buffer | null> {
    const panel = await this.getPanel(panelId, now);
    return panel ? (await this.renderDisplay(panel, now, this.renderer)).frame.webp : null;
  }

  private async renderDisplay(panel: Panel, now: Date, renderer: DisplayRenderer, clockActivity?: NowPlaying[]) {
    const config = this.config;
    const activity = panel.kind === "clock"
      ? clockActivity ?? this.nowPlaying ?? await readNowPlaying(config.nowPlaying)
      : [];
    const frame = await (activity.length ? renderer.render(panel, now, config, activity) : renderer.render(panel, now, config));
    return { frame, activity };
  }

  private stopNowPlayingPolling(): void {
    this.nowPlayingPoll?.abort();
    this.nowPlayingPoll = null;
    if (this.nowPlayingTimer) clearTimeout(this.nowPlayingTimer);
    this.nowPlayingTimer = null;
    this.nowPlaying = null;
  }

  private startNowPlayingPolling(): void {
    this.stopNowPlayingPolling();
    const options = this.config.nowPlaying;
    if (!process.env.SUPERVISOR_TOKEN || !(options?.spotifyEntity || options?.steamEntity)) return;
    const controller = new AbortController();
    this.nowPlayingPoll = controller;
    const poll = async () => {
      const observed = await readNowPlaying(options);
      if (controller.signal.aborted) return;
      const signature = JSON.stringify(observed);
      const activity = this.nowPlaying && signature === JSON.stringify(this.nowPlaying) ? this.nowPlaying : observed;
      this.nowPlaying = activity;
      this.nowPlayingTimer = setTimeout(() => { void poll(); }, NOW_PLAYING_POLL_MS);
      if (this.publications.size > 0 || this.publishedClockActivity === signature) return;
      const { showing } = this.state();
      if (showing?.kind !== "clock") return;
      const now = new Date();
      void this.trackPublication(this.publishFrame(undefined, now, 0, activity))
        .catch((error: unknown) => this.logger?.warn({ error: message(error) }, "Could not refresh the now-playing ticker"));
    };
    this.nowPlayingTimer = setTimeout(() => { void poll(); }, NOW_PLAYING_POLL_MS);
  }

  publish(panelId?: string, now = new Date(), holdSeconds = 60): Promise<{ decision: SchedulerDecision; panel: Panel | null }> {
    return this.trackPublication(this.publishFrame(panelId, now, holdSeconds));
  }
  private trackPublication<T>(work: Promise<T>): Promise<T> {
    this.publications.add(work);
    void work.then(() => this.publications.delete(work), () => this.publications.delete(work));
    return work;
  }
  private async publishFrame(
    panelId: string | undefined,
    now: Date,
    holdSeconds: number,
    clockActivity?: NowPlaying[],
  ): Promise<{ decision: SchedulerDecision; panel: Panel | null }> {
    if (this.closed) throw new Error("Runtime is closed");
    const startedAt = performance.now();
    const generation = ++this.generation;
    const candidates = this.panels(now);
    if (panelId && !candidates.some((panel) => panel.id === panelId && !isExpired(panel, now) && isScreenEnabled(panel, this.state()))) throw new Error("Requested panel is unavailable");
    const previousHold = this.state().manualHold;
    const reservedHold = panelId ? { panelId, until: new Date(now.getTime() + holdSeconds * 1000).toISOString() } : null;
    if (reservedHold) this.store.setSchedulerState({ ...this.state(), manualHold: reservedHold });
    const rollbackHold = () => {
      if (!this.closed && generation === this.generation && reservedHold && this.state().manualHold?.until === reservedHold.until) this.store.setSchedulerState({ ...this.state(), manualHold: previousHold });
    };
    const decision = choosePanel({ panels: candidates, now, state: this.state(), manualPanelId: panelId, policy: this.config.screenPolicy, timeZone: this.config.timezone });
    let panel = candidates.find((panel) => panel.id === decision.selectedPanelId) ?? null;
    if (clockActivity && (panel?.kind !== "clock" || this.state().showing?.kind !== "clock")) {
      return { decision: { ...decision, result: "not-shown" }, panel: null };
    }
    if (!panel) {
      await this.clearDisplay(generation);
      if (!this.closed && generation === this.generation) {
        this.store.setSchedulerState({ ...this.state(), skippedPanelIds: [], showing: null });
        this.store.addDecision(decision);
      }
      return { decision, panel: null };
    }
    let degradedReason: string | undefined;
    let rendered;
    try {
      rendered = await withDeadline(() => this.renderDisplay(panel!, now, this.renderer, clockActivity), 11_000);
      await validateDisplayFrame(rendered.frame);
    } catch (error) {
      if (this.closed || generation !== this.generation) return { decision: { ...decision, result: "not-shown", reason: "Superseded render" }, panel: null };
      this.store.addDecision({ ...decision, result: "not-shown", reason: message(error) });
      if (panelId || clockActivity) { rollbackHold(); throw error; }
      degradedReason = message(error);
      if (!isScreenEnabled({ kind: "clock", source: "clock" }, this.state())) {
        const failedIndex = clockCycleSlotIndex(panel!.kind);
        if (failedIndex >= 0 && this.config.screenPolicy.mode === "clock-cycle") {
          this.store.setSchedulerState(advanceClockCycle(this.state(), failedIndex));
        }
        throw error;
      }
      panel = clockPanel(now.toISOString(), this.config.timezone);
      rendered = await this.renderDisplay(panel, now, this.fallback);
    }
    const selected = panel;
    const { frame, activity } = rendered;
    const scoreInterrupted = !degradedReason && decision.reason === SCORE_CHANGE_INTERRUPT;
    const isCurrent = () => {
      const currentTime = new Date(now.getTime() + performance.now() - startedAt);
      if (this.closed || generation !== this.generation || isExpired(selected, currentTime)) return false;
      if (!clockActivity) return true;
      if (this.stopped || this.nowPlaying !== clockActivity) return false;
      const state = this.state();
      return state.showing?.kind === "clock" && choosePanel({
        panels: this.panels(currentTime), now: currentTime, state, policy: this.config.screenPolicy, timeZone: this.config.timezone,
      }).selectedPanelId === selected.id;
    };
    const commit = this.commitTail.then(async () => {
      if (!isCurrent()) return { decision: { ...decision, result: "not-shown" as const, reason: "Superseded render" }, panel: null };
      try {
        const hold = this.state().manualHold;
        const result = await this.transport.push(frame, {
          apiToken: this.config.tidbytApiToken, deviceId: this.config.tidbytDeviceId,
          installationId: this.config.installationId,
          isCurrent,
          background: !selected.critical && !scoreInterrupted && !panelId
            && !(decision.reason === LIVE_GAME_DISPLAY && (this.state().showing?.panelId !== selected.id || this.state().showing?.kind !== selected.kind)) && !(hold && Date.parse(hold.until) > now.getTime())
            && !(this.config.screenPolicy.mode === "clock-cycle" && this.state().showing?.panelId !== selected.id),
        });
        this.store.setLastPublish(result);
        if (!result.ok) throw new Error(result.message);
        if (this.closed || generation !== this.generation) return { decision: { ...decision, result: "not-shown" as const, reason: "Superseded commit" }, panel: null };
        await this.publisher.publish(frame);
        if (this.closed || generation !== this.generation) return { decision: { ...decision, result: "not-shown" as const, reason: "Superseded commit" }, panel: null };
        this.store.setPublishedFrame({ panel: selected, renderedAt: frame.renderedAt,
          delivery: "tidbyt-cloud", deviceId: result.deviceId, installationId: result.installationId,
          validUntil: new Date(Math.min(Date.parse(selected.expiresAt), now.getTime() + 60_000)).toISOString(),
          sha256: createHash("sha256").update(frame.webp).digest("hex"), degradedReason });
        if (selected.kind === "clock") this.publishedClockActivity = JSON.stringify(activity);
        if (!clockActivity) {
          let state = recordShown(this.state(), selected, now, this.config.screenPolicy, scoreInterrupted);
          if (degradedReason && this.config.screenPolicy.mode === "clock-cycle") {
            const failedKind = candidates.find((candidate) => candidate.id === decision.selectedPanelId)?.kind;
            const failedIndex = failedKind && decision.reason !== SCORE_CHANGE_INTERRUPT ? clockCycleSlotIndex(failedKind) : -1;
            if (failedIndex >= 0) state = { ...advanceClockCycle(state, failedIndex),
              showing: { panelId: selected.id, startedAt: now.toISOString(), version: selected.version ?? "" }, manualHold: null };
          }
          if (panelId && selected.id === panelId && !degradedReason) state = { ...state, manualHold: { panelId, until: new Date(now.getTime() + holdSeconds * 1000).toISOString() } };
          this.store.setSchedulerState(state);
        }
        const published: SchedulerDecision = { ...decision, selectedPanelId: selected.id, selectedPanelTitle: selected.title, result: "published", reason: degradedReason ? `Degraded clock fallback: ${degradedReason}` : clockActivity ? "Now-playing ticker updated" : decision.reason };
        this.store.addDecision(published);
        return { decision: published, panel: selected };
      } catch (error) {
        this.store.addDecision({ ...decision, result: "not-shown", reason: message(error) });
        rollbackHold();
        throw error;
      }
    });
    this.commitTail = commit.catch(() => undefined);
    return commit;
  }
  private clearDisplay(generation: number): Promise<unknown> {
    const clear = this.commitTail.then(async () => {
      if (this.closed || generation !== this.generation) return;
      const { tidbytApiToken: apiToken, tidbytDeviceId: deviceId, installationId } = this.config;
      const targets = [this.store.getPublishedFrame(), this.store.getLastPublish()];
      if (!apiToken || !deviceId || !targets.some((target) => target?.deviceId === deviceId && target.installationId === installationId)) return;
      try {
        await this.transport.remove({ apiToken, deviceId, installationId });
        if (!this.closed) this.store.clearPublishedFrame();
      } catch (error) {
        if (!this.closed) this.store.addDecision({
          id: randomUUID(), decidedAt: new Date().toISOString(), selectedPanelId: null,
          selectedPanelTitle: null, reason: `Could not clear the display: ${message(error)}`, result: "not-shown", skipped: [],
        });
        throw error;
      }
    });
    this.commitTail = clear.catch(() => undefined);
    return clear;
  }
  push(panelId?: string, now = new Date()) { return this.publish(panelId, now); }
  async getPublishedPreview(): Promise<Buffer | null> {
    const metadata = this.store.getPublishedFrame();
    if (metadata?.delivery !== "tidbyt-cloud" || metadata.deviceId !== this.config.tidbytDeviceId || metadata.installationId !== this.config.installationId) return null;
    const frame = await this.publisher.readCurrentFrame();
    return frame && createHash("sha256").update(frame).digest("hex") === metadata.sha256 ? frame : null;
  }

  async skip(panelId?: string, now = new Date()): Promise<SchedulerDecision> {
    const id = panelId ?? this.store.getPublishedFrame()?.panel.id;
    if (!id) throw new Error("No panel to skip");
    const state = markSkipped(this.state(), id);
    this.store.setSchedulerState({ ...state, manualHold: state.manualHold?.panelId === id ? null : state.manualHold });
    const decision = this.action("Manual skip", now, id);
    await this.publish(undefined, now);
    return decision;
  }
  async snooze(minutes: number, now = new Date()): Promise<SchedulerDecision> {
    this.store.setSchedulerState({ ...snoozeUntil(this.state(), new Date(now.getTime() + minutes * 60_000)), manualHold: null });
    const decision = this.action(`Snoozed for ${minutes} minutes`, now);
    await this.publish(undefined, now);
    return decision;
  }
  async setSourceEnabled(sourceId: SourceId, enabled: boolean, now = new Date()): Promise<SchedulerDecision> {
    if (sourceId === "clock" && !enabled) throw new Error("Clock baseline cannot be disabled");
    this.store.setSchedulerState({ ...setSourceEnabled(this.state(), sourceId, enabled), manualHold: null });
    this.configGeneration++;
    this.refreshes.clear();
    if (!enabled) {
      const timer = this.sourceTimers.get(sourceId);
      if (timer) clearTimeout(timer);
      this.sourceTimers.delete(sourceId);
    }
    const decision = this.action(`${sourceId} ${enabled ? "enabled" : "disabled"}`, now);
    await this.publish(undefined, now);
    if (!this.stopped) void this.refreshSources(now);
    return decision;
  }
  async setScreenEnabled(kind: PanelKind, enabled: boolean, now = new Date()): Promise<SchedulerDecision> {
    const screen = SCREENS.find((entry) => entry.kind === kind);
    if (!screen) throw new Error("Unknown screen");
    const state = this.store.getSchedulerState(this.config.quietHours);
    const disabledKinds = new Set(state.disabledKinds);
    // Convert a legacy group switch to individual switches when that group is edited.
    if (state.disabledSources.includes(screen.source)) {
      for (const sibling of SCREENS.filter((entry) => entry.source === screen.source)) disabledKinds.add(sibling.kind);
    }
    if (enabled) disabledKinds.delete(kind);
    else disabledKinds.add(kind);
    if (kind === "starfield" && enabled && !this.config.starfieldEnabled) {
      const next = { ...this.config, starfieldEnabled: true };
      this.store.setOptions(next);
      this.config = next;
    }
    this.store.setSchedulerState({
      ...setSourceEnabled(state, screen.source, true),
      disabledKinds: [...disabledKinds],
      manualHold: this.panels(now).find((panel) => panel.id === state.manualHold?.panelId)?.kind === kind ? null : state.manualHold,
    });
    const decision = this.action(`${screen.label} ${enabled ? "enabled" : "disabled"}`, now);
    await this.publish(undefined, now).catch((error: unknown) => this.logger?.warn({ error: message(error) }, "Screen preference saved; cloud update failed"));
    if (enabled && state.disabledSources.includes(screen.source) && !this.stopped) void this.refreshSources(now);
    return decision;
  }
  private action(reason: string, now: Date, panelId: string | null = null): SchedulerDecision {
    const decision: SchedulerDecision = { id: randomUUID(), decidedAt: now.toISOString(), selectedPanelId: panelId, selectedPanelTitle: null, reason, result: "skipped", skipped: [] };
    this.store.addDecision(decision);
    return decision;
  }
  private state() {
    const state = this.store.getSchedulerState(this.config.quietHours);
    if (!this.config.starfieldEnabled && !state.disabledKinds.includes("starfield")) {
      return { ...state, disabledKinds: [...state.disabledKinds, "starfield" as const] };
    }
    return state;
  }
  private panels(now: Date): Panel[] {
    return buildPanels(this.config, { ...this.weather, forecast: this.weather.forecastObservedAt ? this.weather.forecast : null, alerts: this.weather.alertsObservedAt ? this.weather.alerts : [] },
      { games: this.sports.games.filter((game) => game.observedAt && Number.isFinite(Date.parse(game.observedAt))) }, now);
  }
  private makeWeatherProvider() { return new NwsProvider({ latitude: this.config.latitude, longitude: this.config.longitude, userAgent: this.config.nwsContact, initialSnapshot: this.weather, forecastRefreshMs: this.config.refreshIntervalSeconds * 1000 }); }
  private makeSportsProvider() { return new EspnSportsProvider({ favoriteTeams: this.config.favoriteTeams, initialSnapshot: this.sports }); }
  private isFrameFresh(frame: PublishedFrame | null, now: Date): boolean {
    return Boolean(frame && Date.parse(frame.validUntil) > now.getTime() && !isExpired(frame.panel, now) && (!["clock", "baby-age"].includes(frame.panel.kind) || Math.floor(Date.parse(frame.renderedAt) / 60_000) === Math.floor(now.getTime() / 60_000)));
  }
  private decisionInterval(): number { return Math.min(this.config.screenPolicy.minimumDwellSeconds, this.config.schedulerIntervalSeconds); }
  private nextPublishDelay(now = new Date()): number {
    const remaining = cycleRemainingMilliseconds({ panels: this.panels(now), state: this.state(), now, policy: this.config.screenPolicy });
    return Math.max(50, Math.min(this.decisionInterval() * 1000, 60_000 - now.getTime() % 60_000, remaining ?? Infinity));
  }
  private wake(): void { if (!this.stopped) this.scheduleNextPush(0); }
  private scheduleNextPush(delayMs: number): void {
    if (this.stopped || this.closed) return;
    if (this.schedulerTimer) clearTimeout(this.schedulerTimer);
    this.nextSchedulerRunAt = Date.now() + delayMs;
    this.schedulerTimer = setTimeout(() => {
      this.schedulerTimer = null;
      void this.publish().catch((error: unknown) => this.logger?.warn({ error: message(error) }, "Scheduled publish failed")).finally(() => {
        if (!this.stopped && !this.schedulerTimer) this.scheduleNextPush(this.nextPublishDelay());
      });
    }, delayMs);
  }
}
function scoreChanged(previous: SportsGame, current: SportsGame): boolean {
  if (current.status === "scheduled" || previous.status === "final" && current.status === "live") return false;
  const sameOrientation = previous.team === current.team;
  const previousTeamScore = sameOrientation ? previous.teamScore : previous.opponentScore;
  const previousOpponentScore = sameOrientation ? previous.opponentScore : previous.teamScore;
  // Scheduled games may omit their scores. A game going live at zero is a normal rotation update.
  const changed = (before?: number, after?: number) => after !== undefined && before !== after &&
    (before !== undefined || previous.status === "scheduled" && after > 0);
  if (changed(previousTeamScore, current.teamScore) || changed(previousOpponentScore, current.opponentScore)) return true;
  if (current.set === undefined || current.status !== "live") return false;
  if (current.set !== previous.set) return (current.teamSetPoints ?? 0) > 0 || (current.opponentSetPoints ?? 0) > 0;
  return changed(sameOrientation ? previous.teamSetPoints : previous.opponentSetPoints, current.teamSetPoints) ||
    changed(sameOrientation ? previous.opponentSetPoints : previous.teamSetPoints, current.opponentSetPoints);
}

function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
