// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sanitizeConfig } from "../src/core/config.js";
import { clockPanel } from "../src/core/panels.js";
import { DEFAULT_SCREEN_POLICY } from "../src/core/policy.js";
import { SCREENS } from "../src/core/screens.js";
import type { Panel, TidbytrStatus } from "../src/core/types.js";
import { App } from "../src/web/src/App.js";
import { testConfig } from "./helpers/fakes.js";

const now = "2026-06-28T12:07:00.000Z";
const clock = clockPanel(now, "UTC");
const forecast: Panel = { ...clock, id: "forecast", kind: "forecast", source: "nws", title: "Forecast" };

function dashboard() {
  const status: TidbytrStatus = {
    display: {
      delivery: "tidbyt-cloud", width: 64, height: 32, configured: true, apiAccepted: false,
      lastPublish: null, currentFrame: null, currentPanel: null, fresh: false, degradedReason: null,
    },
    config: sanitizeConfig(testConfig({ timezone: "UTC", screenPolicy: DEFAULT_SCREEN_POLICY })),
    sourceHealth: [],
    decisions: [],
    scheduler: {
      snoozedUntil: null, disabledKinds: [], disabledSources: [], skippedPanelIds: [],
      nextDecisionInSeconds: 15, nextPanel: forecast, nextReason: "Clock-led cycle", manualHold: null,
    },
  };
  const requests: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  let panels = [clock, forecast];
  let reachable = true;
  let replyToAction: (() => Response | Promise<Response>) | undefined;
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, options) => {
    const path = new URL(String(url), window.location.origin).pathname.split("/api/").at(-1)!;
    if (!reachable) return Response.json({}, { status: 503 });
    if (path === "status") return Response.json(status);
    if (path === "panels") return Response.json({ panels });
    const body = JSON.parse(String(options?.body));
    requests.push({ path, method: options?.method ?? "GET", body });
    if (replyToAction) return replyToAction();
    if (path === "config") {
      status.config = { ...status.config, ...body, screenPolicy: { ...status.config.screenPolicy, ...(body.screenPolicy as Partial<typeof DEFAULT_SCREEN_POLICY>) } };
    }
    if (path === "actions/screen") status.scheduler.disabledKinds = [body.kind as Panel["kind"]];
    if (path === "actions/snooze") status.scheduler.snoozedUntil = "2099-01-01T12:00:00.000Z";
    return Response.json({ panel: panels.find((panel) => panel.id === body.panelId) });
  });
  vi.stubGlobal("fetch", fetch);
  return {
    fetch, requests, status, user: userEvent.setup(),
    setPanels: (value: Panel[]) => { panels = value; },
    setReachable: (value: boolean) => { reachable = value; },
    setActionReply: (value: typeof replyToAction) => { replyToAction = value; },
  };
}

function openDashboard(hash = "") {
  window.history.replaceState(null, "", "/api/hassio_ingress/session/" + hash);
  return render(createElement(App));
}

function input(name: string) {
  return screen.getByLabelText(name) as HTMLInputElement;
}

