import { describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";
import {
  clampPercent,
  colorForPercent,
  detectProvider,
  detectProviderRoute,
  extractBasetenUsageFromPayload,
  extractDeepSeekBalanceFromPayload,
  extractFireworksSpendFromPayload,
  extractKimiUsageFromPayload,
  extractMiniMaxUsageFromPayload,
  extractMistralBillingFromPayloads,
  extractMoonshotBalanceFromPayload,
  extractOpenCodeGoUsageFromPayload,
  extractOpenRouterUsageFromPayloads,
  extractRadiusUsageFromPayloads,
  extractUsageFromPayload,
  extractVercelCreditsFromPayload,
  extractXaiBillingFromPayloads,
  extractXiaomiBalanceFromPayload,
  extractXiaomiTokenPlanFromPayload,
  extractZaiUsageFromPayload,
  fetchAllUsages,
  fetchClaudeUsage,
  fetchClaudeUsageWithFallback,
  fetchCodexUsage,
  fetchBasetenUsage,
  fetchDeepSeekBalance,
  fetchFireworksUsage,
  fetchKimiUsage,
  fetchMiniMaxUsage,
  fetchMistralUsage,
  fetchMoonshotBalance,
  fetchOpenCodeGoUsage,
  fetchOpenRouterUsage,
  fetchRadiusUsage,
  fetchVercelCredits,
  fetchXaiUsage,
  fetchXiaomiBalance,
  fetchXiaomiTokenPlanUsage,
  fetchZaiUsage,
  formatDuration,
  formatPercent,
  formatQuota,
  formatResetsAt,
  isProviderRoute,
  parseRetryAfterMs,
  providerToPiProviderId,
  readLimitPercent,
  readPercentCandidate,
  resolveUsageEndpoints,
  type FetchLike,
  type FetchResponseLike,
  type UsageEndpoints,
} from "../extensions/usage-bars/core";

function responseHeaders(values: Record<string, string> = {}) {
  const normalized = new Map(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]));
  return { get: (name: string) => normalized.get(name.toLowerCase()) ?? null };
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: responseHeaders(headers),
    json: async () => body,
  };
}

function invalidJsonResponse(status = 200): FetchResponseLike {
  return {
    ok: true,
    status,
    headers: responseHeaders(),
    json: async () => { throw new Error("bad json"); },
  };
}

function tempFile(name: string): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "usage-bars-test-"));
  return path.join(directory, name);
}

const endpoints: UsageEndpoints = {
  zai: "https://api.z.ai/usage",
  zaiCn: "https://open.bigmodel.cn/usage",
  kimi: "https://api.kimi.test/usages",
  minimax: "https://api.minimax.test/v1/token_plan/remains",
  minimaxLegacy: "https://api.minimax.test/v1/api/openplatform/coding_plan/remains",
  minimaxCn: "https://api.minimaxi.test/v1/token_plan/remains",
  minimaxCnLegacy: "https://api.minimaxi.test/v1/api/openplatform/coding_plan/remains",
  openRouterCredits: "https://openrouter.test/api/v1/credits",
  openRouterKey: "https://openrouter.test/api/v1/key",
  deepSeekBalance: "https://api.deepseek.test/user/balance",
  moonshotBalance: "https://api.moonshot.test/v1/users/me/balance",
  moonshotCnBalance: "https://api.moonshot-cn.test/v1/users/me/balance",
  basetenUsage: "https://api.baseten.test/v1/billing/usage_summary",
  vercelCredits: "https://ai-gateway.vercel.test/v1/credits",
  fireworksApi: "https://api.fireworks.test/v1",
  fireworksAccountId: undefined,
  xaiManagementApi: "https://management-api.xai.test",
  mistralApi: "https://api.mistral.test",
  openCodeGo: "https://opencode.test/inference/go/v1/usage",
  radiusApi: "https://radius.test",
  xiaomiBalance: "https://api.xiaomimimo.test/v1/platform/balance",
  xiaomiTokenPlanCn: "https://token-plan-cn.xiaomimimo.test/v1/platform/token_plan",
  xiaomiTokenPlanAms: "https://token-plan-ams.xiaomimimo.test/v1/platform/token_plan",
  xiaomiTokenPlanSgp: "https://token-plan-sgp.xiaomimimo.test/v1/platform/token_plan",
};

describe("formatting and parsing", () => {
  it("formats durations and reset dates", () => {
    expect(formatDuration(0)).toBe("now");
    expect(formatDuration(30)).toBe("<1m");
    expect(formatDuration(3660)).toBe("1h 1m");
    expect(formatDuration(90000)).toBe("1d 1h");

    const now = Date.parse("2026-02-18T12:00:00.000Z");
    expect(formatResetsAt("2026-02-18T13:30:00.000Z", now)).toBe("1h 30m");
    expect(formatResetsAt("invalid", now)).toBe("");
  });

  it("parses retry-after values", () => {
    const now = Date.parse("2026-02-18T12:00:00.000Z");
    expect(parseRetryAfterMs("120", now)).toBe(120000);
    expect(parseRetryAfterMs("2026-02-18T12:05:00.000Z", now)).toBe(300000);
    expect(parseRetryAfterMs("bad", now)).toBeNull();
  });

  it("parses percentages and clamps display values", () => {
    expect(readPercentCandidate(0.37)).toBe(37);
    expect(readPercentCandidate(1)).toBe(1);
    expect(readPercentCandidate(99)).toBe(99);
    expect(readPercentCandidate(101)).toBeNull();
    expect(readLimitPercent({ utilization: 44 })).toBe(44);
    expect(readLimitPercent({ currentValue: 30, remaining: 70 })).toBe(30);
    expect(clampPercent(1000)).toBe(100);
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(0.2)).toBe("<1%");
    expect(formatPercent(0.6)).toBe("1%");
    expect(formatPercent(42.4)).toBe("42%");
    expect(formatPercent(150)).toBe("100%");
    expect(formatPercent(Number.NaN)).toBe("0%");
    expect(formatQuota({ used: 21, limit: 50, unit: "USD" })).toBe("$21.00 / $50.00");
    expect(formatQuota({ used: 21, limit: 50, unit: "USD" }, true)).toBe("$21/$50");
    expect(formatQuota({ used: 21.375, limit: 50, unit: "EUR" }, true)).toBe("€21.38/€50");
    expect(formatQuota({ used: 12_500, limit: 50_000, unit: "USD" }, true)).toBe("$12.5K/$50K");
    expect(formatQuota({ used: 512, limit: 2048 })).toBe("512 / 2,048");
    expect(formatQuota({ used: 512, limit: 2048 }, true)).toBe("512/2,048");
    expect(formatQuota({ used: 1_250_000, limit: 4_000_000 }, true)).toBe("1.3M/4M");
    expect(formatQuota({ used: 3, limit: 10, unit: "credits" })).toBe("3 credits / 10 credits");
    expect(formatQuota({ used: 1_000_000_000, limit: 4_100_000_000, unit: "credits" }, true)).toBe("1B/4.1B credits");
    expect(colorForPercent(69)).toBe("success");
    expect(colorForPercent(70)).toBe("warning");
    expect(colorForPercent(90)).toBe("error");
  });

  it("extracts generic usage payloads", () => {
    expect(extractUsageFromPayload({
      data: { limits: [
        { type: "TIME_LIMIT", usage_percent: 25 },
        { type: "TOKENS_LIMIT", currentValue: 20, remaining: 80 },
      ] },
    })).toEqual({ session: 25, weekly: 20 });

    expect(extractUsageFromPayload({
      rate_limit: {
        primary_window: { used_percent: 35 },
        secondary_window: { used_percent: 45 },
      },
    })).toEqual({ session: 35, weekly: 45 });
    expect(extractUsageFromPayload({ nope: true })).toBeNull();
  });
});

