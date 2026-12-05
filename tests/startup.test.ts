import { afterEach, describe, expect, it, vi } from "vitest";
import { testConfig } from "./helpers/fakes.js";

const config = testConfig({ host: "127.0.0.1", port: 8787 });

function mockStartup() {
  const app = {
    listen: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    close: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    log: { error: vi.fn() },
  };
  const signals = new Map<string, () => void>();
  const once = process.once.bind(process);
  vi.spyOn(process, "once").mockImplementation((event, listener) => {
    if (event === "SIGINT" || event === "SIGTERM") {
      signals.set(event, listener);
      return process;
    }
    return once(event, listener);
  });
  const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  const buildApp = vi.fn().mockResolvedValue(app);
  vi.doMock("../src/server/app.js", () => ({ buildApp }));
  vi.doMock("../src/core/config.js", () => ({ loadRuntimeConfig: () => config }));
  return { app, buildApp, exit, signals };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock("../src/server/app.js");
  vi.doUnmock("../src/core/config.js");
  vi.resetModules();
});

describe("server entry point", () => {
  it.each(["SIGTERM", "SIGINT"])("listens on the configured address and closes on %s", async (signal) => {
    const { app, buildApp, exit, signals } = mockStartup();
    await import("../src/server/index.js");
    expect(buildApp).toHaveBeenCalledWith({ config });
    expect(app.listen).toHaveBeenCalledWith({ host: config.host, port: config.port });
    signals.get(signal)?.();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(app.close).toHaveBeenCalledOnce();
  });

  it("logs and exits with a failure if the server cannot listen", async () => {
    const { app, exit } = mockStartup();
    const failure = new Error("Address in use");
    app.listen.mockRejectedValue(failure);
    await import("../src/server/index.js");
    expect(app.log.error).toHaveBeenCalledWith(failure);
    expect(app.close).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("logs and exits with a failure if shutdown fails", async () => {
    const { app, exit, signals } = mockStartup();
    const failure = new Error("Shutdown failed");
    app.close.mockRejectedValue(failure);
    await import("../src/server/index.js");
    signals.get("SIGINT")?.();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(app.log.error).toHaveBeenCalledWith(failure);
  });
});