function formFor(buttonName: string) {
  const button = screen.getByRole("button", { name: buttonName }) as HTMLButtonElement;
  if (!button.form) throw new Error(`No form for ${buttonName}`);
  return within(button.form);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("dashboard", () => {
  it("MANAGE-02.1 skips to the current view without changing routes or sending an empty preview", async () => {
    const { user, requests } = dashboard();
    openDashboard("#display");
    await screen.findByRole("heading", { name: "Display", level: 1 });
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Skip to content" }));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(window.location.hash).toBe("#display");
    expect(screen.getByRole("link", { name: "Display" }).getAttribute("aria-current")).toBe("page");
    expect((screen.getByRole("button", { name: "Show on Tidbyt" }) as HTMLButtonElement).disabled).toBe(true);
    expect(requests).toEqual([]);
  });

  it("MANAGE-01.1 loads through Ingress, previews without pushing, and handles manual display, skip and snooze", async () => {
    const { user, requests, status, fetch } = dashboard();
    status.display.currentPanel = clock;
    status.display.currentFrame = { panelId: clock.id, renderedAt: now };
    status.display.apiAccepted = true;
    status.display.degradedReason = "Fallback clock";
    status.scheduler.manualHold = { panelId: clock.id, until: "2099-01-01T12:00:00.000Z" };
    openDashboard("#missing");
    expect(screen.getByText("Loading dashboard…")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Display", level: 1 })).toBeTruthy();
    expect(screen.getByText("Cloud accepted")).toBeTruthy();
    expect(screen.getByText(/Showing manually until/)).toBeTruthy();
    expect(screen.getByText(/Fallback display/)).toBeTruthy();
    expect(screen.getByRole("img", { name: "Last image accepted by the Tidbyt API" }).getAttribute("src")).toContain("/api/hassio_ingress/session/api/display/current.webp");
    expect(fetch).toHaveBeenCalledWith("/api/hassio_ingress/session/api/status");

    await user.click(screen.getByRole("button", { name: "Preview next" }));
    expect(screen.getByRole("img", { name: "Forecast preview" }).getAttribute("src")).toContain("/api/panels/forecast/preview.webp");
    expect(requests).toEqual([]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Screen to preview" }), "clock");
    await user.click(screen.getByRole("button", { name: "Show on Tidbyt" }));
    await user.click(screen.getByRole("button", { name: "Skip current" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Snooze duration" }), "30");
    await user.click(screen.getByRole("button", { name: "Snooze" }));
    expect(await screen.findByText(/Snoozed until/)).toBeTruthy();
    expect(requests).toEqual([
      { path: "actions/push", method: "POST", body: { panelId: "clock" } },
      { path: "actions/skip", method: "POST", body: { panelId: "clock" } },
      { path: "actions/snooze", method: "POST", body: { minutes: 30 } },
    ]);
  });

  it("recovers from failed status requests and reports image and display errors", async () => {
    const app = dashboard();
    app.setReachable(false);
    app.status.display.currentPanel = clock;
    app.status.scheduler.nextPanel = clock;
    openDashboard();
    expect(await screen.findByText("Dashboard offline")).toBeTruthy();
    app.setReachable(true);
    await app.user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(`Continuing ${clock.title}`)).toBeTruthy();
    expect(screen.getByText("Waiting for delivery")).toBeTruthy();
    await app.user.click(screen.getByRole("button", { name: "Preview next" }));
    const image = screen.getByRole("img", { name: `${clock.title} preview` });
    fireEvent.error(image);
    expect(screen.getByText("Image unavailable")).toBeTruthy();
    const show = screen.getByRole("button", { name: "Show on Tidbyt" });
    for (const [payload, code, expected] of [
      [{ message: "Display timed out" }, 500, "Display timed out"],
      [{ error: "Display unavailable" }, 503, "Display unavailable"],
      [{}, 500, "Action failed"],
      [{ panel: forecast }, 200, "A higher-priority screen took over."],
    ] as const) {
      app.setActionReply(() => Response.json(payload, { status: code }));
      await app.user.click(show);
      expect((await screen.findByRole("alert")).textContent).toBe(expected);
    }
  });

  it("suppresses duplicate actions and polls, then resumes dashboard refreshes", async () => {
    vi.useFakeTimers();
    const app = dashboard();
    let finishAction!: (response: Response) => void;
    app.setActionReply(() => new Promise((resolve) => { finishAction = resolve; }));
    openDashboard();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const button = screen.getByRole("button", { name: "Snooze" }) as HTMLButtonElement;
    fireEvent.submit(button.form!);
    fireEvent.submit(button.form!);
    expect(app.requests).toHaveLength(1);
    expect(button.disabled).toBe(true);

    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(app.fetch).toHaveBeenCalledTimes(3);
    await act(async () => { finishAction(Response.json({})); });
    expect(button.disabled).toBe(false);
    expect(app.fetch).toHaveBeenCalledTimes(5);

    app.setReachable(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByText("Dashboard offline")).toBeTruthy();
    expect(button.disabled).toBe(true);
  });

  it("keeps the freshest dashboard data when an old refresh finishes late", async () => {
    vi.useFakeTimers();
    const app = dashboard();
    let finishOldStatus!: (response: Response) => void;
    app.fetch.mockImplementationOnce(() => new Promise((resolve) => { finishOldStatus = resolve; }));
    openDashboard();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByText("Waiting for delivery")).toBeTruthy();
    await act(async () => { finishOldStatus(Response.json({}, { status: 503 })); });
    expect(screen.getByText("Waiting for delivery")).toBeTruthy();
    expect(screen.queryByText("Dashboard offline")).toBeNull();
  });

  it("shows unavailable screens and unconfigured delivery diagnostics", async () => {
    const app = dashboard();
    app.setPanels([]);
    app.status.scheduler.nextPanel = null;
    app.status.display.configured = false;
    app.status.config.tidbytDeviceId = "";
    openDashboard();
    expect(await screen.findByText("Setup required")).toBeTruthy();
    expect(screen.getByText("No screen scheduled")).toBeTruthy();
    expect(screen.getByText("No screens available")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Show on Tidbyt" }) as HTMLButtonElement).disabled).toBe(true);
    await app.user.click(screen.getByRole("link", { name: "Diagnostics" }));
    expect(await screen.findByText(/Set the Tidbyt API token/)).toBeTruthy();
    expect(screen.getByText("Unconfigured")).toBeTruthy();
    expect(screen.getByText("No activity yet.")).toBeTruthy();
  });

  it("ACCESS-01.3 shows a cloud delivery failure separately from an offline dashboard", async () => {
    const { status } = dashboard();
    status.display.lastPublish = {
      ok: false, status: 503, message: "Service unavailable", attemptCount: 3,
      publishedAt: now, renderedAt: now, panelId: clock.id,
    };
    openDashboard();
    expect(await screen.findByText("Delivery issue")).toBeTruthy();
    expect(screen.queryByText("Dashboard offline")).toBeNull();
  });

  it("shows delivery outcomes, source details and recent scheduler decisions", async () => {
    const app = dashboard();
    app.status.scheduler.disabledKinds = SCREENS.map(({ kind }) => kind);
    app.status.display.lastPublish = {
      ok: false, status: 503, message: "Service unavailable", attemptCount: 3,
      publishedAt: now, renderedAt: now, panelId: clock.id,
    };
    app.status.sourceHealth = [
      { id: "nws", label: "Weather", status: "ok", checkedAt: now },
      { id: "sports", label: "Sports", status: "degraded", checkedAt: now, detail: "Timeout" },
    ];
    app.status.decisions = [
      { id: "one", decidedAt: now, selectedPanelId: clock.id, selectedPanelTitle: clock.title, reason: "Scheduled", result: "published", skipped: [] },
      { id: "two", decidedAt: now, selectedPanelId: null, selectedPanelTitle: null, reason: "No panel", result: "not-shown", skipped: [] },
    ];
    openDashboard("#diagnostics");
    expect(await screen.findByText("Screens off")).toBeTruthy();
    expect(screen.getByText("Service unavailable")).toBeTruthy();
    expect(screen.getByText("degraded · Timeout")).toBeTruthy();
    expect(screen.getByText("published · Scheduled")).toBeTruthy();
    expect(screen.getByText("No panel")).toBeTruthy();
  });

  it("MANAGE-01.5 saves screen preferences, Spotify and Steam settings, and favorite teams", async () => {
    const { user, requests } = dashboard();
    openDashboard("#screens");
    await screen.findByRole("heading", { name: "Screens", level: 1 });
    const clockSwitch = screen.getByRole("switch", { name: "Clock" }) as HTMLInputElement;
    expect(clockSwitch.checked).toBe(true);
    await user.click(clockSwitch);
    await waitFor(() => expect(clockSwitch.checked).toBe(false));
    await user.click(screen.getByText("Now playing ticker"));
    await user.type(input("Spotify player"), "media_player.music");
    await user.type(input("Steam Now playing sensor"), "sensor.our_steam");
    await user.click(screen.getByRole("button", { name: "Save ticker" }));
    await waitFor(() => expect(input("Spotify player").value).toBe("media_player.music"));
    await user.click(screen.getByText("Favorite teams"));
    await user.click(screen.getByRole("button", { name: "Select all college teams" }));
    await user.type(input("Pro teams"), "KC, DEN");
    await user.click(screen.getByRole("button", { name: "Save teams" }));
    expect(requests[0]).toMatchObject({ path: "actions/screen", body: { kind: "clock", enabled: false } });
    expect(requests[1]).toEqual({ path: "config", method: "PUT", body: { nowPlaying: { spotifyEntity: "media_player.music", steamEntity: "sensor.our_steam" } } });
    expect(requests[2]?.body.favoriteTeams).toEqual(expect.arrayContaining(["KC", "DEN"]));
    expect(requests[2]?.body.favoriteTeams).toHaveLength(8);
  });

  it("MANAGE-01.3 adds, edits, and removes child profiles", async () => {
    const { user, requests } = dashboard();
    openDashboard("#screens");
    await screen.findByRole("heading", { name: "Screens", level: 1 });
    await user.click(screen.getByText("Child profiles"));
    expect(screen.getByText("No age screens configured.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add child" }));
    await user.click(screen.getByRole("button", { name: "Add child" }));
    await user.type(input("Child 1 name"), "Sample");
    fireEvent.change(input("Child 1 birth date"), { target: { value: "2026-01-02" } });
    await user.selectOptions(screen.getByLabelText("Child 1 style"), "girl");
    await user.click(screen.getByRole("button", { name: "Remove child 2" }));
    await user.click(screen.getByRole("button", { name: "Save profiles" }));
    expect(requests[0]?.body).toEqual({
      children: [{ id: expect.any(String), name: "Sample", birthDate: "2026-01-02", style: "girl" }],
      babyBirthDate: "", babyName: "",
    });
    await user.click(screen.getByRole("button", { name: "Remove child 1" }));
    await user.click(screen.getByRole("button", { name: "Save profiles" }));
    expect(requests[1]?.body.children).toEqual([]);
  });

  it("supports legacy browsers without randomUUID and caps child profiles at twenty", async () => {
    const { user, status } = dashboard();
    status.config.children = Array.from({ length: 19 }, (_, index) => ({
      id: `existing-${index}`, name: `Sample ${index}`, birthDate: "2026-01-02", style: "neutral",
    }));
    vi.stubGlobal("crypto", {});
    openDashboard("#screens");
    await screen.findByRole("heading", { name: "Screens", level: 1 });
    await user.click(screen.getByText("Child profiles"));
    const add = screen.getByRole("button", { name: "Add child" }) as HTMLButtonElement;
    await user.click(add);
    expect(screen.getByLabelText("Child 20 name")).toBeTruthy();
    expect(add.disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Remove child 20" }));
    expect(add.disabled).toBe(false);
  });

  it("MANAGE-01.4 saves clock-led and priority rotation options and turns quiet hours on and off", async () => {
    const { user, requests } = dashboard();
    openDashboard("#settings");
    await screen.findByRole("heading", { name: "Settings", level: 1 });
    await user.clear(input("Clock (seconds)"));
    await user.type(input("Clock (seconds)"), "45");
    await user.click(screen.getByRole("button", { name: "Save rotation" }));
    expect(requests[0]?.body.screenPolicy).toEqual({ mode: "clock-cycle", clockSeconds: 45, screenSeconds: 15 });
    await user.selectOptions(screen.getByLabelText("Mode"), "priority");
    await user.click(screen.getByRole("button", { name: "Save rotation" }));
    expect(requests[1]?.body.screenPolicy).toMatchObject({ mode: "priority", minimumDwellSeconds: 20 });
    const quiet = formFor("Save quiet hours");
    await user.click(quiet.getByRole("checkbox", { name: "Enabled" }));
    await user.click(quiet.getByRole("button", { name: "Save quiet hours" }));
    await waitFor(() => expect(requests[2]?.body.quietHours).toEqual({ start: "22:00", end: "06:00" }));
    await user.click(formFor("Save quiet hours").getByRole("checkbox", { name: "Enabled" }));
    await user.click(screen.getByRole("button", { name: "Save quiet hours" }));
    expect(requests[3]?.body.quietHours).toBeNull();
  });
});

describe("dashboard browser entry point", () => {
  it("mounts the dashboard into the root element even with React Strict Mode", async () => {
    dashboard();
    window.history.replaceState(null, "", "/");
    const root = document.createElement("div");
    root.id = "root";
    document.body.append(root);
    const { createRoot } = await import("react-dom/client");
    const mounted = createRoot(root);
    // Capture the real root so the entry point can be unmounted after the test.
    vi.doMock("react-dom/client", async (importOriginal) => ({
      ...await importOriginal<typeof import("react-dom/client")>(),
      createRoot: vi.fn(() => mounted),
    }));
    try {
      await import("../src/web/src/main.js");
      expect(await screen.findByRole("heading", { name: "Display", level: 1 })).toBeTruthy();
    } finally {
      await act(async () => { mounted.unmount(); });
      root.remove();
      vi.doUnmock("react-dom/client");
    }
  });
});
