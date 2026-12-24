import { afterAll, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { FetchLike } from "../extensions/usage-bars/core";
import usageBarsExtension, {
  XAI_MANAGEMENT_PROVIDER_ID,
} from "../extensions/usage-bars/index";

// Every harness gets its own cache file, so tests never share the Claude
// fallback cache with each other or with a real Pi on this machine.
const cacheDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "pi-usage-bars-test-"));
let cacheFiles = 0;
afterAll(() => {
  fs.rmSync(cacheDirectory, { recursive: true, force: true });
});

// Tests that do not pass a fetch function must not reach the network.
const offlineFetch: FetchLike = async (input) => {
  throw new Error(`unexpected network request: ${input}`);
};

interface Harness {
  handlers: Map<string, (event: unknown, ctx: ExtensionContext) => unknown>;
  commands: Map<string, { handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> }>;
  emitted: Array<{ name: string; data: unknown }>;
  providers: unknown[];
}

function createHarness(
  options: { usageFlag?: boolean; fetchFn?: FetchLike; env?: NodeJS.ProcessEnv } = {},
): Harness {
  const harness: Harness = {
    handlers: new Map(),
    commands: new Map(),
    emitted: [],
    providers: [],
  };
  const pi = {
    on(name: string, handler: (event: unknown, ctx: ExtensionContext) => unknown) {
      harness.handlers.set(name, handler);
    },
    registerCommand(name: string, command: Harness["commands"] extends Map<string, infer T> ? T : never) {
      harness.commands.set(name, command);
    },
    registerFlag() {},
    registerProvider(provider: unknown) {
      harness.providers.push(provider);
    },
    getFlag(name: string) {
      return name === "usage" && options.usageFlag === true;
    },
    events: {
      emit(name: string, data: unknown) {
        harness.emitted.push({ name, data });
      },
    },
  } as unknown as ExtensionAPI;
  usageBarsExtension(pi, {
    fetchFn: options.fetchFn ?? offlineFetch,
    env: options.env ?? {},
    cacheFile: path.join(cacheDirectory, `cache-${cacheFiles += 1}.json`),
  });
  return harness;
}

function createContext(
  mode: "tui" | "rpc" | "json" | "print",
  provider = "openai",
  options: {
    configured?: boolean;
    source?: string;
    token?: string;
    authHeaders?: Record<string, string>;
    baseUrl?: string;
    modelToken?: string;
  } = {},
) {
  const statuses: Array<string | undefined> = [];
  const statusKeys: string[] = [];
  const notifications: string[] = [];
  let authCalls = 0;
  let modelAuthCalls = 0;
  let customCalls = 0;
  let shutdownCalls = 0;
  const theme = {
    fg: (_color: string, text: string) => text,
    bold: (text: string) => text,
  };
  const context = {
    mode,
    hasUI: mode === "tui" || mode === "rpc",
    model: { provider, id: "test-model", ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}) },
    ui: {
      theme,
      setStatus: (key: string, value: string | undefined) => {
        statusKeys.push(key);
        statuses.push(value);
      },
      notify: (message: string) => notifications.push(message),
      custom: async () => { customCalls += 1; },
    },
    shutdown: () => { shutdownCalls += 1; },
    modelRegistry: {
      getProvider: () => ({}),
      getProviderAuthStatus: () => ({ configured: options.configured ?? false }),
      getProviderAuth: async () => {
        authCalls += 1;
        if (options.token) {
          return { auth: { apiKey: options.token }, source: options.source };
        }
        if (options.authHeaders) {
          return { auth: { headers: options.authHeaders }, source: options.source };
        }
        return undefined;
      },
      getApiKeyAndHeaders: async () => {
        modelAuthCalls += 1;
        return options.modelToken ? { ok: true, apiKey: options.modelToken } : { ok: true };
      },
    },
  } as unknown as ExtensionCommandContext;
  return {
    context,
    statuses,
    statusKeys,
    notifications,
    authCalls: () => authCalls,
    modelAuthCalls: () => modelAuthCalls,
    customCalls: () => customCalls,
    shutdownCalls: () => shutdownCalls,
  };
}


