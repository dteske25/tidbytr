import type { ScreenPolicy } from "./policy.js";
export type PanelKind =
  | "clock"
  | "baby-age"
  | "starfield"
  | "nws-alert"
  | "forecast"
  | "upcoming-game"
  | "live-score"
  | "final-score";

export type SourceId = "clock" | "nws" | "sports" | "local";

export type AlertSeverity = "warning" | "watch" | "advisory";

export type SourceStatus = "ok" | "degraded" | "error" | "disabled";

export interface FrameBundle {
  panelId: string;
  width: 64;
  height: 32;
  mimeType: "image/webp";
  encoding: "webp";
  webp: Buffer;
  renderedAt: string;
}

export interface Panel {
  id: string;
  kind: PanelKind;
  source: SourceId;
  title: string;
  priority: number;
  createdAt: string;
  ttlSeconds: number;
  expiresAt: string;
  critical?: boolean;
  scoreChangedAt?: string;
  version?: string;
  payload: unknown;
}

export interface SchedulerDecision {
  id: string;
  decidedAt: string;
  selectedPanelId: string | null;
  selectedPanelTitle: string | null;
  reason: string;
  result: "selected" | "skipped" | "published" | "not-shown";
  skipped: Array<{ panelId: string; reason: string }>;
}

export interface SourceHealth {
  id: SourceId;
  label: string;
  status: SourceStatus;
  checkedAt: string;
  detail?: string;
  lastSuccessAt?: string;
}

export interface PublishResult {
  ok: boolean;
  status: number;
  message: string;
  attemptCount: number;
  publishedAt: string;
  renderedAt: string;
  panelId: string;
  framePath?: string;
  delivery?: "tidbyt-cloud";
  deviceId?: string;
  installationId?: string;
}

export interface ChildProfile {
  id: string;
  name: string;
  birthDate: string;
  style: "boy" | "girl" | "neutral";
}

export interface NowPlayingOptions {
  spotifyEntity: string;
  steamEntity: string;
}

export interface NowPlaying {
  source: "spotify" | "steam";
  title: string;
  artist?: string;
}

export interface HomeAssistantOptions {
  nowPlaying?: NowPlayingOptions;
  tidbytApiToken: string;
  tidbytDeviceId: string;
  installationId: string;
  timezone: string;
  latitude: number;
  longitude: number;
  nwsContact: string;
  favoriteTeams: string[];
  children?: ChildProfile[];
  babyBirthDate: string;
  babyName: string;
  starfieldEnabled: boolean;
  logLevel: "trace" | "debug" | "info" | "warn" | "error";
  schedulerIntervalSeconds: number;
  refreshIntervalSeconds: number;
  screenPolicy: ScreenPolicy;
  quietHours: QuietHours | null;
}

export interface QuietHours {
  start: string;
  end: string;
}

export interface RuntimeConfig extends HomeAssistantOptions {
  dataDir: string;
  host: string;
  port: number;
}

export interface DisplayHistory {
  lastShownAt: string;
  version: string;
  showCount: number;
  scoreChangedAt?: string;
}

export interface PublishedFrame {
  delivery?: "tidbyt-cloud";
  deviceId?: string;
  installationId?: string;
  panel: Panel;
  renderedAt: string;
  validUntil: string;
  sha256: string;
  degradedReason?: string;
}

export interface SchedulerState {
  cycleNextIndex: number;
  snoozedUntil: string | null;
  skippedPanelIds: string[];
  disabledSources: SourceId[];
  disabledKinds: PanelKind[];
  quietHours: QuietHours | null;
  history: Record<string, DisplayHistory>;
  showing: { panelId: string; startedAt: string; version: string; kind?: PanelKind; scoreInterrupt?: boolean } | null;
  manualHold: { panelId: string; until: string } | null;
}

export interface SchedulerRequest {
  panels: Panel[];
  now: Date;
  state: SchedulerState;
  manualPanelId?: string;
  policy?: ScreenPolicy;
  timeZone?: string;
}

export interface TidbytrStatus {
  display: {
    delivery: "tidbyt-cloud";
    width: 64;
    height: 32;
    configured: boolean;
    currentFrame: { panelId: string; renderedAt: string } | null;
    apiAccepted: boolean;
    lastPublish: PublishResult | null;
    currentPanel: Panel | null;
    fresh: boolean;
    degradedReason: string | null;
  };
  config: SanitizedConfig;
  sourceHealth: SourceHealth[];
  decisions: SchedulerDecision[];
  scheduler: {
    snoozedUntil: string | null;
    skippedPanelIds: string[];
    disabledSources: SourceId[];
    disabledKinds: PanelKind[];
    nextDecisionInSeconds: number;
    nextPanel: Panel | null;
    nextReason: string;
    manualHold: SchedulerState["manualHold"];
  };
}

export type SanitizedConfig = Omit<RuntimeConfig, "tidbytApiToken"> & { apiTokenConfigured: boolean };