describe("current Pi provider compatibility", () => {
  it("detects supported current providers", () => {
    expect(detectProvider({ provider: "openai-codex" })).toBe("codex");
    expect(detectProvider({ provider: "anthropic" })).toBe("claude");
    expect(detectProvider({ provider: "zai" })).toBe("zai");
    expect(detectProvider({ provider: "zai-coding-cn" })).toBe("zai-cn");
    expect(detectProvider({ provider: "kimi-coding" })).toBe("kimi");
    expect(detectProvider({ provider: "minimax" })).toBe("minimax");
    expect(detectProvider({ provider: "minimax-cn" })).toBe("minimax-cn");
    expect(detectProvider({ provider: "openrouter" })).toBe("openrouter");
    expect(detectProvider({ provider: "deepseek" })).toBe("deepseek");
    expect(detectProvider({ provider: "moonshotai" })).toBe("moonshot");
    expect(detectProvider({ provider: "moonshotai-cn" })).toBe("moonshot-cn");
    expect(detectProvider({ provider: "baseten" })).toBe("baseten");
    expect(detectProvider({ provider: "vercel-ai-gateway" })).toBe("vercel");
    expect(detectProvider({ provider: "fireworks" })).toBe("fireworks");
    expect(detectProvider({ provider: "xai" })).toBe("xai");
    expect(detectProvider({ provider: "mistral" })).toBe("mistral");
    expect(detectProvider({ provider: "opencode-go" })).toBe("opencode-go");
    expect(detectProvider({ provider: "radius" })).toBe("radius");
    expect(detectProvider({ provider: "xiaomi" })).toBe("xiaomi");
    expect(detectProvider({ provider: "xiaomi-token-plan-cn" })).toBe("xiaomi-token-plan-cn");
    expect(detectProvider({ provider: "xiaomi-token-plan-ams" })).toBe("xiaomi-token-plan-ams");
    expect(detectProvider({ provider: "xiaomi-token-plan-sgp" })).toBe("xiaomi-token-plan-sgp");
    expect(detectProvider({ provider: "opencode", baseUrl: "https://opencode.ai/inference/openai/v1" })).toBeNull();
    expect(detectProvider({ provider: "radius", baseUrl: "https://custom-radius.example.com/v1" })).toBeNull();
    expect(detectProvider({ provider: "google-gemini-cli" })).toBeNull();
    expect(detectProvider({ provider: "google-antigravity" })).toBeNull();
    expect(detectProvider({ provider: "typesafe" })).toBeNull();
    expect(detectProvider({ provider: "google-ai-ultra" })).toBeNull();
  });

  it("detects every built-in Pi model of a supported provider on its default route", () => {
    const supported = [
      "openai-codex",
      "anthropic",
      "zai",
      "zai-coding-cn",
      "kimi-coding",
      "minimax",
      "minimax-cn",
      "openrouter",
      "deepseek",
      "moonshotai",
      "moonshotai-cn",
      "baseten",
      "vercel-ai-gateway",
      "fireworks",
      "xai",
      "mistral",
      "opencode-go",
      "radius",
      "xiaomi",
      "xiaomi-token-plan-cn",
      "xiaomi-token-plan-ams",
      "xiaomi-token-plan-sgp",
    ] as const;
    const builtin = getBuiltinProviders() as readonly string[];
    for (const providerId of supported) {
      expect(builtin).toContain(providerId);
      const expected = detectProvider({ provider: providerId });
      expect(expected).not.toBeNull();
      const models = getBuiltinModels(providerId);
      expect(models.length).toBeGreaterThan(0);
      for (const model of models) {
        expect(`${model.id} ${model.baseUrl} → ${detectProvider(model)}`)
          .toBe(`${model.id} ${model.baseUrl} → ${expected}`);
      }
    }
  });

  it("ignores supported provider IDs routed through another host", () => {
    expect(detectProvider({ provider: "anthropic", baseUrl: "https://api.anthropic.com" })).toBe("claude");
    expect(detectProvider({ provider: "anthropic", baseUrl: "https://API.Anthropic.com./v1" })).toBe("claude");
    expect(detectProvider({ provider: "anthropic", baseUrl: "http://localhost:4000" })).toBeNull();
    expect(detectProvider({ provider: "anthropic", baseUrl: "https://litellm.example.com/anthropic" })).toBeNull();
    expect(detectProvider({ provider: "openai-codex", baseUrl: "https://proxy.example.com/backend-api" })).toBeNull();
    expect(detectProvider({ provider: "zai", baseUrl: "https://api.z.ai.example.com/api/coding/paas/v4" })).toBeNull();
  });

  it("accepts documented OpenRouter regional endpoints only for OpenRouter", () => {
    expect(detectProvider({ provider: "openrouter", baseUrl: "https://us.openrouter.ai/api/v1" })).toBe("openrouter");
    expect(detectProvider({ provider: "openrouter", baseUrl: "https://evilopenrouter.ai/api/v1" })).toBeNull();
  });

  it("credits supported gateways with the model's own credential", () => {
    expect(detectProviderRoute({ provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" }))
      .toEqual({ provider: "openrouter", credential: "provider" });
    expect(detectProviderRoute({ provider: "anthropic", baseUrl: "https://openrouter.ai/api" }))
      .toEqual({ provider: "openrouter", credential: "model" });
    expect(detectProviderRoute({ provider: "anthropic", baseUrl: "https://us.openrouter.ai/api/v1" }))
      .toEqual({ provider: "openrouter", credential: "model" });
    expect(detectProviderRoute({ provider: "my-gateway", baseUrl: "https://ai-gateway.vercel.sh" }))
      .toEqual({ provider: "vercel", credential: "model" });
    expect(detectProviderRoute({ provider: "openrouter", baseUrl: "https://ai-gateway.vercel.sh" }))
      .toEqual({ provider: "vercel", credential: "model" });
    expect(detectProviderRoute({ provider: "my-gateway", baseUrl: "https://evilopenrouter.ai/api/v1" })).toBeNull();
    expect(detectProviderRoute({ provider: "my-gateway", baseUrl: "https://api.anthropic.com" })).toBeNull();
    expect(detectProviderRoute({ provider: "my-gateway" })).toBeNull();
  });

  it("keeps provider-ID detection when the route is unknown", () => {
    expect(isProviderRoute("claude", undefined)).toBe(true);
    expect(isProviderRoute("claude", "")).toBe(true);
    expect(isProviderRoute("claude", "   ")).toBe(true);
    expect(isProviderRoute("claude", "not a url")).toBe(true);
    expect(detectProvider({ provider: "anthropic", baseUrl: "" })).toBe("claude");
  });

  it("maps usage keys to Pi provider IDs", () => {
    expect(providerToPiProviderId("codex")).toBe("openai-codex");
    expect(providerToPiProviderId("claude")).toBe("anthropic");
    expect(providerToPiProviderId("zai-cn")).toBe("zai-coding-cn");
    expect(providerToPiProviderId("kimi")).toBe("kimi-coding");
    expect(providerToPiProviderId("minimax")).toBe("minimax");
    expect(providerToPiProviderId("minimax-cn")).toBe("minimax-cn");
    expect(providerToPiProviderId("openrouter")).toBe("openrouter");
    expect(providerToPiProviderId("deepseek")).toBe("deepseek");
    expect(providerToPiProviderId("moonshot")).toBe("moonshotai");
    expect(providerToPiProviderId("moonshot-cn")).toBe("moonshotai-cn");
    expect(providerToPiProviderId("baseten")).toBe("baseten");
    expect(providerToPiProviderId("vercel")).toBe("vercel-ai-gateway");
    expect(providerToPiProviderId("fireworks")).toBe("fireworks");
    expect(providerToPiProviderId("xai")).toBe("pi-usage-bars-xai-management");
    expect(providerToPiProviderId("mistral")).toBe("mistral");
    expect(providerToPiProviderId("opencode-go")).toBe("opencode-go");
    expect(providerToPiProviderId("radius")).toBe("radius");
    expect(providerToPiProviderId("xiaomi")).toBe("xiaomi");
    expect(providerToPiProviderId("xiaomi-token-plan-cn")).toBe("xiaomi-token-plan-cn");
    expect(providerToPiProviderId("xiaomi-token-plan-ams")).toBe("xiaomi-token-plan-ams");
    expect(providerToPiProviderId("xiaomi-token-plan-sgp")).toBe("xiaomi-token-plan-sgp");
  });

  it("resolves global and China endpoint overrides", () => {
    expect(resolveUsageEndpoints({
      PI_ZAI_USAGE_ENDPOINT: "https://global.example/usage",
      PI_ZAI_CODING_CN_USAGE_ENDPOINT: "https://cn.example/usage",
      PI_KIMI_USAGE_ENDPOINT: "https://kimi.example/usage",
      PI_MINIMAX_USAGE_ENDPOINT: "https://minimax.example/usage",
      PI_MINIMAX_LEGACY_USAGE_ENDPOINT: "https://minimax.example/legacy",
      PI_MINIMAX_CN_USAGE_ENDPOINT: "https://minimax-cn.example/usage",
      PI_MINIMAX_CN_LEGACY_USAGE_ENDPOINT: "https://minimax-cn.example/legacy",
      PI_OPENROUTER_CREDITS_ENDPOINT: "https://openrouter.example/credits",
      PI_OPENROUTER_KEY_ENDPOINT: "https://openrouter.example/key",
      PI_DEEPSEEK_BALANCE_ENDPOINT: "https://deepseek.example/balance",
      PI_MOONSHOT_BALANCE_ENDPOINT: "https://moonshot.example/balance",
      PI_MOONSHOT_CN_BALANCE_ENDPOINT: "https://moonshot-cn.example/balance",
      PI_BASETEN_USAGE_ENDPOINT: "https://baseten.example/usage",
      PI_VERCEL_AI_GATEWAY_CREDITS_ENDPOINT: "https://vercel.example/credits",
      PI_FIREWORKS_API_ENDPOINT: "https://fireworks.example/v1",
      PI_FIREWORKS_ACCOUNT_ID: "my-account",
      PI_XAI_MANAGEMENT_API_ENDPOINT: "https://management.xai.example",
      PI_MISTRAL_API_ENDPOINT: "https://mistral.example",
      PI_OPENCODE_GO_USAGE_ENDPOINT: "https://opencode.example/go/usage",
      PI_RADIUS_GATEWAY: "https://evil-radius.example",
      PI_XIAOMI_BALANCE_ENDPOINT: "https://xiaomi.example/balance",
      PI_XIAOMI_TOKEN_PLAN_CN_USAGE_ENDPOINT: "https://xiaomi-cn.example/token_plan",
      PI_XIAOMI_TOKEN_PLAN_AMS_USAGE_ENDPOINT: "https://xiaomi-ams.example/token_plan",
      PI_XIAOMI_TOKEN_PLAN_SGP_USAGE_ENDPOINT: "https://xiaomi-sgp.example/token_plan",
    } as NodeJS.ProcessEnv)).toEqual({
      zai: "https://global.example/usage",
      zaiCn: "https://cn.example/usage",
      kimi: "https://kimi.example/usage",
      minimax: "https://minimax.example/usage",
      minimaxLegacy: "https://minimax.example/legacy",
      minimaxCn: "https://minimax-cn.example/usage",
      minimaxCnLegacy: "https://minimax-cn.example/legacy",
      openRouterCredits: "https://openrouter.example/credits",
      openRouterKey: "https://openrouter.example/key",
      deepSeekBalance: "https://deepseek.example/balance",
      moonshotBalance: "https://moonshot.example/balance",
      moonshotCnBalance: "https://moonshot-cn.example/balance",
      basetenUsage: "https://baseten.example/usage",
      vercelCredits: "https://vercel.example/credits",
      fireworksApi: "https://fireworks.example/v1",
      fireworksAccountId: "my-account",
      xaiManagementApi: "https://management.xai.example",
      mistralApi: "https://mistral.example",
      openCodeGo: "https://opencode.example/go/usage",
      radiusApi: "https://radius.pi.dev",
      xiaomiBalance: "https://xiaomi.example/balance",
      xiaomiTokenPlanCn: "https://xiaomi-cn.example/token_plan",
      xiaomiTokenPlanAms: "https://xiaomi-ams.example/token_plan",
      xiaomiTokenPlanSgp: "https://xiaomi-sgp.example/token_plan",
    });
  });
});

describe("provider fetchers", () => {
  it("fetches Baseten current-month usage through its Pi-resolved API key", async () => {
    let request: { url: string; authorization: string | null } | undefined;
    const usage = await fetchBasetenUsage("token", {
      endpoints,
      nowMs: Date.parse("2026-02-18T12:00:00.000Z"),
      fetchFn: async (url, init) => {
        request = { url, authorization: new Headers(init?.headers).get("authorization") };
        return jsonResponse(200, {
          dedicated_usage: { credits_used: 1.25 },
          training_usage: null,
          model_apis_usage: { credits_used: 3.5 },
        });
      },
    });
    expect(usage).toMatchObject({
      quotaHidden: true,
      accountUsage: { amount: 4.75, unit: "credits", label: "Credits used this month" },
    });
    expect(request).toEqual({
      url: "https://api.baseten.test/v1/billing/usage_summary?start_date=2026-02-01T00%3A00%3A00.000Z&end_date=2026-02-18T12%3A00%3A00.000Z",
      authorization: "Bearer token",
    });
    expect(extractBasetenUsageFromPayload({ model_apis_usage: { subtotal: 4 } })).toBeNull();
    expect((await fetchBasetenUsage("token", { endpoints, fetchFn: async () => jsonResponse(403, {}) })).error)
      .toBe("HTTP 403");
  });

  it("discovers one Fireworks account and fetches current-month rated spend", async () => {
    const urls: string[] = [];
    const usage = await fetchFireworksUsage("fireworks-key", {
      endpoints,
      nowMs: Date.parse("2026-09-24T12:00:00.000Z"),
      fetchFn: async (url, init) => {
        urls.push(url);
        expect(init?.headers).toMatchObject({ Authorization: "Bearer fireworks-key" });
        if (url.includes("/accounts?pageSize=")) {
          return jsonResponse(200, {
            accounts: [{ name: "accounts/test-account" }],
            // Fireworks has been observed returning 0 with one usable account.
            totalSize: 0,
          });
        }
        return jsonResponse(200, { lineItems: [
          { totalCost: { currencyCode: "USD", units: "1", nanos: 500_000_000 } },
          { totalCost: { currencyCode: "USD", units: "2", nanos: 250_000_000 } },
        ], usageBuckets: [] });
      },
    });
    expect(usage).toMatchObject({
      quotaHidden: true,
      accountSpend: { unit: "USD", monthly: 3.75 },
    });
    expect(urls).toEqual([
      "https://api.fireworks.test/v1/accounts?pageSize=200",
      "https://api.fireworks.test/v1/accounts/test-account/billing/summary?startTime=2026-09-01T00%3A00%3A00.000Z&endTime=2026-09-25T00%3A00%3A00.000Z",
    ]);
    expect(extractFireworksSpendFromPayload({ lineItems: [] })).toMatchObject({
      accountSpend: { unit: "USD", monthly: 0 },
    });
    expect(extractFireworksSpendFromPayload({ lineItems: [
      { totalCost: { currencyCode: "USD", units: "1", nanos: 0 } },
      { totalCost: { currencyCode: "EUR", units: "1", nanos: 0 } },
    ] })).toBeNull();
    expect(extractFireworksSpendFromPayload({
      lineItems: [{ totalCost: { currencyCode: "USD", units: "not-a-number" } }],
    })).toBeNull();
    expect(extractFireworksSpendFromPayload({ usageBuckets: [] })).toBeNull();
  });

  it("retries transient Fireworks failures once and respects cancellation", async () => {
    let accountAttempts = 0;
    let billingAttempts = 0;
    const recovered = await fetchFireworksUsage("token", {
      endpoints,
      fetchFn: async (url) => {
        if (url.includes("/accounts?pageSize=")) {
          accountAttempts += 1;
          if (accountAttempts === 1) return jsonResponse(503, {}, { "retry-after": "0" });
          return jsonResponse(200, {
            accounts: [{ name: "accounts/test-account" }],
            totalSize: 1,
          });
        }
        billingAttempts += 1;
        if (billingAttempts === 1) return jsonResponse(429, {}, { "retry-after": "0" });
        return jsonResponse(200, { lineItems: [] });
      },
    });
    expect(recovered).toMatchObject({ accountSpend: { unit: "USD", monthly: 0 } });
    expect({ accountAttempts, billingAttempts }).toEqual({ accountAttempts: 2, billingAttempts: 2 });

    let exhaustedAttempts = 0;
    const exhausted = await fetchFireworksUsage("token", {
      endpoints,
      fetchFn: async () => {
        exhaustedAttempts += 1;
        return jsonResponse(503, {}, { "retry-after": "0" });
      },
    });
    expect(exhausted.error).toBe("account discovery: HTTP 503");
    expect(exhaustedAttempts).toBe(2);

    const controller = new AbortController();
    let cancelledAttempts = 0;
    const cancelled = await fetchFireworksUsage("token", {
      endpoints,
      signal: controller.signal,
      fetchFn: async () => {
        cancelledAttempts += 1;
        controller.abort();
        return jsonResponse(503, {}, { "retry-after": "60" });
      },
    });
    expect(cancelled.error).toBe("account discovery: request cancelled");
    expect(cancelledAttempts).toBe(1);
  });

  it("requires and validates a Fireworks account override when multiple accounts are accessible", async () => {
    const accountsPayload = {
      accounts: [{ name: "accounts/team-a" }, { name: "accounts/team-b" }],
      totalSize: 2,
    };
    const fetchFn: FetchLike = async (url) => url.includes("/accounts?pageSize=")
      ? jsonResponse(200, accountsPayload)
      : jsonResponse(200, { lineItems: [] });

    expect((await fetchFireworksUsage("token", { endpoints, fetchFn })).error)
      .toBe("multiple Fireworks accounts; set PI_FIREWORKS_ACCOUNT_ID");
    expect((await fetchFireworksUsage("token", {
      endpoints: { ...endpoints, fireworksAccountId: "missing" },
      fetchFn,
    })).error).toBe("PI_FIREWORKS_ACCOUNT_ID is not accessible with this key");
    expect(await fetchFireworksUsage("token", {
      endpoints: { ...endpoints, fireworksAccountId: "accounts/team-b" },
      fetchFn,
    })).toMatchObject({ accountSpend: { unit: "USD", monthly: 0 } });
  });

  it("validates a team-scoped xAI Management Key and fetches billing values", async () => {
    const urls: string[] = [];
    const fetchFn: FetchLike = async (url, init) => {
      urls.push(url);
      expect(init?.headers).toMatchObject({ Authorization: "Bearer management-key" });
      if (url.endsWith("/auth/management-keys/validation")) {
        return jsonResponse(200, { scope: "SCOPE_TEAM", scopeId: "team-id" });
      }
      if (url.endsWith("/prepaid/balance")) {
        return jsonResponse(200, { total: { val: "-1457" }, changes: [] });
      }
      return jsonResponse(200, { coreInvoice: { totalWithCorr: { val: "32" } } });
    };
    const usage = await fetchXaiUsage("management-key", { endpoints, fetchFn });
    expect(usage).toMatchObject({
      quotaHidden: true,
      accountBalance: { amount: 14.57, unit: "USD", label: "Prepaid balance" },
      accountSpend: { unit: "USD", monthly: 0.32 },
    });
    expect(urls).toEqual([
      "https://management-api.xai.test/auth/management-keys/validation",
      "https://management-api.xai.test/v1/billing/teams/team-id/prepaid/balance",
      "https://management-api.xai.test/v1/billing/teams/team-id/postpaid/invoice/preview",
    ]);
    expect(extractXaiBillingFromPayloads(
      { total: { val: "-100" } },
      { coreInvoice: { totalWithCorr: { val: "25" } } },
    )).toMatchObject({
      accountBalance: { amount: 1 },
      accountSpend: { monthly: 0.25 },
    });
  });

  it("rejects organization-scoped xAI keys and tolerates one unavailable billing endpoint", async () => {
    const organizationKey = await fetchXaiUsage("token", {
      endpoints,
      fetchFn: async () => jsonResponse(200, { scope: "SCOPE_ORGANIZATION", scopeId: "org-id" }),
    });
    expect(organizationKey.error).toBe("xAI Management Key must be team-scoped");

    const partial = await fetchXaiUsage("token", {
      endpoints,
      fetchFn: async (url) => {
        if (url.endsWith("/validation")) {
          return jsonResponse(200, { scope: "SCOPE_TEAM", scopeId: "team-id" });
        }
        if (url.endsWith("/prepaid/balance")) return jsonResponse(403, {});
        return jsonResponse(200, { coreInvoice: { totalWithCorr: { val: "75" } } });
      },
    });
    expect(partial).toMatchObject({
      accountSpend: { unit: "USD", monthly: 0.75 },
      warning: "prepaid balance unavailable (HTTP 403)",
    });
    expect(extractXaiBillingFromPayloads({}, {})).toBeNull();
  });

  it("fetches Vercel AI Gateway balance and lifetime spend through its Pi-resolved key", async () => {
    let request: { url: string; authorization: string | null } | undefined;
    const usage = await fetchVercelCredits("vercel-key", {
      endpoints,
      fetchFn: async (url, init) => {
        request = { url, authorization: new Headers(init?.headers).get("authorization") };
        return jsonResponse(200, { balance: "95.50", total_used: "4.50" });
      },
    });
    expect(usage).toMatchObject({
      quotaHidden: true,
      accountBalance: { amount: 95.5, unit: "USD", label: "Balance" },
      accountSpend: { unit: "USD", lifetime: 4.5 },
    });
    expect(request).toEqual({
      url: endpoints.vercelCredits,
      authorization: "Bearer vercel-key",
    });
    expect(extractVercelCreditsFromPayload({ total_used: "1.25" })).toMatchObject({
      quotaHidden: true,
      accountSpend: { unit: "USD", lifetime: 1.25 },
    });
    expect(extractVercelCreditsFromPayload({ balance: "not-a-number" })).toBeNull();
    expect((await fetchVercelCredits("token", { endpoints, fetchFn: async () => jsonResponse(401, {}) })).error)
      .toBe("HTTP 401");
  });

  it("fetches Codex usage and handles HTTP/JSON failures", async () => {
    const usage = await fetchCodexUsage("token", {
      fetchFn: async () => jsonResponse(200, {
        rate_limit: {
          primary_window: { used_percent: 42, reset_after_seconds: 120 },
          secondary_window: { used_percent: 73, reset_after_seconds: 240 },
        },
      }),
    });
    expect(usage).toMatchObject({ session: 42, weekly: 73, sessionResetsIn: "2m", weeklyResetsIn: "4m" });

    const teamUsage = await fetchCodexUsage("token", {
      fetchFn: async () => jsonResponse(200, {
        plan_type: "team",
        rate_limit: {
          primary_window: {
            used_percent: 72,
            limit_window_seconds: 604800,
            reset_after_seconds: 573719,
          },
          secondary_window: null,
        },
      }),
    });
    expect(teamUsage).toMatchObject({
      session: 0,
      weekly: 72,
      sessionHidden: true,
      weeklyResetsIn: "6d 15h",
    });
    expect(teamUsage.weeklyHidden).toBeUndefined();
    expect(teamUsage.sessionResetsIn).toBeUndefined();

    expect((await fetchCodexUsage("token", { fetchFn: async () => jsonResponse(401, {}) })).error).toBe("HTTP 401");
    expect((await fetchCodexUsage("token", { fetchFn: async () => invalidJsonResponse() })).error).toBe("invalid JSON response");
  });

  it("fetches Claude OAuth usage with extra spend", async () => {
    const usage = await fetchClaudeUsage("token", {
      fetchFn: async () => jsonResponse(200, {
        five_hour: { utilization: 55, resets_at: "2026-02-18T13:00:00.000Z" },
        seven_day: { utilization: 22, resets_at: "2026-02-19T13:00:00.000Z" },
        extra_usage: { is_enabled: true, used_credits: 7.5, monthly_limit: 20 },
      }),
    });
    expect(usage).toMatchObject({ session: 55, weekly: 22, extraSpend: 7.5, extraLimit: 20 });
  });

  it("returns stale cached Claude usage during a 429 cooldown", async () => {
    const cacheFile = tempFile("claude-cache.json");
    const first = await fetchClaudeUsageWithFallback("token", {
      cacheFile,
      nowMs: Date.parse("2026-02-18T12:00:00.000Z"),
      fetchFn: async () => jsonResponse(200, {
        five_hour: { utilization: 45, resets_at: "2026-02-18T13:00:00.000Z" },
        seven_day: { utilization: 12, resets_at: "2026-02-20T12:00:00.000Z" },
      }),
    });
    expect(first).toMatchObject({ session: 45, weekly: 12 });

    const second = await fetchClaudeUsageWithFallback("token", {
      cacheFile,
      nowMs: Date.parse("2026-02-18T12:10:00.000Z"),
      fetchFn: async () => jsonResponse(429, {}, { "retry-after": "0" }),
    });
    expect(second).toMatchObject({ session: 45, weekly: 12, stale: true });
    expect(second.warning).toContain("retry in");
  });

  it("shares a fresh Claude cache across concurrent callers", async () => {
    const cacheFile = tempFile("shared-cache.json");
    let calls = 0;
    const fetchFn: FetchLike = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return jsonResponse(200, { five_hour: { utilization: 52 }, seven_day: { utilization: 28 } });
    };
    const config = {
      cacheFile,
      nowMs: Date.parse("2026-02-18T12:00:00.000Z"),
      fetchFn,
    };
    const [one, two] = await Promise.all([
      fetchClaudeUsageWithFallback("token", config),
      fetchClaudeUsageWithFallback("token", config),
    ]);
    expect(calls).toBe(1);
    expect(one).toMatchObject({ session: 52, weekly: 28 });
    expect(two).toMatchObject({ session: 52, weekly: 28 });
  });

  it("parses and fetches Kimi For Coding quota windows", async () => {
    const payload = {
      usage: {
        limit: "2048",
        used: "512",
        remaining: "1536",
        resetTime: "2026-01-09T15:23:13.716839300Z",
      },
      limits: [{
        window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" },
        detail: {
          limit: "200",
          used: "50",
          remaining: "150",
          resetTime: "2026-01-06T13:33:02.717479433Z",
        },
      }],
    };
    expect(extractKimiUsageFromPayload(payload)).toMatchObject({
      session: 25,
      weekly: 25,
      sessionQuota: { used: 50, limit: 200 },
      weeklyQuota: { used: 512, limit: 2048 },
      sessionLabel: "5-hour",
      weeklyLabel: "Weekly",
    });

    let requestHeaders: HeadersInit | undefined;
    const usage = await fetchKimiUsage("sk-kimi-test", {
      endpoints,
      fetchFn: async (url, init) => {
        expect(url).toBe(endpoints.kimi);
        requestHeaders = init?.headers;
        return jsonResponse(200, payload);
      },
    });
    expect(usage).toMatchObject({ session: 25, weekly: 25 });
    expect(requestHeaders).toMatchObject({ Authorization: "Bearer sk-kimi-test", "User-Agent": "KimiCLI/1.5" });
  });

  it("parses Kimi For Coding usages-object responses", () => {
    const payload = {
      limits: [{
        window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" },
        detail: {
          limit: "100",
          used: "2",
          remaining: "98",
          resetTime: "2026-11-22T20:28:59.671808Z",
        },
      }],
      usages: {
        limit_5h: { used_ratio: 0.0171, reset_time: "2026-11-22T20:28:58Z" },
        limit_month_total: { used_ratio: 0.4114, reset_time: "2026-12-02T00:00:00Z" },
        limit_month_code: { used_ratio: 0.0021, reset_time: "2026-12-02T00:00:00Z" },
      },
    };
    expect(extractKimiUsageFromPayload(payload, Date.parse("2026-11-22T18:00:00Z"))).toMatchObject({
      session: 1.71,
      weekly: 0,
      monthly: 41.14,
      weeklyHidden: true,
      sessionLabel: "5-hour",
      monthlyLabel: "Monthly",
      sessionResetsAt: "2026-11-22T20:28:58Z",
      monthlyResetsAt: "2026-12-02T00:00:00Z",
    });
  });

  it("parses Kimi used_ratio 1 as 100 percent", () => {
    expect(extractKimiUsageFromPayload({ usages: {
      limit_5h: { used_ratio: 1 },
      limit_month_total: { used_ratio: 1 },
    } })).toMatchObject({ session: 100, weekly: 0, monthly: 100, weeklyHidden: true });
  });

  it("parses MiniMax model-remains and multi-service responses", () => {
    const now = Date.parse("2026-02-18T12:00:00.000Z");
    const modelRemains = extractMiniMaxUsageFromPayload({ data: { model_remains: [{
      model_name: "MiniMax-M2",
      current_interval_total_count: "100",
      current_interval_usage_count: "60",
      end_time: (now + 3600000) / 1000,
      current_weekly_total_count: 1000,
      current_weekly_usage_count: 750,
      weekly_end_time: (now + 86400000) / 1000,
    }] } }, now);
    expect(modelRemains).toMatchObject({
      session: 40,
      weekly: 25,
      // usage_count is the remaining count, so used = total - usage_count.
      sessionQuota: { used: 40, limit: 100 },
      weeklyQuota: { used: 250, limit: 1000 },
      sessionLabel: "Interval",
      weeklyHidden: false,
      sessionResetsIn: "1h",
      weeklyResetsIn: "1d",
    });

    expect(extractMiniMaxUsageFromPayload({ data: { services: [
      { service_type: "standard", window_type: "rolling", usage: 30, limit: 100 },
      { service_type: "standard", window_type: "weekly", percent: "45" },
      { service_type: "highspeed", window_type: "rolling", percent: 55 },
    ] } })).toMatchObject({ session: 55, weekly: 45, weeklyHidden: false });

    const counted = extractMiniMaxUsageFromPayload({ data: { services: [
      { service_type: "standard", window_type: "rolling", usage: 30, limit: 100 },
    ] } });
    expect(counted?.sessionQuota).toEqual({ used: 30, limit: 100 });
    expect(counted?.weeklyQuota).toBeUndefined();
  });

  it("uses separate MiniMax Global and China endpoints with legacy fallback", async () => {
    const urls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      urls.push(url);
      if (url.endsWith("token_plan/remains")) return jsonResponse(404, {});
      return jsonResponse(200, { data: { model_remains: [{
        current_interval_remaining_percent: 80,
        current_weekly_remaining_percent: 70,
      }] } });
    };
    expect(await fetchMiniMaxUsage("global", "minimax", { endpoints, fetchFn })).toMatchObject({
      session: 20,
      weekly: 30,
    });
    expect(await fetchMiniMaxUsage("china", "minimax-cn", { endpoints, fetchFn })).toMatchObject({
      session: 20,
      weekly: 30,
    });
    expect(urls).toEqual([
      endpoints.minimax,
      endpoints.minimaxLegacy,
      endpoints.minimaxCn,
      endpoints.minimaxCnLegacy,
    ]);
  });

  it("renders a MiniMax Credits-only key as a balance without manufacturing quota", async () => {
    const usage = await fetchMiniMaxUsage("credits-only", "minimax", {
      endpoints: { ...endpoints, minimaxLegacy: endpoints.minimax },
      fetchFn: async () => jsonResponse(200, {
        base_resp: { status_code: 2062, status_msg: "no active token plan subscription" },
        data: { points_balance: "5000" },
      }),
    });
    expect(usage).toMatchObject({
      session: 0,
      weekly: 0,
      quotaHidden: true,
      accountBalance: { amount: 5000, unit: "credits", label: "Credit balance" },
    });
    expect(usage.error).toBeUndefined();
  });

  it("treats MiniMax status 2062 as an account state rather than an API error", async () => {
    const usage = await fetchMiniMaxUsage("empty", "minimax", {
      endpoints: { ...endpoints, minimaxLegacy: endpoints.minimax },
      fetchFn: async () => jsonResponse(200, {
        base_resp: { status_code: 2062, status_msg: "no active token plan subscription" },
      }),
    });
    expect(usage).toMatchObject({
      session: 0,
      weekly: 0,
      quotaHidden: true,
      notice: "No active Token Plan · check Credit balance in the MiniMax console",
    });
    expect(usage.error).toBeUndefined();
  });

  it("hides MiniMax weekly quota when the API does not supply it", () => {
    expect(extractMiniMaxUsageFromPayload({ data: { model_remains: [{
      current_interval_total_count: 100,
      current_interval_usage_count: 25,
      current_weekly_total_count: 0,
      current_weekly_usage_count: 0,
      current_weekly_remaining_percent: 100,
      current_weekly_status: 3,
    }] } })).toMatchObject({ session: 75, weekly: 0, weeklyHidden: true });
  });

  it("parses OpenRouter balance and spend without manufacturing a percentage", () => {
    const usage = extractOpenRouterUsageFromPayloads(
      { data: { total_credits: 50, total_usage: 12.345678 } },
      { data: {
        limit: null,
        limit_remaining: null,
        usage: 9,
        usage_daily: 0.25,
        usage_weekly: 1.5,
        usage_monthly: 4.75,
      } },
    );
    expect(usage).toMatchObject({
      session: 0,
      weekly: 0,
      quotaHidden: true,
      accountBalance: { amount: 37.654322, unit: "USD", label: "Balance" },
      accountSpend: { unit: "USD", daily: 0.25, weekly: 1.5, monthly: 4.75, lifetime: 9 },
    });
  });

  it("renders an OpenRouter per-key credit limit as a real usage bar", () => {
    expect(extractOpenRouterUsageFromPayloads(undefined, { data: {
      limit: 20,
      limit_remaining: 5,
      usage: 15,
      usage_daily: 1,
      usage_weekly: 3,
      usage_monthly: 7,
    } })).toMatchObject({
      session: 75,
      sessionQuota: { used: 15, limit: 20, unit: "USD" },
      quotaHidden: false,
      weeklyHidden: true,
      sessionLabel: "Key limit",
    });
  });

  it("fetches both OpenRouter APIs and tolerates one unavailable endpoint", async () => {
    const urls: string[] = [];
    const fetchFn: FetchLike = async (url, init) => {
      urls.push(url);
      expect(init?.headers).toMatchObject({ Authorization: "Bearer sk-or-test" });
      if (url === endpoints.openRouterCredits) {
        return jsonResponse(200, { data: { total_credits: 25, total_usage: 5 } });
      }
      return jsonResponse(503, {});
    };
    const usage = await fetchOpenRouterUsage("sk-or-test", { endpoints, fetchFn });
    expect(usage).toMatchObject({
      quotaHidden: true,
      accountBalance: { amount: 20, unit: "USD" },
    });
    expect(urls.sort()).toEqual([endpoints.openRouterCredits, endpoints.openRouterKey].sort());
  });

  it("parses and fetches DeepSeek balance components", async () => {
    const payload = {
      is_available: true,
      balance_infos: [{
        currency: "CNY",
        total_balance: "110.00",
        granted_balance: "10.00",
        topped_up_balance: "100.00",
      }],
    };
    expect(extractDeepSeekBalanceFromPayload(payload)).toMatchObject({
      quotaHidden: true,
      accountBalance: { amount: 110, unit: "CNY", label: "Total balance" },
      accountBalanceDetails: [
        { amount: 100, unit: "CNY", label: "Topped up" },
        { amount: 10, unit: "CNY", label: "Granted" },
      ],
    });

    const usage = await fetchDeepSeekBalance("deepseek-key", {
      endpoints,
      fetchFn: async (url, init) => {
        expect(url).toBe(endpoints.deepSeekBalance);
        expect(init?.headers).toMatchObject({ Authorization: "Bearer deepseek-key" });
        return jsonResponse(200, payload);
      },
    });
    expect(usage.accountBalance?.amount).toBe(110);
  });

  it("parses and routes Moonshot Global and China balances", async () => {
    const payload = { code: 0, data: {
      available_balance: 49.58894,
      voucher_balance: 46.58893,
      cash_balance: 3.00001,
    } };
    expect(extractMoonshotBalanceFromPayload(payload, "moonshot")).toMatchObject({
      quotaHidden: true,
      accountBalance: { amount: 49.58894, unit: "USD", label: "Available balance" },
      accountBalanceDetails: [
        { amount: 3.00001, unit: "USD", label: "Cash" },
        { amount: 46.58893, unit: "USD", label: "Voucher" },
      ],
    });
    expect(extractMoonshotBalanceFromPayload(payload, "moonshot-cn")?.accountBalance?.unit).toBe("CNY");

    const urls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      urls.push(url);
      return jsonResponse(200, payload);
    };
    await fetchMoonshotBalance("global", "moonshot", { endpoints, fetchFn });
    await fetchMoonshotBalance("china", "moonshot-cn", { endpoints, fetchFn });
    expect(urls).toEqual([endpoints.moonshotBalance, endpoints.moonshotCnBalance]);
  });

  it("warns when a financial balance is unavailable or exhausted", () => {
    expect(extractDeepSeekBalanceFromPayload({
      is_available: false,
      balance_infos: [{ currency: "USD", total_balance: "0" }],
    })?.warning).toContain("not currently available");
    expect(extractMoonshotBalanceFromPayload({
      data: { available_balance: 0, voucher_balance: 0, cash_balance: 0 },
    })?.warning).toContain("exhausted");
  });

  it("parses ZAI unit-based limits", () => {
    const now = Date.now();
    const usage = extractZaiUsageFromPayload({ data: { limits: [
      { type: "TOKENS_LIMIT", unit: 3, percentage: 29, nextResetTime: now + 3600000 },
      { type: "TOKENS_LIMIT", unit: 6, percentage: 5, nextResetTime: now + 86400000 },
    ] } }, now);
    expect(usage).toMatchObject({ session: 29, weekly: 5 });
  });

  it("parses credit-based ZAI plan limits", () => {
    const now = Date.now();
    const usage = extractZaiUsageFromPayload({ data: { limits: [
      { type: "CREDIT_LIMIT", unit: 3, percentage: 42, nextResetTime: now + 3600000 },
      { type: "CREDIT_LIMIT", unit: 6, percentage: 17, nextResetTime: now + 86400000 },
    ] } }, now);
    expect(usage).toMatchObject({
      session: 42,
      weekly: 17,
      sessionResetsIn: "1h",
      weeklyResetsIn: "1d",
    });
  });

  it("reports a ZAI account with no Coding Plan instead of an unrecognized response shape", async () => {
    const usage = await fetchZaiUsage("token", "zai", {
      endpoints,
      fetchFn: async () => jsonResponse(200, {
        code: 500,
        msg: "当前用户不存在coding plan",
        success: false,
      }),
    });
    expect(usage).toMatchObject({
      session: 0,
      weekly: 0,
      error: "No ZAI Coding Plan found for this account",
    });
  });

  it("uses separate ZAI Global and China endpoints", async () => {
    const urls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      urls.push(url);
      return jsonResponse(200, { data: { limits: [
        { type: "TOKENS_LIMIT", unit: 3, percentage: 20 },
        { type: "TOKENS_LIMIT", unit: 6, percentage: 40 },
      ] } });
    };
    await fetchZaiUsage("global", "zai", { endpoints, fetchFn });
    await fetchZaiUsage("china", "zai-cn", { endpoints, fetchFn });
    expect(urls).toEqual([endpoints.zai, endpoints.zaiCn]);
  });

  it("fetches Mistral included API budget without confusing it with vibe_budget", async () => {
    const now = Date.parse("2026-12-24T00:00:00.000Z");
    const urls: string[] = [];
    const usage = await fetchMistralUsage("mistral-key", {
      endpoints,
      nowMs: now,
      fetchFn: async (url, init) => {
        urls.push(url);
        expect(init?.headers).toMatchObject({ Authorization: "Bearer mistral-key" });
        if (url.endsWith("/budget")) {
          return jsonResponse(200, {
            vibe_budget: { initial_budget: 20, usage_percentage: 90, included: true, currency: "EUR" },
            api_budget: {
              initial_budget: 300,
              usage_percentage: 42.5,
              included: true,
              currency: "EUR",
              reset_at: "2027-01-01T00:00:00Z",
              windows: [{
                name: "month",
                amount: 300,
                used: 127.5,
                usage_percentage: 42.5,
                included: true,
                resets_at: "2027-01-01T00:00:00Z",
              }],
            },
          });
        }
        if (url.endsWith("/spending-limits/me")) {
          return jsonResponse(200, {
            user: { exempt: false, limits: [] },
            api_keys: [],
            blocked: { api: null, vibe: null },
          });
        }
        return jsonResponse(200, { plan_name: "TEAM", payg_enabled: true, enterprise: false });
      },
    });
    expect(usage).toMatchObject({
      session: 42.5,
      weeklyHidden: true,
      sessionLabel: "API month",
      sessionQuota: { used: 127.5, limit: 300, unit: "EUR" },
      sessionResetsIn: "8d",
    });
    expect(urls.sort()).toEqual([
      "https://api.mistral.test/v1/billing/budget",
      "https://api.mistral.test/v1/billing/spending-limits/me",
      "https://api.mistral.test/v1/billing/subscription",
    ]);
  });

  it("renders Mistral PAYG-only accounts neutrally and handles limits, blocks, and partial failures", async () => {
    const now = Date.parse("2026-12-24T00:00:00.000Z");
    const paygOnly = extractMistralBillingFromPayloads(
      {
        vibe_budget: { initial_budget: 8.5, usage_percentage: 0, included: true, currency: "EUR" },
        api_budget: { initial_budget: 0, usage_percentage: 0, included: false, payg_enabled: false, currency: "EUR" },
      },
      { user: { exempt: false, limits: [] }, api_keys: [], blocked: { api: null, vibe: null } },
      { plan_name: "FREE", payg_enabled: true, vibe_payg_enabled: false, enterprise: false },
      now,
    );
    expect(paygOnly).toMatchObject({
      quotaHidden: true,
      notice: "Pay-as-you-go · no API budget or spending limit configured",
    });

    const freeNoPayg = extractMistralBillingFromPayloads(
      { api_budget: { initial_budget: 0, included: false, currency: "EUR" } },
      { user: { exempt: false, limits: [] }, api_keys: [], blocked: { api: null, vibe: null } },
      { plan_name: "FREE", payg_enabled: false },
      now,
    );
    expect(freeNoPayg).toMatchObject({
      quotaHidden: true,
      notice: "No included API allowance · enable pay-as-you-go or upgrade in the Mistral console",
    });

    // Spending limit applies when a single key entry covers API; Vibe-only limits are ignored.
    const withLimit = extractMistralBillingFromPayloads(
      { api_budget: { initial_budget: 0, included: false, currency: "EUR" } },
      {
        user: { exempt: false, limits: [{ product: "vibe", amount: 10, used: 9, currency: "EUR" }] },
        api_keys: [{
          api_key_id: "key-1",
          limits: [{ product: "api", amount: 100, used: 42.5, currency: "EUR", resets_at: "2026-12-26T00:00:00Z" }],
        }],
        blocked: { api: { reason: "spend_limit_reached" }, vibe: null },
      },
      { plan_name: "FREE", payg_enabled: true },
      now,
    );
    expect(withLimit).toMatchObject({
      session: 42.5,
      weeklyHidden: true,
      sessionLabel: "Spend cap",
      sessionQuota: { used: 42.5, limit: 100, unit: "EUR" },
      sessionResetsIn: "2d",
      warning: "API requests are currently blocked by a spending limit",
    });

    // Multiple api_keys entries must not be attributed to the active key.
    const ambiguousKeys = extractMistralBillingFromPayloads(
      { api_budget: { initial_budget: 0, included: false, currency: "EUR" } },
      {
        user: { exempt: false, limits: [] },
        api_keys: [
          { api_key_id: "k1", limits: [{ product: "api", amount: 50, used: 25, currency: "EUR" }] },
          { api_key_id: "k2", limits: [{ product: "api", amount: 50, used: 40, currency: "EUR" }] },
        ],
        blocked: { api: null, vibe: null },
      },
      { plan_name: "FREE", payg_enabled: true },
      now,
    );
    expect(ambiguousKeys?.quotaHidden).toBeTrue();

    // Documented HTTP 403 on /v1/billing/budget does not raise a warning when other endpoints succeed.
    const noSeat = await fetchMistralUsage("mistral-key", {
      endpoints,
      fetchFn: async (url) => {
        if (url.endsWith("/budget")) return jsonResponse(403, {});
        if (url.endsWith("/spending-limits/me")) return jsonResponse(200, { user: null, api_keys: [], blocked: { api: null } });
        return jsonResponse(200, { plan_name: "FREE", payg_enabled: true });
      },
    });
    expect(noSeat.warning).toBeUndefined();
    expect(noSeat.notice).toContain("Pay-as-you-go");

    // Unavailable budget (503) must not be presented as confirmed PAYG-only status.
    const budgetDown = await fetchMistralUsage("mistral-key", {
      endpoints,
      fetchFn: async (url) => {
        if (url.endsWith("/budget")) return jsonResponse(503, {});
        if (url.endsWith("/spending-limits/me")) return jsonResponse(200, { user: null, api_keys: [], blocked: { api: null } });
        return jsonResponse(200, { plan_name: "PRO", payg_enabled: true });
      },
    });
    expect(budgetDown.error).toBe("budget: HTTP 503");
    expect(budgetDown.notice).toBeUndefined();

    const partial = await fetchMistralUsage("mistral-key", {
      endpoints,
      fetchFn: async (url) => {
        if (url.endsWith("/subscription")) return jsonResponse(503, {});
        if (url.endsWith("/budget")) return jsonResponse(200, { api_budget: { initial_budget: 0, included: false } });
        return jsonResponse(200, { user: null, api_keys: [], blocked: { api: null } });
      },
    });
    expect(partial.warning).toBe("subscription unavailable (HTTP 503)");
    expect((await fetchMistralUsage("bad", { endpoints, fetchFn: async () => jsonResponse(401, {}) })).error).toBe("HTTP 401");
  });

  it("preserves OpenCode Go percentages below 1 without ratio conversion", () => {
    expect(extractOpenCodeGoUsageFromPayload({ usage: {
      rolling: { status: "ok", percent: 0.25 },
      weekly: { status: "ok", percent: 100.25 },
      monthly: { status: "ok", percent: 0 },
    } })).toMatchObject({ session: 0.25, weeklyHidden: true, monthly: 0 });
  });

  it("parses and fetches OpenCode Go three-window quota and EntitlementError", async () => {
    const now = Date.parse("2026-11-21T10:00:00.000Z");
    const payload = {
      usage: {
        rolling: { status: "ok", percent: 30, resetsAt: "2026-11-21T15:00:00.000Z" },
        weekly: { status: "rate-limited", percent: 100, resetsAt: "2026-11-23T00:00:00.000Z" },
        monthly: { status: "ok", percent: 50, resetsAt: "2026-12-01T00:00:00.000Z" },
      },
    };
    expect(extractOpenCodeGoUsageFromPayload(payload, now)).toMatchObject({
      session: 30,
      weekly: 100,
      monthly: 50,
      sessionLabel: "5-hour",
      weeklyLabel: "Weekly",
      monthlyLabel: "Monthly",
      sessionResetsIn: "5h",
      weeklyResetsIn: "1d 14h",
      monthlyResetsIn: "9d 14h",
    });

    const fetched = await fetchOpenCodeGoUsage("oc-key", {
      endpoints,
      nowMs: now,
      fetchFn: async (url, init) => {
        expect(url).toBe(endpoints.openCodeGo);
        expect(init?.headers).toMatchObject({ Authorization: "Bearer oc-key" });
        return jsonResponse(200, payload);
      },
    });
    expect(fetched).toMatchObject({ session: 30, weekly: 100, monthly: 50 });

    const notEntitled = await fetchOpenCodeGoUsage("zen-only-key", {
      endpoints,
      fetchFn: async () => jsonResponse(403, {
        type: "error",
        error: { type: "EntitlementError", message: "OpenCode Go subscription required." },
      }),
    });
    expect(notEntitled).toMatchObject({
      quotaHidden: true,
      notice: "No active OpenCode Go subscription",
    });
    expect(notEntitled.error).toBeUndefined();
    expect((await fetchOpenCodeGoUsage("bad", { endpoints, fetchFn: async () => jsonResponse(401, {}) })).error)
      .toBe("HTTP 401");
  });

  it("fetches Radius membership quota and pay-as-you-go balance via context discovery", async () => {
    const now = Date.parse("2026-12-24T00:00:00.000Z");
    const urls: string[] = [];
    const usage = await fetchRadiusUsage("radius-token", {
      endpoints,
      nowMs: now,
      fetchFn: async (url, init) => {
        urls.push(url);
        expect(init?.headers).toMatchObject({ Authorization: "Bearer radius-token" });
        if (url.endsWith("/v1/context")) {
          return jsonResponse(200, {
            ok: true,
            actor: { principal_id: "usr_1", principal_kind: "user", features: [] },
            organization: { id: "org_1", name: "Personal", role: "owner" },
            scopes: ["gateway"],
          });
        }
        if (url.endsWith("/billing")) {
          return jsonResponse(200, {
            ok: true,
            currency: "USD",
            balance: { credit_balance: 50, reserved: 2.5, available: 47.5, updated_at: null },
            current_period: { actual_charged: 12.25 },
            all_time: { actual_charged: 100 },
          });
        }
        return jsonResponse(200, {
          ok: true,
          currency: "USD",
          tiers: [{ id: "pro", label: "Pro", monthly_price: 35, monthly_allowance: 42 }],
          membership: {
            id: "mem_1",
            status: "active",
            current_period_start: "2026-12-01T00:00:00Z",
            current_period_end: "2027-01-01T00:00:00Z",
            cancel_at_period_end: false,
          },
          seats: [{ principal_id: "usr_1", tier: "pro", used: 21 }],
        });
      },
    });
    expect(urls).toEqual([
      "https://radius.test/v1/context",
      "https://radius.test/v1/organizations/org_1/billing",
      "https://radius.test/v1/organizations/org_1/billing/membership",
    ]);
    expect(usage).toMatchObject({
      session: 50,
      weeklyHidden: true,
      quotaHidden: false,
      sessionLabel: "Monthly",
      sessionQuota: { used: 21, limit: 42, unit: "USD" },
      sessionResetsIn: "8d",
      accountBalance: { amount: 47.5, unit: "USD", label: "Balance" },
      accountBalanceDetails: [
        { amount: 50, unit: "USD", label: "Credit balance" },
        { amount: 2.5, unit: "USD", label: "Reserved" },
      ],
      accountSpend: { unit: "USD", monthly: 12.25, lifetime: 100 },
    });

    const payg = extractRadiusUsageFromPayloads(
      { currency: "USD", balance: { credit_balance: 0, reserved: 0, available: 0 }, current_period: { actual_charged: 5 } },
      { currency: "USD", membership: null, seats: [], tiers: [] },
      "svc_1",
      now,
    );
    expect(payg).toMatchObject({
      quotaHidden: true,
      accountBalance: { amount: 0, unit: "USD", label: "Balance" },
      accountSpend: { unit: "USD", monthly: 5 },
      warning: "Balance exhausted; inference requests may be rejected",
    });
  });

  it("parses and fetches Xiaomi MiMo pay-as-you-go balance and regional Token Plan credits", async () => {
    const balancePayload = {
      object: "balance",
      is_available: true,
      balance_infos: [{
        currency: "USD",
        cash_balance: "10.00",
        gift_balance: "2.50",
        frozen_balance: "0.00",
        credit_limit: "0.00",
        credit_available: "0.00",
        total_available: "12.50",
      }],
    };
    expect(extractXiaomiBalanceFromPayload(balancePayload)).toMatchObject({
      quotaHidden: true,
      accountBalance: { amount: 12.5, unit: "USD", label: "Available balance" },
      accountBalanceDetails: [
        { amount: 10, unit: "USD", label: "Cash" },
        { amount: 2.5, unit: "USD", label: "Bonus" },
      ],
    });
    expect(extractXiaomiBalanceFromPayload({
      is_available: false,
      balance_infos: [{ currency: "CNY", total_available: "0.00" }],
    })?.warning).toContain("not currently available");

    const fetchedBalance = await fetchXiaomiBalance("sk-mimo", {
      endpoints,
      fetchFn: async (url, init) => {
        expect(url).toBe(endpoints.xiaomiBalance);
        expect(init?.headers).toMatchObject({ Authorization: "Bearer sk-mimo" });
        return jsonResponse(200, balancePayload);
      },
    });
    expect(fetchedBalance.accountBalance?.amount).toBe(12.5);

    const now = Date.parse("2026-10-15T12:00:00.000Z");
    const planPayload = {
      object: "token_plan",
      plan_code: "lite_monthly",
      period: { start_at: "2026-10-01 00:00:00", end_at: "2026-11-01 00:00:00" },
      quota: { total_credits: 4_100_000_000, used_credits: 1_025_000_000, remaining_credits: 3_075_000_000 },
      auto_renew: true,
    };
    expect(extractXiaomiTokenPlanFromPayload(planPayload, now)).toMatchObject({
      session: 25,
      weeklyHidden: true,
      sessionLabel: "Period",
      sessionQuota: { used: 1_025_000_000, limit: 4_100_000_000, unit: "credits" },
      sessionResetsIn: "16d 12h",
    });

    const urls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      urls.push(url);
      return jsonResponse(200, planPayload);
    };
    await fetchXiaomiTokenPlanUsage("tp-cn", "xiaomi-token-plan-cn", { endpoints, fetchFn, nowMs: now });
    await fetchXiaomiTokenPlanUsage("tp-ams", "xiaomi-token-plan-ams", { endpoints, fetchFn, nowMs: now });
    await fetchXiaomiTokenPlanUsage("tp-sgp", "xiaomi-token-plan-sgp", { endpoints, fetchFn, nowMs: now });
    expect(urls).toEqual([
      endpoints.xiaomiTokenPlanCn,
      endpoints.xiaomiTokenPlanAms,
      endpoints.xiaomiTokenPlanSgp,
    ]);
  });

  it("cancels requests through an external signal", async () => {
    const controller = new AbortController();
    const fetchFn: FetchLike = async (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    });
    const pending = fetchCodexUsage("token", { fetchFn, signal: controller.signal, timeoutMs: 0 });
    controller.abort();
    expect((await pending).error).toBe("request cancelled");
  });
});