describe("usage-bars extension lifecycle", () => {
  it("registers model-less xAI Management authentication with Pi", async () => {
    const harness = createHarness();
    const provider = harness.providers[0] as {
      id: string;
      name: string;
      getModels(): readonly unknown[];
      auth: {
        apiKey: {
          login(interaction: unknown): Promise<unknown>;
          resolve(input: unknown): Promise<unknown>;
        };
      };
    };
    expect(provider.id).toBe(XAI_MANAGEMENT_PROVIDER_ID);
    expect(provider.name).toBe("xAI Management (pi-usage-bars)");
    expect(provider.getModels()).toHaveLength(0);

    const signal = new AbortController().signal;
    const credential = await provider.auth.apiKey.login({
      signal,
      prompt: async () => "stored-management-key",
      notify() {},
    });
    expect(credential).toEqual({ type: "api_key", key: "stored-management-key" });
    expect(await provider.auth.apiKey.resolve({
      ctx: { env: async () => undefined },
      credential,
      signal,
    })).toMatchObject({ auth: { apiKey: "stored-management-key" } });
    expect(await provider.auth.apiKey.resolve({
      ctx: { env: async (name: string) => name === "XAI_MANAGEMENT_KEY" ? "environment-management-key" : undefined },
      signal,
    })).toMatchObject({ auth: { apiKey: "environment-management-key" } });
  });

  it("prints one-line JSON and shuts down for --usage", async () => {
    const harness = createHarness({ usageFlag: true });
    const mock = createContext("print", "google");
    const lines: string[] = [];
    const originalLog = console.log;
    console.log = (line?: unknown) => { lines.push(String(line)); };
    try {
      await harness.handlers.get("session_start")?.(
        { type: "session_start", reason: "startup" },
        mock.context,
      );
    } finally {
      console.log = originalLog;
    }

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toEqual({
      extension: "@hk_net/pi-usage-bars",
      status: "unsupported",
      provider: "google",
    });
    expect(mock.shutdownCalls()).toBe(1);
  });

  it("does not poll or create timers in non-TUI modes", async () => {
    const harness = createHarness();
    const mock = createContext("print", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "token",
    });

    const result = await harness.handlers.get("session_start")?.(
      { type: "session_start", reason: "startup" },
      mock.context,
    );
    expect(result).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mock.authCalls()).toBe(0);
    expect(mock.statuses).toHaveLength(0);
  });

  it("uses Pi provider auth and emits usage updates in TUI mode", async () => {
    const fetchFn = (async () => new Response(JSON.stringify({
      rate_limit: {
        primary_window: { used_percent: 12 },
        secondary_window: { used_percent: 34 },
      },
    }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.authCalls()).toBe(1);
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({ provider: "codex", session: 12, weekly: 34 }),
    });
    expect(mock.statuses.at(-1)).toContain("Codex");
    expect(mock.statusKeys.at(-1)).toBe("@hk_net/pi-usage-bars");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("shows no footer quota for a supported provider routed through a proxy", async () => {
    const requested: string[] = [];
    const fetchFn = (async (url: RequestInfo | URL) => {
      requested.push(String(url));
      return new Response(JSON.stringify({
        rate_limit: {
          primary_window: { used_percent: 12 },
          secondary_window: { used_percent: 34 },
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
      baseUrl: "http://localhost:4000/backend-api",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.statuses.some((status) => status?.includes("Codex"))).toBe(false);
    expect(harness.emitted.some((event) => (event.data as { provider?: string })?.provider === "codex")).toBe(false);
    expect(requested.some((url) => url.includes("chatgpt.com"))).toBe(false);

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("resolves kimi-coding tokens exposed only via the Authorization header", async () => {
    let requestHeaders: HeadersInit | undefined;
    const fetchFn = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      requestHeaders = init?.headers;
      return new Response(JSON.stringify({
        usages: {
          limit_5h: { used_ratio: 0.25, reset_time: "2026-01-06T13:33:02.717479433Z" },
          limit_month_total: { used_ratio: 0.5, reset_time: "2026-02-01T00:00:00Z" },
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "kimi-coding", {
      configured: true,
      source: "OAuth",
      authHeaders: { Authorization: "Bearer kimi-token-from-header" },
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.authCalls()).toBe(1);
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({
        provider: "kimi", session: 25, weekly: 0, monthly: 50, weeklyHidden: true, monthlyLabel: "Monthly",
      }),
    });
    expect(mock.statuses.at(-1)).toContain("Kimi");
    expect(mock.statuses.at(-1)).toContain("5h ");
    expect(mock.statuses.at(-1)).toContain(" M ");
    expect(mock.statuses.at(-1)).toContain("25%");
    expect(mock.statuses.at(-1)).toContain("50%");
    expect(requestHeaders).toMatchObject({ Authorization: "Bearer kimi-token-from-header" });

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("renders a weekly-only Codex window without a fabricated session lane", async () => {
    const fetchFn = (async () => new Response(JSON.stringify({
      plan_type: "team",
      rate_limit: {
        primary_window: {
          used_percent: 72,
          limit_window_seconds: 604800,
          reset_after_seconds: 573719,
        },
        secondary_window: null,
      },
    }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({ provider: "codex", weekly: 72, sessionHidden: true }),
    });
    expect(mock.statuses.at(-1)).toContain("Codex W ");
    expect(mock.statuses.at(-1)).toContain("72%");
    expect(mock.statuses.at(-1)).not.toContain(" S ");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("polls OpenRouter through Pi auth and emits financial usage", async () => {
    const fetchFn = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      const body = url.endsWith("/credits")
        ? { data: { total_credits: 30, total_usage: 10 } }
        : { data: { limit: null, limit_remaining: null, usage_daily: 1, usage_weekly: 2, usage_monthly: 3 } };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openrouter", {
      configured: true,
      source: "Environment variable",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.authCalls()).toBe(1);
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({
        provider: "openrouter",
        accountBalance: { amount: 20, unit: "USD", label: "Balance" },
        accountSpend: expect.objectContaining({ monthly: 3 }),
      }),
    });
    expect(mock.statuses.at(-1)).toContain("OpenRouter");
    expect(mock.statuses.at(-1)).toContain("$20.00");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("credits OpenRouter with the model's own key when another provider routes through it", async () => {
    const authorizations: Array<string | null> = [];
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      authorizations.push(new Headers(init?.headers).get("authorization"));
      const body = String(input).endsWith("/credits")
        ? { data: { total_credits: 50, total_usage: 10 } }
        : { data: { limit: null, limit_remaining: null, usage_daily: 1, usage_weekly: 2, usage_monthly: 3 } };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "anthropic", {
      configured: true,
      source: "Environment variable",
      token: "openrouter-provider-key",
      baseUrl: "https://openrouter.ai/api",
      modelToken: "model-key",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.modelAuthCalls()).toBe(1);
    expect(mock.authCalls()).toBe(0);
    expect(authorizations.length).toBeGreaterThan(0);
    expect(authorizations.every((value) => value === "Bearer model-key")).toBeTrue();
    expect(mock.statuses.at(-1)).toContain("OpenRouter");
    expect(mock.statuses.at(-1)).toContain("$40.00");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("does not show another key's gateway usage after switching routes", async () => {
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const modelKey = new Headers(init?.headers).get("authorization") === "Bearer model-key";
      const body = String(input).endsWith("/credits")
        ? { data: { total_credits: modelKey ? 50 : 30, total_usage: 10 } }
        : { data: { limit: null, limit_remaining: null, usage_daily: 1, usage_weekly: 2, usage_monthly: 3 } };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openrouter", {
      configured: true,
      source: "Environment variable",
      token: "openrouter-provider-key",
      modelToken: "model-key",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(mock.statuses.at(-1)).toContain("$20.00");

    harness.handlers.get("model_select")?.({
      type: "model_select",
      model: { provider: "anthropic", id: "routed-model", baseUrl: "https://openrouter.ai/api" },
      previousModel: { provider: "openrouter", id: "test-model" },
      source: "set",
    }, mock.context);
    expect(mock.statuses.at(-1)).toContain("loading");
    expect(mock.statuses.at(-1)).not.toContain("$20.00");

    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(mock.statuses.at(-1)).toContain("$40.00");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("resolves monitoring endpoints from the injected environment", async () => {
    const urls: string[] = [];
    const fetchFn = (async (input: string) => {
      urls.push(input);
      return new Response(JSON.stringify({ data: { total_credits: 30, total_usage: 10 } }), { status: 200 });
    }) as unknown as FetchLike;

    const harness = createHarness({
      fetchFn,
      env: {
        PI_OPENROUTER_CREDITS_ENDPOINT: "https://usage.example.test/credits",
        PI_OPENROUTER_KEY_ENDPOINT: "https://usage.example.test/key",
      },
    });
    const mock = createContext("tui", "openrouter", {
      configured: true,
      source: "Environment variable",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(urls.sort()).toEqual(["https://usage.example.test/credits", "https://usage.example.test/key"]);
    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("aborts an active provider request during session shutdown", async () => {
    let requestAborted = false;
    const fetchFn = (async (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          requestAborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        }, { once: true });
      })) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 10));
    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(requestAborted).toBeTrue();
    expect(mock.statuses.at(-1)).toBeUndefined();
  });

  it("replaces an active poll cleanly when a session runtime starts again", async () => {
    let calls = 0;
    let firstRequestAborted = false;
    const fetchFn = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      if (calls === 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            firstRequestAborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          }, { once: true });
        });
      }
      return new Response(JSON.stringify({
        rate_limit: {
          primary_window: { used_percent: 21 },
          secondary_window: { used_percent: 43 },
        },
      }), { status: 200 });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const first = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "first-session-token",
    });
    const replacement = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "replacement-session-token",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, first.context);
    await new Promise((resolve) => setTimeout(resolve, 10));
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "reload" }, replacement.context);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(firstRequestAborted).toBeTrue();
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({ provider: "codex", session: 21, weekly: 43 }),
    });
    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, replacement.context);
  });

  it("keeps only one polling interval across repeated session starts", () => {
    const realSetInterval = globalThis.setInterval;
    const realClearInterval = globalThis.clearInterval;
    const activeIntervals = new Set<number>();
    let nextInterval = 1;
    globalThis.setInterval = ((_handler: TimerHandler, _timeout?: number) => {
      const id = nextInterval++;
      activeIntervals.add(id);
      return id;
    }) as unknown as typeof setInterval;
    globalThis.clearInterval = ((id: number) => {
      activeIntervals.delete(id);
    }) as unknown as typeof clearInterval;

    try {
      const harness = createHarness();
      const first = createContext("tui");
      const second = createContext("tui");
      harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, first.context);
      harness.handlers.get("session_start")?.({ type: "session_start", reason: "reload" }, second.context);
      expect(activeIntervals.size).toBe(1);

      harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, second.context);
      expect(activeIntervals.size).toBe(0);
    } finally {
      globalThis.setInterval = realSetInterval;
      globalThis.clearInterval = realClearInterval;
    }
  });

  it("cancels an old provider poll and refreshes the newly selected model provider", async () => {
    let codexRequestAborted = false;
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("chatgpt.com")) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            codexRequestAborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          }, { once: true });
        });
      }
      const body = url.endsWith("/credits")
        ? { data: { total_credits: 20, total_usage: 5 } }
        : { data: { usage_monthly: 2 } };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 10));
    harness.handlers.get("model_select")?.({
      type: "model_select",
      model: { provider: "openrouter", id: "test-model" },
      previousModel: { provider: "openai-codex", id: "test-model" },
      source: "set",
    }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(codexRequestAborted).toBeTrue();
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({ provider: "openrouter" }),
    });
    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("shows a spinner while /usage data is loading and stops it when the component closes", async () => {
    let selectorRequestAborted = false;
    let tuiRenderRequests = 0;
    let spinnerRendersDuringLoad = 0;
    let spinnerRendersAfterDispose = 0;
    let loadingOutput = "";
    const fetchFn = (async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          selectorRequestAborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        }, { once: true });
      })) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
    });
    const context = mock.context as any;
    context.modelRegistry.getProvider = (provider: string) => provider === "openai-codex" ? {} : undefined;
    context.modelRegistry.getProviderAuthStatus = (provider: string) => ({
      configured: provider === "openai-codex",
    });
    context.ui.custom = async (factory: (...args: any[]) => any) => {
      let component: {
        render?(width: number): readonly string[];
        handleInput?(data: string): void;
        dispose?(): void;
      } | undefined;
      await new Promise<void>((resolve) => {
        void Promise.resolve(factory(
          {
            terminal: { rows: 24 },
            requestRender() { tuiRenderRequests += 1; },
          },
          context.ui.theme,
          { matches: (data: string, binding: string) => data === "escape" && binding === "tui.select.cancel" },
          resolve,
        )).then((created) => {
          const selector = created as {
            render?(width: number): readonly string[];
            handleInput?(data: string): void;
            dispose?(): void;
          };
          component = selector;
          loadingOutput = selector.render?.(80).join("\n") ?? "";
          const rendersAtOpen = tuiRenderRequests;
          setTimeout(() => {
            spinnerRendersDuringLoad = tuiRenderRequests - rendersAtOpen;
            component?.handleInput?.("escape");
          }, 120);
        });
      });
      component?.dispose?.();
      const rendersAtDispose = tuiRenderRequests;
      await new Promise((resolve) => setTimeout(resolve, 100));
      spinnerRendersAfterDispose = tuiRenderRequests - rendersAtDispose;
    };

    await harness.commands.get("usage")?.handler("", mock.context);
    expect(selectorRequestAborted).toBeTrue();
    expect(loadingOutput).toContain("Loading…");
    expect(loadingOutput).toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Loading…/);
    expect(spinnerRendersDuringLoad).toBeGreaterThan(0);
    expect(spinnerRendersAfterDispose).toBe(0);
  });

  it("refreshes only timed-out /usage providers in the background and applies results independently", async () => {
    let codexAttempts = 0;
    let zaiAttempts = 0;
    let fireworksAccountAttempts = 0;
    let fireworksBillingAttempts = 0;
    let resolveFireworksRetry: ((response: Response) => void) | undefined;
    let outputDuringRetry = "";
    let outputAfterRetry = "";
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/backend-api/wham/usage")) {
        codexAttempts += 1;
        if (codexAttempts === 1) throw new Error("request timeout");
        return new Response(JSON.stringify({
          rate_limit: {
            primary_window: { used_percent: 12 },
            secondary_window: { used_percent: 34 },
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/api/monitor/usage/quota/limit")) {
        zaiAttempts += 1;
        return new Response(JSON.stringify({ data: { limits: [
          { type: "TOKENS_LIMIT", unit: 3, percentage: 20 },
          { type: "TOKENS_LIMIT", unit: 6, percentage: 40 },
        ] } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/accounts?pageSize=")) {
        fireworksAccountAttempts += 1;
        return new Response(JSON.stringify({
          accounts: [{ name: "accounts/test-account" }],
          totalSize: 1,
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/billing/summary")) {
        fireworksBillingAttempts += 1;
        if (fireworksBillingAttempts === 1) throw new Error("request timeout");
        return new Promise<Response>((resolve, reject) => {
          resolveFireworksRetry = resolve;
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {
            once: true,
          });
        });
      }
      throw new Error(`unexpected request: ${url}`);
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "fireworks", {
      configured: true,
      source: "Environment variable",
      token: "resolved-by-pi",
    });
    const context = mock.context as any;
    context.modelRegistry.getProvider = (provider: string) =>
      ["openai-codex", "zai", "fireworks"].includes(provider) ? {} : undefined;
    context.modelRegistry.getProviderAuthStatus = (provider: string) => ({
      configured: ["openai-codex", "zai", "fireworks"].includes(provider),
    });
    context.ui.custom = async (factory: (...args: any[]) => any) => {
      const component = factory(
        { terminal: { rows: 24 }, requestRender() {} },
        context.ui.theme,
        { matches: (data: string, binding: string) => data === "down" && binding === "tui.select.down" },
        () => {},
      ) as {
        render(width: number): readonly string[];
        handleInput?(data: string): void;
        dispose?(): void;
      };
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(codexAttempts).toBe(2);
      expect(zaiAttempts).toBe(1);
      expect(fireworksAccountAttempts).toBe(2);
      expect(fireworksBillingAttempts).toBe(2);
      outputDuringRetry = component.render(100).join("\n");
      expect(outputDuringRetry).toContain("12%");
      expect(outputDuringRetry).not.toContain("request timeout");
      component.handleInput?.("down");
      component.handleInput?.("down");
      outputDuringRetry = component.render(100).join("\n");
      expect(outputDuringRetry).toContain("billing summary: request timeout");
      expect(outputDuringRetry).toContain("retrying in background");
      resolveFireworksRetry?.(new Response(JSON.stringify({ lineItems: [
        { totalCost: { currencyCode: "USD", units: "0", nanos: 500_000_000 } },
      ] }), { status: 200, headers: { "content-type": "application/json" } }));
      await new Promise((resolve) => setTimeout(resolve, 30));
      outputAfterRetry = component.render(100).join("\n");
      component.dispose?.();
    };

    await harness.commands.get("usage")?.handler("", mock.context);
    expect(outputAfterRetry).not.toContain("request timeout");
    expect(outputAfterRetry).toContain("Spent · month");
    expect(codexAttempts).toBe(2);
    expect(zaiAttempts).toBe(1);
    expect(fireworksAccountAttempts).toBe(2);
    expect(fireworksBillingAttempts).toBe(2);
  });

  it("does not loop when a background /usage retry also times out", async () => {
    let fetchAttempts = 0;
    let output = "";
    const fetchFn = (async () => {
      fetchAttempts += 1;
      throw new Error("request timeout");
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
    });
    const context = mock.context as any;
    context.modelRegistry.getProvider = (provider: string) => provider === "openai-codex" ? {} : undefined;
    context.modelRegistry.getProviderAuthStatus = (provider: string) => ({
      configured: provider === "openai-codex",
    });
    context.ui.custom = async (factory: (...args: any[]) => any) => {
      const component = factory(
        { terminal: { rows: 24 }, requestRender() {} },
        context.ui.theme,
        { matches: () => false },
        () => {},
      ) as { render(width: number): readonly string[]; dispose?(): void };
      await new Promise((resolve) => setTimeout(resolve, 30));
      output = component.render(80).join("\n");
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(fetchAttempts).toBe(2);
      component.dispose?.();
    };

    await harness.commands.get("usage")?.handler("", mock.context);
    expect(output).toContain("request timeout");
    expect(output).not.toContain("retrying in background");
    expect(fetchAttempts).toBe(2);
  });

  it("cancels a background /usage retry when the selector closes", async () => {
    let fetchAttempts = 0;
    let retryAborted = false;
    const fetchFn = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      fetchAttempts += 1;
      if (fetchAttempts === 1) throw new Error("request timeout");
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          retryAborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        }, { once: true });
      });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
    });
    const context = mock.context as any;
    context.modelRegistry.getProvider = (provider: string) => provider === "openai-codex" ? {} : undefined;
    context.modelRegistry.getProviderAuthStatus = (provider: string) => ({
      configured: provider === "openai-codex",
    });
    context.ui.custom = async (factory: (...args: any[]) => any) => {
      let component: { handleInput?(data: string): void; dispose?(): void } | undefined;
      await new Promise<void>((resolve) => {
        component = factory(
          { terminal: { rows: 24 }, requestRender() {} },
          context.ui.theme,
          { matches: (data: string, binding: string) => data === "escape" && binding === "tui.select.cancel" },
          resolve,
        );
        setTimeout(() => component?.handleInput?.("escape"), 30);
      });
      component?.dispose?.();
    };

    await harness.commands.get("usage")?.handler("", mock.context);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchAttempts).toBe(2);
    expect(retryAborted).toBeTrue();
  });

  it("stops the /usage spinner after data loads", async () => {
    let tuiRenderRequests = 0;
    let spinnerRendersAfterLoad = 0;
    let loadedOutput = "";
    const fetchFn = (async () => new Response(JSON.stringify({
      rate_limit: {
        primary_window: { used_percent: 12 },
        secondary_window: { used_percent: 34 },
      },
    }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "openai-codex", {
      configured: true,
      source: "OAuth",
      token: "resolved-by-pi",
    });
    const context = mock.context as any;
    context.modelRegistry.getProvider = (provider: string) => provider === "openai-codex" ? {} : undefined;
    context.modelRegistry.getProviderAuthStatus = (provider: string) => ({
      configured: provider === "openai-codex",
    });
    context.ui.custom = async (factory: (...args: any[]) => any) => {
      const component = factory(
        {
          terminal: { rows: 24 },
          requestRender() { tuiRenderRequests += 1; },
        },
        context.ui.theme,
        { matches: () => false },
        () => {},
      ) as {
        render(width: number): readonly string[];
        dispose?(): void;
      };
      await new Promise((resolve) => setTimeout(resolve, 25));
      loadedOutput = component.render(80).join("\n");
      const rendersAfterLoad = tuiRenderRequests;
      await new Promise((resolve) => setTimeout(resolve, 120));
      spinnerRendersAfterLoad = tuiRenderRequests - rendersAfterLoad;
      component.dispose?.();
    };

    await harness.commands.get("usage")?.handler("", mock.context);
    expect(loadedOutput).not.toContain("Loading…");
    expect(loadedOutput).toContain("Codex");
    expect(spinnerRendersAfterLoad).toBe(0);
  });

  it("relies on model_select rather than checking the model every turn", () => {
    const harness = createHarness();
    expect(harness.handlers.has("model_select")).toBeTrue();
    expect(harness.handlers.has("turn_start")).toBeFalse();
  });

  it("polls Baseten through Pi auth and renders current-month credits used", async () => {
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      expect(String(input)).toContain("https://api.baseten.co/v1/billing/usage_summary?");
      expect(String(input)).toContain("start_date=");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer resolved-by-pi");
      return new Response(JSON.stringify({
        dedicated_usage: { credits_used: 2 },
        model_apis_usage: { credits_used: 3 },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "baseten", {
      configured: true,
      source: "Environment variable",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.authCalls()).toBe(1);
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({
        provider: "baseten",
        quotaHidden: true,
        accountUsage: { amount: 5, unit: "credits", label: "Credits used this month" },
      }),
    });
    expect(mock.statuses.at(-1)).toContain("Baseten");
    expect(mock.statuses.at(-1)).toContain("Credits used this month");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("polls Vercel AI Gateway through Pi auth and renders balance", async () => {
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      expect(String(input)).toBe("https://ai-gateway.vercel.sh/v1/credits");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer resolved-by-pi");
      return new Response(JSON.stringify({ balance: "18.75", total_used: "6.25" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "vercel-ai-gateway", {
      configured: true,
      source: "Environment variable",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.authCalls()).toBe(1);
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({
        provider: "vercel",
        quotaHidden: true,
        accountBalance: { amount: 18.75, unit: "USD", label: "Balance" },
        accountSpend: { unit: "USD", lifetime: 6.25 },
      }),
    });
    expect(mock.statuses.at(-1)).toContain("Vercel AI Gateway");
    expect(mock.statuses.at(-1)).toContain("$18.75");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("polls Fireworks through Pi auth and renders current-month spend", async () => {
    const urls: string[] = [];
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      urls.push(String(input));
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer resolved-by-pi");
      if (String(input).includes("/accounts?pageSize=")) {
        return new Response(JSON.stringify({
          accounts: [{ name: "accounts/test-account" }],
          totalSize: 1,
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({
        lineItems: [{ totalCost: { currencyCode: "USD", units: "4", nanos: 500_000_000 } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "fireworks", {
      configured: true,
      source: "Environment variable",
      token: "resolved-by-pi",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.authCalls()).toBe(1);
    expect(urls[0]).toBe("https://api.fireworks.ai/v1/accounts?pageSize=200");
    expect(urls[1]).toContain("/accounts/test-account/billing/summary?");
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({
        provider: "fireworks",
        quotaHidden: true,
        accountSpend: { unit: "USD", monthly: 4.5 },
      }),
    });
    expect(mock.statuses.at(-1)).toContain("Fireworks");
    expect(mock.statuses.at(-1)).toContain("Month · $4.50");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("polls xAI billing through its separate Pi-managed credential", async () => {
    const urls: string[] = [];
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer resolved-management-key");
      if (url.endsWith("/auth/management-keys/validation")) {
        return new Response(JSON.stringify({ scope: "SCOPE_TEAM", scopeId: "team-id" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/prepaid/balance")) {
        return new Response(JSON.stringify({ total: { val: "-1457" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ coreInvoice: { totalWithCorr: { val: "32" } } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "xai", {
      configured: true,
      source: "stored credential",
      token: "resolved-management-key",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.authCalls()).toBe(1);
    expect(urls).toHaveLength(3);
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({
        provider: "xai",
        quotaHidden: true,
        accountBalance: { amount: 14.57, unit: "USD", label: "Prepaid balance" },
        accountSpend: { unit: "USD", monthly: 0.32 },
      }),
    });
    expect(mock.statuses.at(-1)).toContain("xAI");
    expect(mock.statuses.at(-1)).toContain("Prepaid balance · $14.57");
    expect(mock.statuses.at(-1)).toContain("Month · $0.32");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("polls Mistral through Pi auth and renders included API budget", async () => {
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer mistral-token");
      if (url.endsWith("/budget")) {
        return new Response(JSON.stringify({
          api_budget: {
            initial_budget: 100,
            usage_percentage: 25,
            included: true,
            currency: "EUR",
            reset_at: "2027-01-01T00:00:00Z",
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.endsWith("/spending-limits/me")) {
        return new Response(JSON.stringify({
          user: { exempt: false, limits: [{ product: "api", amount: 200, used: 50, currency: "EUR" }] },
          api_keys: [],
          blocked: { api: null },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ plan_name: "PRO", payg_enabled: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "mistral", {
      configured: true,
      source: "Environment variable",
      token: "mistral-token",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(mock.authCalls()).toBe(1);
    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({ provider: "mistral", session: 25, weekly: 25, weeklyLabel: "Spend cap" }),
    });
    expect(mock.statuses.at(-1)).toContain("Mistral M ");
    expect(mock.statuses.at(-1)).toContain(" L ");
    expect(mock.statuses.at(-1)).toContain("25%");
    expect(mock.statuses.at(-1)).toContain("€25/€100");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("polls OpenCode Go through Pi auth and renders all three quota lanes in the footer", async () => {
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      expect(String(input)).toBe("https://opencode.ai/inference/go/v1/usage");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer opencode-token");
      return new Response(JSON.stringify({
        usage: {
          rolling: { status: "ok", percent: 30, resetsAt: "2027-01-01T15:00:00.000Z" },
          weekly: { status: "ok", percent: 60, resetsAt: "2027-01-04T00:00:00.000Z" },
          monthly: { status: "ok", percent: 45, resetsAt: "2027-02-01T00:00:00.000Z" },
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "opencode-go", {
      configured: true,
      source: "Environment variable",
      token: "opencode-token",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({ provider: "opencode-go", session: 30, weekly: 60, monthly: 45 }),
    });
    const status = mock.statuses.at(-1) ?? "";
    expect(status).toContain("OpenCode Go 5h ");
    expect(status).toContain("30%");
    expect(status).toContain(" W ");
    expect(status).toContain("60%");
    expect(status).toContain(" M ");
    expect(status).toContain("45%");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("polls Radius through Pi auth and renders membership quota and balance", async () => {
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer radius-token");
      if (url === "https://radius.pi.dev/v1/context") {
        return new Response(JSON.stringify({
          ok: true,
          actor: { principal_id: "usr_1", principal_kind: "user", features: [] },
          organization: { id: "org_1", name: "Org", role: "owner" },
          scopes: ["gateway"],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "https://radius.pi.dev/v1/organizations/org_1/billing") {
        return new Response(JSON.stringify({
          ok: true,
          currency: "USD",
          balance: { credit_balance: 20, reserved: 0, available: 20, updated_at: null },
          current_period: { actual_charged: 3.5 },
          all_time: { actual_charged: 10 },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({
        ok: true,
        currency: "USD",
        tiers: [{ id: "light", label: "Light", monthly_price: 15, monthly_allowance: 18 }],
        membership: { id: "mem_1", status: "active", current_period_end: "2027-01-15T00:00:00Z" },
        seats: [{ principal_id: "usr_1", tier: "light", allowance: 18, used: 9 }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "radius", {
      configured: true,
      source: "OAuth",
      token: "radius-token",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({
        provider: "radius",
        session: 50,
        accountBalance: { amount: 20, unit: "USD", label: "Balance" },
      }),
    });
    const status = mock.statuses.at(-1) ?? "";
    expect(status).toContain("Radius M ");
    expect(status).toContain("50%");
    expect(status).toContain("$9/$18");
    expect(status).toContain("$20.00");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("never sends a custom-gateway Radius credential to radius.pi.dev in polling or /usage", async () => {
    const requested: string[] = [];
    const fetchFn = (async (input: Parameters<typeof fetch>[0]) => {
      requested.push(String(input));
      return new Response("{}", { status: 200 });
    }) as unknown as FetchLike;

    // 1. Custom PI_RADIUS_GATEWAY in env blocks active polling and /usage.
    const envHarness = createHarness({
      fetchFn,
      env: { PI_RADIUS_GATEWAY: "https://custom-radius.example.com" },
    });
    const envMock = createContext("tui", "radius", {
      configured: true,
      source: "OAuth",
      token: "custom-gateway-token",
    });
    const envCtx = envMock.context as any;
    envCtx.modelRegistry.getProvider = (id: string) => id === "radius" ? {} : undefined;
    envCtx.modelRegistry.getProviderAuthStatus = (id: string) => ({ configured: id === "radius" });
    envCtx.ui.custom = async (factory: (...args: any[]) => any) => {
      let component: { dispose?(): void } | undefined;
      await new Promise<void>((resolve) => {
        void Promise.resolve(factory(
          { terminal: { rows: 24 }, requestRender() {} },
          envCtx.ui.theme,
          { matches: () => false },
          resolve,
        )).then((created) => {
          component = created;
          setTimeout(resolve, 25);
        });
      });
      component?.dispose?.();
    };

    envHarness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, envMock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));
    await envHarness.commands.get("usage")?.handler("", envMock.context);
    envHarness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, envMock.context);

    expect(envMock.authCalls()).toBe(0);
    expect(requested).toHaveLength(0);

    // 2. Registered radius provider whose models point at a custom origin also blocks /usage.
    const modelHarness = createHarness({ fetchFn });
    const modelMock = createContext("tui", "radius", {
      configured: true,
      source: "OAuth",
      token: "custom-model-gateway-token",
    });
    const modelCtx = modelMock.context as any;
    modelCtx.modelRegistry.getProvider = (id: string) => id === "radius"
      ? { getModels: () => [{ id: "m1", baseUrl: "https://radius.internal.example/v1" }] }
      : undefined;
    modelCtx.modelRegistry.getProviderAuthStatus = (id: string) => ({ configured: id === "radius" });
    modelCtx.ui.custom = envCtx.ui.custom;

    await modelHarness.commands.get("usage")?.handler("", modelMock.context);
    expect(modelMock.authCalls()).toBe(0);
    expect(requested).toHaveLength(0);
  });

  it("polls Xiaomi MiMo Token Plan through Pi auth and renders compact credit quota", async () => {
    const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      expect(String(input)).toBe("https://token-plan-ams.xiaomimimo.com/v1/platform/token_plan");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer tp-test");
      return new Response(JSON.stringify({
        object: "token_plan",
        period: { start_at: "2026-12-01 00:00:00", end_at: "2027-01-01 00:00:00" },
        quota: { total_credits: 4_100_000_000, used_credits: 1_025_000_000, remaining_credits: 3_075_000_000 },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as FetchLike;

    const harness = createHarness({ fetchFn });
    const mock = createContext("tui", "xiaomi-token-plan-ams", {
      configured: true,
      source: "Environment variable",
      token: "tp-test",
    });
    harness.handlers.get("session_start")?.({ type: "session_start", reason: "startup" }, mock.context);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(harness.emitted).toContainEqual({
      name: "@hk_net/pi-usage-bars:update",
      data: expect.objectContaining({ provider: "xiaomi-token-plan-ams", session: 25, weeklyHidden: true }),
    });
    const status = mock.statuses.at(-1) ?? "";
    expect(status).toContain("Xiaomi Token Plan (Europe) P ");
    expect(status).toContain("25%");
    expect(status).toContain("1B/4.1B credits");

    harness.handlers.get("session_shutdown")?.({ type: "session_shutdown", reason: "quit" }, mock.context);
  });

  it("guards the custom command outside interactive TUI mode", async () => {
    const harness = createHarness();
    const mock = createContext("rpc");
    await harness.commands.get("usage")?.handler("", mock.context);
    expect(mock.customCalls()).toBe(0);
    expect(mock.notifications).toEqual(["/usage is available in interactive mode"]);
  });
});
