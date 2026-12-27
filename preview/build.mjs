// Run after build:web on Cloudflare Pages only. No add-on runtime or credentials.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tsImport } from "tsx/esm/api";

const { renderPanel } = await tsImport("../src/renderer/renderer.ts", import.meta.url);
const { DEFAULT_SCREEN_POLICY } = await tsImport("../src/core/policy.ts", import.meta.url);
const dir = new URL("../dist/web/", import.meta.url);
const now = new Date("2026-06-28T14:30:00Z");
const panels = [
  { id: "weather", kind: "forecast", title: "Partly cloudy", payload: { temperature: 72, high: 78, low: 58, shortForecast: "Partly Cloudy" } },
  { id: "clock", kind: "clock", title: "Clock", payload: { timezone: "America/Chicago" } },
];
for (const panel of panels) {
  const data = await renderPanel(panel, now, "America/Chicago");
  const path = new URL("api/panels/" + panel.id + "/", dir);
  await mkdir(path, { recursive: true });
  await writeFile(new URL("preview.webp", path), data.webp);
  if (panel === panels[0]) {
    await mkdir(new URL("api/display/", dir), { recursive: true });
    await writeFile(new URL("api/display/current.webp", dir), data.webp);
  }
}
const status = {
  display: { configured: true, apiAccepted: false, currentPanel: panels[0], currentFrame: { renderedAt: now } },
  scheduler: { disabledKinds: [], nextPanel: panels[1], nextReason: "Sample rotation" },
  config: { timezone: "America/Chicago", favoriteTeams: [], children: [], screenPolicy: DEFAULT_SCREEN_POLICY, installationId: "Preview" },
  decisions: [], sourceHealth: [],
};
await writeFile(new URL("api/status.json", dir), JSON.stringify(status));
await writeFile(new URL("api/panels.json", dir), JSON.stringify({ panels }));
const index = new URL("index.html", dir);
const page = await readFile(index, "utf8");
await writeFile(index, page.replace("<body>", `<body>
  <div style="text-align:center;padding:12px">Read-only preview with sample data. No display is connected.</div>
  <script>
    const request = window.fetch.bind(window);
    window.fetch = (url, options) => options?.method && options.method !== "GET"
      ? Promise.resolve(Response.json({ message: "Changes are disabled in this preview." }, { status: 403 }))
      : request(url + ".json", options);
  </script>`));
await writeFile(new URL("_headers", dir), "/*\n  X-Robots-Tag: noindex\n");