describe("all-provider orchestration", () => {
  it("hides the expected Moonshot regional failure for Pi's shared environment key", async () => {
    const fetchFn: FetchLike = async (url) => url === endpoints.moonshotBalance
      ? jsonResponse(200, { data: { available_balance: 12, voucher_balance: 2, cash_balance: 10 } })
      : jsonResponse(401, {});
    const usage = await fetchAllUsages(
      { moonshot: "shared", "moonshot-cn": "shared" },
      { endpoints, fetchFn },
    );
    expect(usage.moonshot?.accountBalance?.amount).toBe(12);
    expect(usage["moonshot-cn"]).toBeNull();
  });

  it("fetches configured providers and leaves missing providers hidden", async () => {
    const fetchFn: FetchLike = async (url) => {
      if (url.includes("chatgpt.com")) {
        return jsonResponse(200, { rate_limit: {
          primary_window: { used_percent: 11 },
          secondary_window: { used_percent: 22 },
        } });
      }
      if (url.includes("anthropic")) {
        return jsonResponse(200, { five_hour: { utilization: 33 }, seven_day: { utilization: 44 } });
      }
      return jsonResponse(200, { data: { limits: [
        { type: "TOKENS_LIMIT", unit: 3, percentage: 55 },
        { type: "TOKENS_LIMIT", unit: 6, percentage: 66 },
      ] } });
    };

    const usage = await fetchAllUsages(
      { codex: "a", claude: "b", "zai-cn": "c" },
      { endpoints, fetchFn, cacheFile: tempFile("all-cache.json") },
    );
    expect(usage.codex).toMatchObject({ session: 11, weekly: 22 });
    expect(usage.claude).toMatchObject({ session: 33, weekly: 44 });
    expect(usage.zai).toBeNull();
    expect(usage["zai-cn"]).toMatchObject({ session: 55, weekly: 66 });
  });
});
