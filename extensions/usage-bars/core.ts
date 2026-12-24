import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export type ProviderKey =
  | "codex"
  | "claude"
  | "zai"
  | "zai-cn"
  | "kimi"
  | "minimax"
  | "minimax-cn"
  | "openrouter"
  | "deepseek"
  | "moonshot"
  | "moonshot-cn"
  | "baseten"
  | "vercel"
  | "fireworks"
  | "xai"
  | "mistral"
  | "opencode-go"
  | "radius"
  | "xiaomi"
  | "xiaomi-token-plan-cn"
  | "xiaomi-token-plan-ams"
  | "xiaomi-token-plan-sgp";
export type PiProviderId =
  | "openai-codex"
  | "anthropic"
  | "zai"
  | "zai-coding-cn"
  | "kimi-coding"
  | "minimax"
  | "minimax-cn"
  | "openrouter"
  | "deepseek"
  | "moonshotai"
  | "moonshotai-cn"
  | "baseten"
  | "vercel-ai-gateway"
  | "fireworks"
  | "pi-usage-bars-xai-management"
  | "mistral"
  | "opencode-go"
  | "radius"
  | "xiaomi"
  | "xiaomi-token-plan-cn"
  | "xiaomi-token-plan-ams"
  | "xiaomi-token-plan-sgp";

export interface AccountBalance {
  amount: number;
  unit: string;
  label: string;
}

export interface AccountSpend {
  unit: string;
  daily?: number;
  weekly?: number;
  monthly?: number;
  lifetime?: number;
}

// Used and allowed amounts behind a quota bar. A three-letter unit is an ISO
// currency code; no unit means a count the provider does not label.
export interface AccountQuota {
  used: number;
  limit: number;
  unit?: string;
}

export interface UsageData {
  session: number;
  weekly: number;
  monthly?: number;
  sessionQuota?: AccountQuota;
  weeklyQuota?: AccountQuota;
  monthlyQuota?: AccountQuota;
  quotaHidden?: boolean;
  accountBalance?: AccountBalance;
  accountBalanceDetails?: AccountBalance[];
  accountUsage?: AccountBalance;
  accountSpend?: AccountSpend;
  sessionResetsIn?: string;
  weeklyResetsIn?: string;
  monthlyResetsIn?: string;
  sessionResetsAt?: string;
  weeklyResetsAt?: string;
  monthlyResetsAt?: string;
  extraSpend?: number;
  extraLimit?: number;
  sessionLabel?: string;
  weeklyLabel?: string;
  monthlyLabel?: string;
  sessionHidden?: boolean;
  weeklyHidden?: boolean;
  notice?: string;
  warning?: string;
  stale?: boolean;
  fetchedAt?: number;
  error?: string;
}

export type UsageByProvider = Record<ProviderKey, UsageData | null>;
export type UsageTokens = Partial<Record<ProviderKey, string>>;

export interface UsageEndpoints {
  zai: string;
  zaiCn: string;
  kimi: string;
  minimax: string;
  minimaxLegacy: string;
  minimaxCn: string;
  minimaxCnLegacy: string;
  openRouterCredits: string;
  openRouterKey: string;
  deepSeekBalance: string;
  moonshotBalance: string;
  moonshotCnBalance: string;
  basetenUsage: string;
  vercelCredits: string;
  fireworksApi: string;
  fireworksAccountId?: string;
  xaiManagementApi: string;
  mistralApi: string;
  openCodeGo: string;
  radiusApi: string;
  xiaomiBalance: string;
  xiaomiTokenPlanCn: string;
  xiaomiTokenPlanAms: string;
  xiaomiTokenPlanSgp: string;
}

export interface HeadersLike {
  get(name: string): string | null;
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers?: HeadersLike;
  json(): Promise<unknown>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<FetchResponseLike>;

export interface RequestConfig {
  fetchFn?: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface FetchConfig extends RequestConfig {
  endpoints?: UsageEndpoints;
  env?: NodeJS.ProcessEnv;
}

export interface FetchAllUsagesConfig extends FetchConfig {
  cacheFile?: string;
  nowMs?: number;
}

export interface ClaudeUsageFetchConfig extends RequestConfig {
  cacheFile?: string;
  nowMs?: number;
}

export interface BasetenUsageFetchConfig extends FetchConfig {
  nowMs?: number;
}

export interface FireworksUsageFetchConfig extends FetchConfig {
  nowMs?: number;
}

interface JsonRequestSuccess {
  ok: true;
  data: unknown;
  status: number;
  headers?: HeadersLike;
}

interface JsonRequestError {
  ok: false;
  error: string;
  status: number | null;
  headers?: HeadersLike;
  data?: unknown;
}

type JsonRequestResult = JsonRequestSuccess | JsonRequestError;

interface ClaudeUsageAttemptResult {
  usage: UsageData;
  status: number | null;
  retryAfterMs: number | null;
}

interface ClaudeUsageCacheState {
  lastSuccess?: UsageData;
  lastSuccessAt?: number;
  cooldownUntil?: number;
  consecutive429s?: number;
  lastError?: string;
}

interface UsageBarsCacheFile {
  version: 1;
  claude?: ClaudeUsageCacheState;
}

const DEFAULT_FETCH_TIMEOUT_MS = 12_000;
const CLAUDE_SHARED_FRESH_TTL_MS = 2 * 60 * 1000;
const CLAUDE_BASE_BACKOFF_MS = 2 * 60 * 1000;
const CLAUDE_MAX_BACKOFF_MS = 30 * 60 * 1000;
const CLAUDE_LOCK_WAIT_MS = 4_000;
const CLAUDE_LOCK_POLL_MS = 125;
const CLAUDE_LOCK_STALE_MS = 20_000;

export const DEFAULT_USAGE_CACHE_FILE = path.join(os.tmpdir(), "pi", "usage-bars-cache.json");
export const DEFAULT_ZAI_USAGE_ENDPOINT = "https://api.z.ai/api/monitor/usage/quota/limit";
export const DEFAULT_ZAI_CN_USAGE_ENDPOINT = "https://open.bigmodel.cn/api/monitor/usage/quota/limit";
export const DEFAULT_KIMI_USAGE_ENDPOINT = "https://api.kimi.com/coding/v1/usages";
export const DEFAULT_MINIMAX_USAGE_ENDPOINT = "https://api.minimax.io/v1/token_plan/remains";
export const DEFAULT_MINIMAX_LEGACY_USAGE_ENDPOINT = "https://api.minimax.io/v1/api/openplatform/coding_plan/remains";
export const DEFAULT_MINIMAX_CN_USAGE_ENDPOINT = "https://api.minimaxi.com/v1/token_plan/remains";
export const DEFAULT_MINIMAX_CN_LEGACY_USAGE_ENDPOINT = "https://api.minimaxi.com/v1/api/openplatform/coding_plan/remains";
export const DEFAULT_OPENROUTER_CREDITS_ENDPOINT = "https://openrouter.ai/api/v1/credits";
export const DEFAULT_OPENROUTER_KEY_ENDPOINT = "https://openrouter.ai/api/v1/key";
export const DEFAULT_DEEPSEEK_BALANCE_ENDPOINT = "https://api.deepseek.com/user/balance";
export const DEFAULT_MOONSHOT_BALANCE_ENDPOINT = "https://api.moonshot.ai/v1/users/me/balance";
export const DEFAULT_MOONSHOT_CN_BALANCE_ENDPOINT = "https://api.moonshot.cn/v1/users/me/balance";
export const DEFAULT_BASETEN_USAGE_ENDPOINT = "https://api.baseten.co/v1/billing/usage_summary";
export const DEFAULT_VERCEL_CREDITS_ENDPOINT = "https://ai-gateway.vercel.sh/v1/credits";
export const DEFAULT_FIREWORKS_API_ENDPOINT = "https://api.fireworks.ai/v1";
export const DEFAULT_XAI_MANAGEMENT_API_ENDPOINT = "https://management-api.x.ai";
export const DEFAULT_MISTRAL_API_ENDPOINT = "https://api.mistral.ai";
export const DEFAULT_OPENCODE_GO_USAGE_ENDPOINT = "https://opencode.ai/inference/go/v1/usage";
export const DEFAULT_RADIUS_API_ENDPOINT = "https://radius.pi.dev";
export const DEFAULT_XIAOMI_BALANCE_ENDPOINT = "https://api.xiaomimimo.com/v1/platform/balance";
export const DEFAULT_XIAOMI_TOKEN_PLAN_CN_USAGE_ENDPOINT = "https://token-plan-cn.xiaomimimo.com/v1/platform/token_plan";
export const DEFAULT_XIAOMI_TOKEN_PLAN_AMS_USAGE_ENDPOINT = "https://token-plan-ams.xiaomimimo.com/v1/platform/token_plan";
export const DEFAULT_XIAOMI_TOKEN_PLAN_SGP_USAGE_ENDPOINT = "https://token-plan-sgp.xiaomimimo.com/v1/platform/token_plan";
export const XAI_MANAGEMENT_PROVIDER_ID = "pi-usage-bars-xai-management";

export function resolveUsageEndpoints(env: NodeJS.ProcessEnv = process.env): UsageEndpoints {
  const configured = (value: string | undefined, fallback: string) => {
    const trimmed = value?.trim();
    return trimmed || fallback;
  };

  return {
    zai: configured(env.PI_ZAI_USAGE_ENDPOINT, DEFAULT_ZAI_USAGE_ENDPOINT),
    zaiCn: configured(env.PI_ZAI_CODING_CN_USAGE_ENDPOINT, DEFAULT_ZAI_CN_USAGE_ENDPOINT),
    kimi: configured(env.PI_KIMI_USAGE_ENDPOINT, DEFAULT_KIMI_USAGE_ENDPOINT),
    minimax: configured(env.PI_MINIMAX_USAGE_ENDPOINT, DEFAULT_MINIMAX_USAGE_ENDPOINT),
    minimaxLegacy: configured(env.PI_MINIMAX_LEGACY_USAGE_ENDPOINT, DEFAULT_MINIMAX_LEGACY_USAGE_ENDPOINT),
    minimaxCn: configured(env.PI_MINIMAX_CN_USAGE_ENDPOINT, DEFAULT_MINIMAX_CN_USAGE_ENDPOINT),
    minimaxCnLegacy: configured(env.PI_MINIMAX_CN_LEGACY_USAGE_ENDPOINT, DEFAULT_MINIMAX_CN_LEGACY_USAGE_ENDPOINT),
    openRouterCredits: configured(env.PI_OPENROUTER_CREDITS_ENDPOINT, DEFAULT_OPENROUTER_CREDITS_ENDPOINT),
    openRouterKey: configured(env.PI_OPENROUTER_KEY_ENDPOINT, DEFAULT_OPENROUTER_KEY_ENDPOINT),
    deepSeekBalance: configured(env.PI_DEEPSEEK_BALANCE_ENDPOINT, DEFAULT_DEEPSEEK_BALANCE_ENDPOINT),
    moonshotBalance: configured(env.PI_MOONSHOT_BALANCE_ENDPOINT, DEFAULT_MOONSHOT_BALANCE_ENDPOINT),
    moonshotCnBalance: configured(env.PI_MOONSHOT_CN_BALANCE_ENDPOINT, DEFAULT_MOONSHOT_CN_BALANCE_ENDPOINT),
    basetenUsage: configured(env.PI_BASETEN_USAGE_ENDPOINT, DEFAULT_BASETEN_USAGE_ENDPOINT),
    vercelCredits: configured(env.PI_VERCEL_AI_GATEWAY_CREDITS_ENDPOINT, DEFAULT_VERCEL_CREDITS_ENDPOINT),
    fireworksApi: configured(env.PI_FIREWORKS_API_ENDPOINT, DEFAULT_FIREWORKS_API_ENDPOINT),
    fireworksAccountId: env.PI_FIREWORKS_ACCOUNT_ID?.trim() || undefined,
    xaiManagementApi: configured(env.PI_XAI_MANAGEMENT_API_ENDPOINT, DEFAULT_XAI_MANAGEMENT_API_ENDPOINT),
    mistralApi: configured(env.PI_MISTRAL_API_ENDPOINT, DEFAULT_MISTRAL_API_ENDPOINT),
    openCodeGo: configured(env.PI_OPENCODE_GO_USAGE_ENDPOINT, DEFAULT_OPENCODE_GO_USAGE_ENDPOINT),
    // Fixed to the first-party Radius origin so OAuth credentials bound to one
    // gateway are never redirected to another origin via environment variables.
    radiusApi: DEFAULT_RADIUS_API_ENDPOINT,
    xiaomiBalance: configured(env.PI_XIAOMI_BALANCE_ENDPOINT, DEFAULT_XIAOMI_BALANCE_ENDPOINT),
    xiaomiTokenPlanCn: configured(env.PI_XIAOMI_TOKEN_PLAN_CN_USAGE_ENDPOINT, DEFAULT_XIAOMI_TOKEN_PLAN_CN_USAGE_ENDPOINT),
    xiaomiTokenPlanAms: configured(env.PI_XIAOMI_TOKEN_PLAN_AMS_USAGE_ENDPOINT, DEFAULT_XIAOMI_TOKEN_PLAN_AMS_USAGE_ENDPOINT),
    xiaomiTokenPlanSgp: configured(env.PI_XIAOMI_TOKEN_PLAN_SGP_USAGE_ENDPOINT, DEFAULT_XIAOMI_TOKEN_PLAN_SGP_USAGE_ENDPOINT),
  };
}

function toErrorMessage(error: unknown, externalSignal?: AbortSignal): string {
  if (error instanceof Error) {
    if (error.name === "AbortError") {
      return externalSignal?.aborted ? "request cancelled" : "request timeout";
    }
    return error.message || String(error);
  }
  return String(error);
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

function normalizeUsagePair(session: number, weekly: number): { session: number; weekly: number } {
  const clean = (value: number) => Number.isFinite(value) ? Number(value.toFixed(2)) : 0;
  return { session: clean(session), weekly: clean(weekly) };
}

function getHeader(headers: HeadersLike | undefined, name: string): string | null {
  if (!headers) return null;
  try {
    return headers.get(name);
  } catch {
    return null;
  }
}

function combineSignals(timeoutSignal: AbortSignal | undefined, externalSignal: AbortSignal | undefined): AbortSignal | undefined {
  if (timeoutSignal && externalSignal) return AbortSignal.any([timeoutSignal, externalSignal]);
  return timeoutSignal ?? externalSignal;
}

async function requestJson(
  url: string,
  init: RequestInit,
  config: RequestConfig & { parseErrorBody?: boolean } = {},
): Promise<JsonRequestResult> {
  const fetchFn = config.fetchFn ?? (fetch as unknown as FetchLike);
  const timeoutMs = config.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const timeoutController = timeoutMs > 0 ? new AbortController() : undefined;
  const timeout = timeoutController
    ? setTimeout(() => timeoutController.abort(), timeoutMs)
    : undefined;
  const signal = combineSignals(timeoutController?.signal, config.signal);

  try {
    if (config.signal?.aborted) {
      return { ok: false, error: "request cancelled", status: null };
    }

    const response = await fetchFn(url, { ...init, signal });
    if (!response.ok) {
      let data: unknown;
      if (config.parseErrorBody) {
        try {
          data = await response.json();
        } catch {
          // Ignore non-JSON error bodies.
        }
      }
      return { ok: false, error: `HTTP ${response.status}`, status: response.status, headers: response.headers, data };
    }

    try {
      return { ok: true, data: await response.json(), status: response.status, headers: response.headers };
    } catch {
      return { ok: false, error: "invalid JSON response", status: response.status, headers: response.headers };
    }
  } catch (error) {
    return { ok: false, error: toErrorMessage(error, config.signal), status: null };
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "now";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0 && hours > 0) return `${days}d ${hours}h`;
  if (days > 0) return `${days}d`;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return "<1m";
}

export function formatResetsAt(isoDate: string, nowMs = Date.now()): string {
  const resetTime = new Date(isoDate).getTime();
  if (!Number.isFinite(resetTime)) return "";
  return formatDuration(Math.max(0, resetTime - nowMs) / 1000);
}

export function parseRetryAfterMs(value: string | null | undefined, nowMs = Date.now()): number | null {
  if (!value) return null;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric >= 0) return numeric * 1000;
  const dateMs = new Date(value).getTime();
  return Number.isFinite(dateMs) ? Math.max(0, dateMs - nowMs) : null;
}

function readUsageCache(cacheFile = DEFAULT_USAGE_CACHE_FILE): UsageBarsCacheFile {
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile, "utf-8"));
    if (parsed?.version === 1 && typeof parsed === "object") return parsed as UsageBarsCacheFile;
  } catch {
    // Invalid or missing caches are treated as empty.
  }
  return { version: 1 };
}

function writeUsageCache(cache: UsageBarsCacheFile, cacheFile = DEFAULT_USAGE_CACHE_FILE): boolean {
  try {
    const directory = path.dirname(cacheFile);
    if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporaryPath = `${cacheFile}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(temporaryPath, JSON.stringify(cache, null, 2), { mode: 0o600 });
    fs.renameSync(temporaryPath, cacheFile);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}

function ensureParentDir(filePath: string): void {
  const directory = path.dirname(filePath);
  if (!fs.existsSync(directory)) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
}

function safeUnlink(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup races.
  }
}

async function acquireFileLock(lockFile: string, signal?: AbortSignal): Promise<(() => void) | null> {
  ensureParentDir(lockFile);
  const startedAt = Date.now();

  while (Date.now() - startedAt <= CLAUDE_LOCK_WAIT_MS) {
    if (signal?.aborted) return null;
    try {
      const fd = fs.openSync(lockFile, "wx", 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
      fs.closeSync(fd);
      return () => safeUnlink(lockFile);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException)?.code !== "EEXIST") return null;
      try {
        const stat = fs.statSync(lockFile);
        if (Date.now() - stat.mtimeMs >= CLAUDE_LOCK_STALE_MS) {
          safeUnlink(lockFile);
          continue;
        }
      } catch {
        continue;
      }
      try {
        await sleep(CLAUDE_LOCK_POLL_MS, signal);
      } catch {
        return null;
      }
    }
  }

  return null;
}

export function readPercentCandidate(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value >= 0 && value <= 1) return Number.isInteger(value) ? value : value * 100;
  return value >= 0 && value <= 100 ? value : null;
}

export function readLimitPercent(limit: unknown): number | null {
  const value = asObject(limit);
  const direct = [
    value?.percentage,
    value?.utilization,
    value?.used_percent,
    value?.usedPercent,
    value?.usagePercent,
    value?.usage_percent,
  ].map(readPercentCandidate).find((candidate) => candidate !== null);
  if (direct !== undefined) return direct;

  const current = typeof value?.currentValue === "number" ? value.currentValue : null;
  const remaining = typeof value?.remaining === "number" ? value.remaining : null;
  if (current !== null && remaining !== null && current + remaining > 0) {
    return (current / (current + remaining)) * 100;
  }
  return null;
}

export function extractUsageFromPayload(payload: unknown): { session: number; weekly: number } | null {
  const data = payload as any;
  const limitArrays = [data?.data?.limits, data?.limits, data?.quota?.limits, data?.data?.quota?.limits];
  const limits = limitArrays.find(Array.isArray) as unknown[] | undefined;

  if (limits) {
    const byType = (types: string[]) => limits.find((entry) => {
      const type = String((entry as any)?.type || "").toUpperCase();
      return types.includes(type);
    });
    const session = readLimitPercent(byType(["TIME_LIMIT", "SESSION_LIMIT", "REQUEST_LIMIT", "RPM_LIMIT", "RPD_LIMIT"]));
    const weekly = readLimitPercent(byType(["TOKENS_LIMIT", "TOKEN_LIMIT", "WEEK_LIMIT", "WEEKLY_LIMIT", "TPM_LIMIT", "DAILY_LIMIT"]));
    if (session !== null && weekly !== null) return normalizeUsagePair(session, weekly);
  }

  const sessionCandidates = [
    data?.session,
    data?.sessionPercent,
    data?.session_percent,
    data?.five_hour?.utilization,
    data?.rate_limit?.primary_window?.used_percent,
    data?.limits?.session?.utilization,
    data?.usage?.session,
    data?.data?.session,
    data?.data?.sessionPercent,
    data?.data?.session_percent,
    data?.data?.usage?.session,
    data?.quota?.session?.percentage,
    data?.data?.quota?.session?.percentage,
  ];
  const weeklyCandidates = [
    data?.weekly,
    data?.weeklyPercent,
    data?.weekly_percent,
    data?.seven_day?.utilization,
    data?.rate_limit?.secondary_window?.used_percent,
    data?.limits?.weekly?.utilization,
    data?.usage?.weekly,
    data?.data?.weekly,
    data?.data?.weeklyPercent,
    data?.data?.weekly_percent,
    data?.data?.usage?.weekly,
    data?.quota?.weekly?.percentage,
    data?.data?.quota?.weekly?.percentage,
    data?.quota?.daily?.percentage,
    data?.data?.quota?.daily?.percentage,
  ];

  const session = sessionCandidates.map(readPercentCandidate).find((candidate) => candidate !== null);
  const weekly = weeklyCandidates.map(readPercentCandidate).find((candidate) => candidate !== null);
  return session === undefined || weekly === undefined ? null : normalizeUsagePair(session, weekly);
}

function hydrateUsageResets(usage: UsageData, nowMs = Date.now()): UsageData {
  return {
    ...usage,
    sessionResetsIn: usage.sessionResetsAt ? formatResetsAt(usage.sessionResetsAt, nowMs) : usage.sessionResetsIn,
    weeklyResetsIn: usage.weeklyResetsAt ? formatResetsAt(usage.weeklyResetsAt, nowMs) : usage.weeklyResetsIn,
    monthlyResetsIn: usage.monthlyResetsAt ? formatResetsAt(usage.monthlyResetsAt, nowMs) : usage.monthlyResetsIn,
  };
}

function snapshotUsage(usage: UsageData, nowMs = Date.now()): UsageData {
  return {
    session: usage.session,
    weekly: usage.weekly,
    monthly: usage.monthly,
    sessionQuota: usage.sessionQuota,
    weeklyQuota: usage.weeklyQuota,
    monthlyQuota: usage.monthlyQuota,
    quotaHidden: usage.quotaHidden,
    accountBalance: usage.accountBalance,
    accountBalanceDetails: usage.accountBalanceDetails,
    accountUsage: usage.accountUsage,
    accountSpend: usage.accountSpend,
    sessionResetsAt: usage.sessionResetsAt,
    weeklyResetsAt: usage.weeklyResetsAt,
    monthlyResetsAt: usage.monthlyResetsAt,
    sessionResetsIn: usage.sessionResetsIn,
    weeklyResetsIn: usage.weeklyResetsIn,
    monthlyResetsIn: usage.monthlyResetsIn,
    extraSpend: usage.extraSpend,
    extraLimit: usage.extraLimit,
    sessionLabel: usage.sessionLabel,
    weeklyLabel: usage.weeklyLabel,
    monthlyLabel: usage.monthlyLabel,
    sessionHidden: usage.sessionHidden,
    weeklyHidden: usage.weeklyHidden,
    notice: usage.notice,
    fetchedAt: usage.fetchedAt ?? nowMs,
  };
}

function staleCachedUsage(cached: UsageData, warning: string, nowMs = Date.now()): UsageData {
  return { ...hydrateUsageResets(snapshotUsage(cached, nowMs), nowMs), stale: true, warning };
}

function readClaudeCacheState(cacheFile = DEFAULT_USAGE_CACHE_FILE): ClaudeUsageCacheState {
  return readUsageCache(cacheFile).claude ?? {};
}

function writeClaudeCacheState(state: ClaudeUsageCacheState, cacheFile = DEFAULT_USAGE_CACHE_FILE): boolean {
  const cache = readUsageCache(cacheFile);
  cache.claude = state;
  return writeUsageCache(cache, cacheFile);
}

function clearClaudeCooldown(state: ClaudeUsageCacheState): ClaudeUsageCacheState {
  return { ...state, cooldownUntil: undefined, consecutive429s: 0, lastError: undefined };
}

function computeClaudeBackoffMs(state: ClaudeUsageCacheState, retryAfterMs: number | null): number {
  if (retryAfterMs !== null && retryAfterMs > 0) {
    return Math.min(CLAUDE_MAX_BACKOFF_MS, Math.max(CLAUDE_BASE_BACKOFF_MS, retryAfterMs));
  }
  const count = Math.max(1, state.consecutive429s ?? 0);
  return Math.min(CLAUDE_MAX_BACKOFF_MS, CLAUDE_BASE_BACKOFF_MS * 2 ** Math.max(0, count - 1));
}

function cooldownMessage(untilMs: number, nowMs = Date.now()): string {
  return `rate limited; retry in ${formatDuration(Math.max(0, untilMs - nowMs) / 1000)}`;
}

function readClaudeCacheOutcome(cacheFile = DEFAULT_USAGE_CACHE_FILE, nowMs = Date.now()): UsageData | null {
  const state = readClaudeCacheState(cacheFile);
  if (state.cooldownUntil && state.cooldownUntil > nowMs) {
    const warning = cooldownMessage(state.cooldownUntil, nowMs);
    return state.lastSuccess
      ? staleCachedUsage(state.lastSuccess, warning, nowMs)
      : { session: 0, weekly: 0, error: warning };
  }
  if (state.lastSuccess && state.lastSuccessAt && nowMs - state.lastSuccessAt <= CLAUDE_SHARED_FRESH_TTL_MS) {
    return hydrateUsageResets(snapshotUsage(state.lastSuccess, state.lastSuccessAt), nowMs);
  }
  return null;
}

export function parseCodexRateLimit(data: any): UsageData {
  const rateLimit = data?.rate_limit ?? data?.rate_limits;
  const primary = rateLimit?.primary_window ?? rateLimit?.primary ?? rateLimit?.five_hour;
  const secondary = rateLimit?.secondary_window ?? rateLimit?.secondary ?? rateLimit?.weekly;

  let sessionWindow: any = null;
  let weeklyWindow: any = null;
  for (const [position, window] of [["primary", primary], ["secondary", secondary]] as const) {
    if (!window || typeof window !== "object") continue;
    const duration = window.limit_window_seconds;
    if (typeof duration === "number" && Number.isFinite(duration)) {
      // Some Codex accounts return their seven-day quota as primary_window
      // and omit secondary_window, so position alone does not identify it.
      if (duration >= 2 * 24 * 60 * 60) weeklyWindow ??= window;
      else sessionWindow ??= window;
    } else if (position === "primary") {
      sessionWindow ??= window;
    } else {
      weeklyWindow ??= window;
    }
  }

  const reset = (window: any) =>
    typeof window?.reset_after_seconds === "number" ? formatDuration(window.reset_after_seconds) : undefined;

  return {
    session: readPercentCandidate(sessionWindow?.used_percent) ?? 0,
    weekly: readPercentCandidate(weeklyWindow?.used_percent) ?? 0,
    ...(!sessionWindow ? { sessionHidden: true } : {}),
    ...(!weeklyWindow ? { weeklyHidden: true } : {}),
    sessionResetsIn: reset(sessionWindow),
    weeklyResetsIn: reset(weeklyWindow),
  };
}

export async function fetchCodexUsage(token: string, config: RequestConfig = {}): Promise<UsageData> {
  const result = await requestJson(
    "https://chatgpt.com/backend-api/wham/usage",
    { headers: { Authorization: `Bearer ${token}` } },
    config,
  );
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };
  return parseCodexRateLimit(result.data);
}

async function fetchClaudeUsageAttempt(
  token: string,
  config: RequestConfig = {},
  nowMs = Date.now(),
): Promise<ClaudeUsageAttemptResult> {
  const result = await requestJson(
    "https://api.anthropic.com/api/oauth/usage",
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "anthropic-beta": "oauth-2025-04-20",
      },
    },
    config,
  );
  const retryAfterMs = parseRetryAfterMs(getHeader(result.headers, "retry-after"), nowMs);
  if (!result.ok) {
    return { usage: { session: 0, weekly: 0, error: result.error }, status: result.status, retryAfterMs };
  }

  const data = result.data as any;
  const usage: UsageData = hydrateUsageResets({
    session: readPercentCandidate(data?.five_hour?.utilization) ?? 0,
    weekly: readPercentCandidate(data?.seven_day?.utilization) ?? 0,
    sessionResetsAt: typeof data?.five_hour?.resets_at === "string" ? data.five_hour.resets_at : undefined,
    weeklyResetsAt: typeof data?.seven_day?.resets_at === "string" ? data.seven_day.resets_at : undefined,
    fetchedAt: nowMs,
  }, nowMs);

  if (data?.extra_usage?.is_enabled) {
    usage.extraSpend = typeof data.extra_usage.used_credits === "number" ? data.extra_usage.used_credits : undefined;
    usage.extraLimit = typeof data.extra_usage.monthly_limit === "number" ? data.extra_usage.monthly_limit : undefined;
  }
  return { usage, status: result.status, retryAfterMs };
}

export async function fetchClaudeUsage(token: string, config: RequestConfig = {}): Promise<UsageData> {
  return (await fetchClaudeUsageAttempt(token, config)).usage;
}

export async function fetchClaudeUsageWithFallback(
  token: string,
  config: ClaudeUsageFetchConfig = {},
): Promise<UsageData> {
  const cacheFile = config.cacheFile ?? DEFAULT_USAGE_CACHE_FILE;
  const nowMs = config.nowMs ?? Date.now();
  const cachedOutcome = readClaudeCacheOutcome(cacheFile, nowMs);
  if (cachedOutcome) return cachedOutcome;
  if (config.signal?.aborted) return { session: 0, weekly: 0, error: "request cancelled" };

  const lockFile = `${cacheFile}.claude.lock`;
  const releaseLock = await acquireFileLock(lockFile, config.signal);
  if (!releaseLock) {
    const waitedOutcome = readClaudeCacheOutcome(cacheFile, nowMs);
    if (waitedOutcome) return waitedOutcome;
    if (config.signal?.aborted) return { session: 0, weekly: 0, error: "request cancelled" };
  }

  try {
    const lockOutcome = readClaudeCacheOutcome(cacheFile, nowMs);
    if (lockOutcome) return lockOutcome;

    let state = readClaudeCacheState(cacheFile);
    const attempt = await fetchClaudeUsageAttempt(token, config, nowMs);
    if (!attempt.usage.error) {
      state = clearClaudeCooldown(state);
      state.lastSuccess = snapshotUsage(attempt.usage, nowMs);
      state.lastSuccessAt = nowMs;
      writeClaudeCacheState(state, cacheFile);
      return attempt.usage;
    }

    if (attempt.status === 429) {
      const consecutive429s = Math.max(1, (state.consecutive429s ?? 0) + 1);
      const cooldownUntil = nowMs + computeClaudeBackoffMs({ ...state, consecutive429s }, attempt.retryAfterMs);
      state = { ...state, cooldownUntil, consecutive429s, lastError: attempt.usage.error };
      writeClaudeCacheState(state, cacheFile);
      return state.lastSuccess
        ? staleCachedUsage(state.lastSuccess, cooldownMessage(cooldownUntil, nowMs), nowMs)
        : { session: 0, weekly: 0, error: `${attempt.usage.error}; ${cooldownMessage(cooldownUntil, nowMs)}` };
    }

    return attempt.usage;
  } finally {
    releaseLock?.();
  }
}

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function usedPercentFromCounts(
  value: Record<string, unknown> | null | undefined,
  options: { remainingPercent?: string; used?: string; total?: string; remaining?: string } = {},
): number | null {
  if (!value) return null;
  const remainingPercent = readNumber(value[options.remainingPercent ?? "remaining_percent"]);
  if (remainingPercent !== null) return Math.max(0, Math.min(100, 100 - remainingPercent));

  const total = readNumber(value[options.total ?? "limit"]);
  const used = readNumber(value[options.used ?? "used"]);
  const remaining = readNumber(value[options.remaining ?? "remaining"]);
  if (total === null || total <= 0) return null;
  if (used !== null) return Math.max(0, Math.min(100, used / total * 100));
  if (remaining !== null) return Math.max(0, Math.min(100, (total - remaining) / total * 100));
  return null;
}

function quotaFromCounts(
  value: Record<string, unknown> | null | undefined,
  options: { used?: string; total?: string; remaining?: string } = {},
): AccountQuota | undefined {
  if (!value) return undefined;
  const total = readNumber(value[options.total ?? "limit"]);
  if (total === null || total <= 0) return undefined;
  const used = readNumber(value[options.used ?? "used"]);
  const remaining = readNumber(value[options.remaining ?? "remaining"]);
  const amount = used ?? (remaining === null ? null : total - remaining);
  return amount === null ? undefined : { used: Math.max(0, amount), limit: total };
}

function normalizeIsoDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const normalized = value.trim().replace(/(\.\d{3})\d+(?=Z|[+-]\d\d:\d\d$)/, "$1");
  return Number.isFinite(new Date(normalized).getTime()) ? normalized : undefined;
}

function isoFromEpoch(value: unknown): string | undefined {
  const raw = readNumber(value);
  if (raw === null || raw <= 0) return undefined;
  const milliseconds = raw > 1_000_000_000_000 ? raw : raw * 1000;
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function resetFromRemains(value: unknown, nowMs: number): string | undefined {
  const raw = readNumber(value);
  if (raw === null || raw <= 0) return undefined;
  const milliseconds = raw > 1_000_000 ? raw : raw * 1000;
  return new Date(nowMs + milliseconds).toISOString();
}

function readKimiUsedRatio(value: unknown): number | null {
  const ratio = readNumber(value);
  if (ratio === null || ratio < 0 || ratio > 1) return null;
  return Number((ratio * 100).toFixed(2));
}

export function extractKimiUsageFromPayload(payload: unknown, nowMs = Date.now()): UsageData | null {
  const root = asObject(payload);
  if (!root) return null;
  // Current Kimi Coding API shape: `usages` is an object keyed by limit name
  // (limit_5h, limit_month_total, limit_month_code) with `used_ratio` (0..1)
  // and `reset_time` fields, alongside the legacy `limits` array.
  const usagesObject = Array.isArray(root.usages) ? null : asObject(root.usages);
  if (usagesObject) {
    const fiveHour = asObject(usagesObject.limit_5h ?? usagesObject.limit5h);
    const monthly = asObject(usagesObject.limit_month_total) ?? asObject(usagesObject.limit_month_code);
    const sessionPercent = readKimiUsedRatio(fiveHour?.used_ratio ?? fiveHour?.usedRatio);
    const monthlyPercent = readKimiUsedRatio(monthly?.used_ratio ?? monthly?.usedRatio);
    if (sessionPercent !== null && monthlyPercent !== null) {
      return hydrateUsageResets({
        ...normalizeUsagePair(sessionPercent, 0),
        monthly: monthlyPercent,
        sessionLabel: "5-hour",
        monthlyLabel: "Monthly",
        weeklyHidden: true,
        sessionResetsAt: normalizeIsoDate(fiveHour?.reset_time ?? fiveHour?.resetTime),
        monthlyResetsAt: normalizeIsoDate(monthly?.reset_time ?? monthly?.resetTime),
      }, nowMs);
    }
  }
  const webUsages = Array.isArray(root.usages) ? root.usages : undefined;
  const codingUsage = webUsages?.map(asObject).find((entry) =>
    String(entry?.scope ?? "").toUpperCase() === "FEATURE_CODING") ?? root;
  const dataRows = Array.isArray(codingUsage.data) ? codingUsage.data.map(asObject).filter(Boolean) : [];
  const usage = asObject(codingUsage.usage) ?? asObject(codingUsage.detail) ??
    dataRows.find((entry) => String(entry?.model_name ?? entry?.modelName ?? "").toLowerCase() === "all");
  const limits = Array.isArray(codingUsage.limits)
    ? codingUsage.limits
    : dataRows.filter((entry) => entry !== usage);
  const sessionLimit = limits.map(asObject).find((entry) => {
    const window = asObject(entry?.window);
    const duration = readNumber(window?.duration);
    const unit = String(window?.timeUnit ?? window?.time_unit ?? "").toUpperCase();
    return duration === 300 && unit.includes("MINUTE");
  }) ?? limits.map(asObject).find((entry) => entry !== null);
  const sessionDetail = asObject(sessionLimit?.detail) ?? sessionLimit;

  const session = usedPercentFromCounts(sessionDetail);
  const weekly = usedPercentFromCounts(usage);
  if (session === null || weekly === null) return null;

  const sessionReset = normalizeIsoDate(sessionDetail?.resetTime ?? sessionDetail?.reset_at ?? sessionDetail?.reset_time);
  const weeklyReset = normalizeIsoDate(usage?.resetTime ?? usage?.reset_at ?? usage?.reset_time);
  return hydrateUsageResets({
    ...normalizeUsagePair(session, weekly),
    sessionQuota: quotaFromCounts(sessionDetail),
    weeklyQuota: quotaFromCounts(usage),
    sessionLabel: "5-hour",
    weeklyLabel: "Weekly",
    sessionResetsAt: sessionReset,
    weeklyResetsAt: weeklyReset,
  }, nowMs);
}

export async function fetchKimiUsage(token: string, config: FetchConfig = {}): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const result = await requestJson(endpoints.kimi, {
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": "KimiCLI/1.5",
    },
  }, config);
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };
  return extractKimiUsageFromPayload(result.data) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized response shape",
  };
}

interface MiniMaxWindow {
  percent: number;
  resetsAt?: string;
  quota?: AccountQuota;
}

function pickHighestWindow(windows: MiniMaxWindow[]): MiniMaxWindow | undefined {
  return windows.reduce<MiniMaxWindow | undefined>((highest, window) =>
    !highest || window.percent > highest.percent ? window : highest, undefined);
}

function miniMaxResetAt(value: Record<string, unknown>, prefix: "current" | "weekly", nowMs: number): string | undefined {
  const end = prefix === "current"
    ? value.end_time ?? value.endTime
    : value.weekly_end_time ?? value.weeklyEndTime;
  const remains = prefix === "current"
    ? value.remains_time ?? value.remainsTime
    : value.weekly_remains_time ?? value.weeklyRemainsTime;
  const resetsAt = prefix === "current"
    ? value.current_resets_at ?? value.currentResetsAt
    : value.weekly_resets_at ?? value.weeklyResetsAt;
  return normalizeIsoDate(resetsAt) ?? isoFromEpoch(end) ?? resetFromRemains(remains, nowMs);
}

function extractMiniMaxCreditBalance(payload: unknown): AccountBalance | undefined {
  const root = asObject(payload);
  const data = asObject(root?.data) ?? root;
  if (!data) return undefined;
  const amount = readNumber(
    data.points_balance ?? data.pointsBalance ??
    data.point_balance ?? data.pointBalance ??
    data.credits_balance ?? data.creditsBalance ??
    data.credit_balance ?? data.creditBalance,
  );
  return amount === null ? undefined : { amount, unit: "credits", label: "Credit balance" };
}

export function extractMiniMaxUsageFromPayload(payload: unknown, nowMs = Date.now()): UsageData | null {
  const root = asObject(payload);
  const data = asObject(root?.data) ?? root;
  if (!data) return null;
  const accountBalance = extractMiniMaxCreditBalance(payload);

  const intervalWindows: MiniMaxWindow[] = [];
  const weeklyWindows: MiniMaxWindow[] = [];
  if (Array.isArray(data.services)) {
    for (const rawService of data.services) {
      const service = asObject(rawService);
      if (!service) continue;
      const directPercent = readPercentCandidate(readNumber(service.percent));
      const percent = directPercent ?? usedPercentFromCounts(service, { total: "limit", used: "usage" });
      if (percent === null) continue;
      const windowType = String(service.window_type ?? service.windowType ?? "").toLowerCase();
      const resetsAt = normalizeIsoDate(service.resets_at ?? service.reset_time ?? service.end_time);
      const quota = quotaFromCounts(service, { total: "limit", used: "usage" });
      (windowType.includes("week") ? weeklyWindows : intervalWindows).push({ percent, resetsAt, quota });
    }
  }

  if (Array.isArray(data.model_remains ?? data.modelRemains)) {
    for (const rawModel of (data.model_remains ?? data.modelRemains) as unknown[]) {
      const raw = asObject(rawModel);
      if (!raw) continue;
      const model: Record<string, unknown> = {
        ...raw,
        current_interval_remaining_percent:
          raw.current_interval_remaining_percent ?? raw.currentIntervalRemainingPercent,
        current_interval_total_count: raw.current_interval_total_count ?? raw.currentIntervalTotalCount,
        current_interval_usage_count: raw.current_interval_usage_count ?? raw.currentIntervalUsageCount,
        current_interval_status: raw.current_interval_status ?? raw.currentIntervalStatus,
        current_weekly_remaining_percent:
          raw.current_weekly_remaining_percent ?? raw.currentWeeklyRemainingPercent,
        current_weekly_total_count: raw.current_weekly_total_count ?? raw.currentWeeklyTotalCount,
        current_weekly_usage_count: raw.current_weekly_usage_count ?? raw.currentWeeklyUsageCount,
        current_weekly_status: raw.current_weekly_status ?? raw.currentWeeklyStatus,
      };
      const unavailable = (prefix: "interval" | "weekly") =>
        readNumber(model[`current_${prefix}_status`]) === 3 &&
        (readNumber(model[`current_${prefix}_remaining_percent`]) ?? 0) >= 100 &&
        (readNumber(model[`current_${prefix}_total_count`]) ?? 0) === 0 &&
        (readNumber(model[`current_${prefix}_usage_count`]) ?? 0) === 0;
      const interval = unavailable("interval") ? null : usedPercentFromCounts(model, {
        remainingPercent: "current_interval_remaining_percent",
        total: "current_interval_total_count",
        remaining: "current_interval_usage_count",
      });
      if (interval !== null) {
        intervalWindows.push({
          percent: interval,
          resetsAt: miniMaxResetAt(model, "current", nowMs),
          quota: quotaFromCounts(model, { total: "current_interval_total_count", remaining: "current_interval_usage_count" }),
        });
      }
      const weekly = unavailable("weekly") ? null : usedPercentFromCounts(model, {
        remainingPercent: "current_weekly_remaining_percent",
        total: "current_weekly_total_count",
        remaining: "current_weekly_usage_count",
      });
      if (weekly !== null) {
        weeklyWindows.push({
          percent: weekly,
          resetsAt: miniMaxResetAt(model, "weekly", nowMs),
          quota: quotaFromCounts(model, { total: "current_weekly_total_count", remaining: "current_weekly_usage_count" }),
        });
      }
    }
  }

  const session = pickHighestWindow(intervalWindows);
  const weekly = pickHighestWindow(weeklyWindows);
  if (!session) {
    return accountBalance
      ? { session: 0, weekly: 0, quotaHidden: true, accountBalance }
      : null;
  }
  return hydrateUsageResets({
    session: Number(session.percent.toFixed(2)),
    accountBalance,
    weekly: Number((weekly?.percent ?? 0).toFixed(2)),
    sessionQuota: session.quota,
    weeklyQuota: weekly?.quota,
    sessionLabel: "Interval",
    weeklyLabel: "Weekly",
    weeklyHidden: !weekly,
    sessionResetsAt: session.resetsAt,
    weeklyResetsAt: weekly?.resetsAt,
  }, nowMs);
}

function miniMaxPayloadStatus(payload: unknown): number | null {
  const root = asObject(payload);
  const data = asObject(root?.data);
  const baseResponse = asObject(data?.base_resp ?? data?.baseResp ?? root?.base_resp ?? root?.baseResp);
  return readNumber(baseResponse?.status_code ?? baseResponse?.statusCode);
}

function miniMaxPayloadError(payload: unknown): string | null {
  const root = asObject(payload);
  const data = asObject(root?.data);
  const baseResponse = asObject(data?.base_resp ?? data?.baseResp ?? root?.base_resp ?? root?.baseResp);
  const status = miniMaxPayloadStatus(payload);
  if (status === null || status === 0) return null;
  const message = baseResponse?.status_msg ?? baseResponse?.statusMessage;
  return typeof message === "string" && message.trim()
    ? `API ${status}: ${message.trim()}`
    : `API ${status}`;
}

export async function fetchMiniMaxUsage(
  token: string,
  provider: "minimax" | "minimax-cn" = "minimax",
  config: FetchConfig = {},
): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const candidates = provider === "minimax-cn"
    ? [endpoints.minimaxCn, endpoints.minimaxCnLegacy]
    : [endpoints.minimax, endpoints.minimaxLegacy];
  let lastError = "usage request failed";
  let credentialError: string | undefined;
  let noActiveTokenPlan = false;

  for (const endpoint of [...new Set(candidates)]) {
    const result = await requestJson(endpoint, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    }, config);
    if (!result.ok) {
      lastError = result.error;
      if (result.status === 401 || result.status === 403) credentialError ??= result.error;
      if (config.signal?.aborted) break;
      continue;
    }
    const payloadStatus = miniMaxPayloadStatus(result.data);
    const payloadError = miniMaxPayloadError(result.data);
    const usage = extractMiniMaxUsageFromPayload(result.data);
    if (usage && (!payloadError || usage.quotaHidden)) return usage;
    if (payloadStatus === 2062) {
      noActiveTokenPlan = true;
      continue;
    }
    if (payloadError) {
      lastError = payloadError;
      continue;
    }
    lastError = "unrecognized response shape";
  }

  if (noActiveTokenPlan) {
    return {
      session: 0,
      weekly: 0,
      quotaHidden: true,
      notice: "No active Token Plan · check Credit balance in the MiniMax console",
    };
  }
  return { session: 0, weekly: 0, error: credentialError ?? lastError };
}

export function extractOpenRouterUsageFromPayloads(
  creditsPayload: unknown,
  keyPayload: unknown,
): UsageData | null {
  const credits = asObject(asObject(creditsPayload)?.data) ?? asObject(creditsPayload);
  const key = asObject(asObject(keyPayload)?.data) ?? asObject(keyPayload);

  const totalCredits = readNumber(credits?.total_credits ?? credits?.totalCredits);
  const totalUsage = readNumber(credits?.total_usage ?? credits?.totalUsage);
  const accountBalance = totalCredits !== null && totalUsage !== null
    ? {
        amount: Number((totalCredits - totalUsage).toFixed(6)),
        unit: "USD",
        label: "Balance",
      }
    : undefined;

  const spendValues = {
    daily: readNumber(key?.usage_daily ?? key?.usageDaily),
    weekly: readNumber(key?.usage_weekly ?? key?.usageWeekly),
    monthly: readNumber(key?.usage_monthly ?? key?.usageMonthly),
    lifetime: readNumber(key?.usage),
  };
  const accountSpend = Object.values(spendValues).some((value) => value !== null)
    ? {
        unit: "USD",
        daily: spendValues.daily ?? undefined,
        weekly: spendValues.weekly ?? undefined,
        monthly: spendValues.monthly ?? undefined,
        lifetime: spendValues.lifetime ?? undefined,
      }
    : undefined;

  const limit = readNumber(key?.limit);
  const remaining = readNumber(key?.limit_remaining ?? key?.limitRemaining);
  const limitUsed = limit !== null && limit > 0 && remaining !== null
    ? Math.max(0, Math.min(limit, limit - remaining))
    : null;
  const limitPercent = limitUsed !== null && limit !== null ? limitUsed / limit * 100 : null;
  if (!accountBalance && !accountSpend && limitPercent === null) return null;

  return {
    session: limitPercent === null ? 0 : Number(limitPercent.toFixed(2)),
    weekly: 0,
    quotaHidden: limitPercent === null,
    weeklyHidden: true,
    sessionQuota: limitUsed !== null && limit !== null ? { used: limitUsed, limit, unit: "USD" } : undefined,
    sessionLabel: "Key limit",
    accountBalance,
    accountSpend,
  };
}

export async function fetchOpenRouterUsage(token: string, config: FetchConfig = {}): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const [creditsResult, keyResult] = await Promise.all([
    requestJson(endpoints.openRouterCredits, { headers }, config),
    requestJson(endpoints.openRouterKey, { headers }, config),
  ]);
  const usage = extractOpenRouterUsageFromPayloads(
    creditsResult.ok ? creditsResult.data : undefined,
    keyResult.ok ? keyResult.data : undefined,
  );
  if (usage) return usage;

  const errors = [
    creditsResult.ok ? undefined : `credits: ${creditsResult.error}`,
    keyResult.ok ? undefined : `key: ${keyResult.error}`,
  ].filter((value): value is string => Boolean(value));
  return {
    session: 0,
    weekly: 0,
    error: errors.length > 0 ? errors.join("; ") : "unrecognized response shape",
  };
}

export function extractDeepSeekBalanceFromPayload(payload: unknown): UsageData | null {
  const root = asObject(payload);
  const rawBalances = Array.isArray(root?.balance_infos) ? root.balance_infos : [];
  const balances = rawBalances.map(asObject).filter((value): value is Record<string, unknown> => value !== null);
  if (balances.length === 0) return null;

  const parsed = balances.flatMap((balance) => {
    const unit = typeof balance.currency === "string" ? balance.currency.toUpperCase() : "USD";
    const total = readNumber(balance.total_balance ?? balance.totalBalance);
    if (total === null) return [];
    return [{
      total: { amount: total, unit, label: "Total balance" } satisfies AccountBalance,
      toppedUp: readNumber(balance.topped_up_balance ?? balance.toppedUpBalance),
      granted: readNumber(balance.granted_balance ?? balance.grantedBalance),
    }];
  });
  const primary = parsed[0];
  if (!primary) return null;

  const details: AccountBalance[] = [];
  if (primary.toppedUp !== null) {
    details.push({ amount: primary.toppedUp, unit: primary.total.unit, label: "Topped up" });
  }
  if (primary.granted !== null) {
    details.push({ amount: primary.granted, unit: primary.total.unit, label: "Granted" });
  }
  for (const additional of parsed.slice(1)) details.push(additional.total);

  return {
    session: 0,
    weekly: 0,
    quotaHidden: true,
    accountBalance: primary.total,
    accountBalanceDetails: details,
    warning: root?.is_available === false ? "Balance is not currently available for API use" : undefined,
  };
}

export async function fetchDeepSeekBalance(token: string, config: FetchConfig = {}): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const result = await requestJson(endpoints.deepSeekBalance, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }, config);
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };
  return extractDeepSeekBalanceFromPayload(result.data) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized response shape",
  };
}

export function extractBasetenUsageFromPayload(payload: unknown): UsageData | null {
  const root = asObject(payload);
  if (!root) return null;
  const sections = [root.dedicated_usage, root.training_usage, root.model_apis_usage].map(asObject);
  const creditsUsed = sections
    .map((section) => readNumber(section?.credits_used))
    .filter((value): value is number => value !== null);
  if (creditsUsed.length === 0) return null;

  return {
    session: 0,
    weekly: 0,
    quotaHidden: true,
    accountUsage: {
      amount: Number(creditsUsed.reduce((sum, value) => sum + value, 0).toFixed(6)),
      unit: "credits",
      label: "Credits used this month",
    },
  };
}

function basetenMonthRange(nowMs: number): { startDate: string; endDate: string } {
  const now = new Date(nowMs);
  return {
    startDate: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
    endDate: now.toISOString(),
  };
}

export async function fetchBasetenUsage(token: string, config: BasetenUsageFetchConfig = {}): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const { startDate, endDate } = basetenMonthRange(config.nowMs ?? Date.now());
  let url: string;
  try {
    const parsed = new URL(endpoints.basetenUsage);
    parsed.searchParams.set("start_date", startDate);
    parsed.searchParams.set("end_date", endDate);
    url = parsed.toString();
  } catch {
    return { session: 0, weekly: 0, error: "invalid Baseten usage endpoint" };
  }
  const result = await requestJson(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }, config);
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };
  return extractBasetenUsageFromPayload(result.data) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized response shape",
  };
}

interface FireworksMoney {
  currencyCode: string;
  amount: number;
}

function parseFireworksMoney(value: unknown): FireworksMoney | null {
  const raw = asObject(value);
  if (!raw || typeof raw.currencyCode !== "string" || !raw.currencyCode.trim()) return null;
  const parsedUnits = readNumber(raw.units);
  const parsedNanos = readNumber(raw.nanos);
  if ((raw.units !== undefined && parsedUnits === null) || (raw.nanos !== undefined && parsedNanos === null)) {
    return null;
  }
  const units = parsedUnits ?? 0;
  const nanos = parsedNanos ?? 0;
  if (!Number.isInteger(nanos) || Math.abs(nanos) >= 1_000_000_000) return null;
  return {
    currencyCode: raw.currencyCode.trim().toUpperCase(),
    amount: units + nanos / 1_000_000_000,
  };
}

export function extractFireworksSpendFromPayload(payload: unknown): UsageData | null {
  const root = asObject(payload);
  if (!root || !Array.isArray(root.lineItems)) return null;
  const amounts: FireworksMoney[] = [];
  for (const value of root.lineItems) {
    const item = asObject(value);
    const parsed = parseFireworksMoney(item?.totalCost);
    if (!parsed) return null;
    amounts.push(parsed);
  }
  const currencies = new Set(amounts.map((amount) => amount.currencyCode));
  if (currencies.size > 1) return null;
  const unit = amounts[0]?.currencyCode ?? "USD";
  const monthly = amounts.reduce((sum, amount) => sum + amount.amount, 0);
  return {
    session: 0,
    weekly: 0,
    quotaHidden: true,
    accountSpend: { unit, monthly: Number(monthly.toFixed(6)) },
  };
}

function fireworksMonthRange(nowMs: number): { startTime: string; endTime: string } {
  const now = new Date(nowMs);
  return {
    startTime: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
    // Fireworks treats the end date as exclusive and aggregates by UTC date.
    endTime: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString(),
  };
}

function normalizeFireworksAccountId(value: string): string | null {
  const normalized = value.trim().replace(/^accounts\//, "");
  return /^[A-Za-z0-9._-]+$/.test(normalized) ? normalized : null;
}

async function requestFireworksJson(
  url: string,
  init: RequestInit,
  config: RequestConfig,
): Promise<JsonRequestResult> {
  const first = await requestJson(url, init, config);
  if (first.ok || ![429, 502, 503, 504].includes(first.status ?? 0)) return first;

  const retryAfterMs = parseRetryAfterMs(getHeader(first.headers, "retry-after"));
  try {
    await sleep(Math.min(retryAfterMs ?? 250, 2_000), config.signal);
  } catch {
    return { ok: false, error: "request cancelled", status: null };
  }
  return requestJson(url, init, config);
}

export async function fetchFireworksUsage(
  token: string,
  config: FireworksUsageFetchConfig = {},
): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const apiBase = endpoints.fireworksApi.replace(/\/+$/, "");
  const accountsResult = await requestFireworksJson(`${apiBase}/accounts?pageSize=200`, { headers }, config);
  if (!accountsResult.ok) {
    return { session: 0, weekly: 0, error: `account discovery: ${accountsResult.error}` };
  }

  const root = asObject(accountsResult.data);
  const accounts = Array.isArray(root?.accounts) ? root.accounts.map(asObject).filter(Boolean) : [];
  const accountIds = accounts.flatMap((account) => {
    const name = typeof account?.name === "string" ? account.name : "";
    const id = normalizeFireworksAccountId(name);
    return id ? [id] : [];
  });
  const totalSize = readNumber(root?.totalSize);
  const configuredId = endpoints.fireworksAccountId
    ? normalizeFireworksAccountId(endpoints.fireworksAccountId)
    : null;
  if (endpoints.fireworksAccountId && !configuredId) {
    return { session: 0, weekly: 0, error: "invalid PI_FIREWORKS_ACCOUNT_ID" };
  }

  let accountId: string | undefined;
  if (configuredId) {
    if (!accountIds.includes(configuredId)) {
      return { session: 0, weekly: 0, error: "PI_FIREWORKS_ACCOUNT_ID is not accessible with this key" };
    }
    accountId = configuredId;
  } else if (accountIds.length === 1 && (totalSize === null || totalSize <= 1)) {
    // Fireworks may return totalSize: 0 alongside one account, so trust the
    // usable resource list unless totalSize explicitly reports more accounts.
    accountId = accountIds[0];
  } else if (accountIds.length === 0) {
    return { session: 0, weekly: 0, error: "no accessible Fireworks account" };
  } else {
    return {
      session: 0,
      weekly: 0,
      error: "multiple Fireworks accounts; set PI_FIREWORKS_ACCOUNT_ID",
    };
  }

  const { startTime, endTime } = fireworksMonthRange(config.nowMs ?? Date.now());
  const query = new URLSearchParams({ startTime, endTime });
  const result = await requestFireworksJson(
    `${apiBase}/accounts/${encodeURIComponent(accountId)}/billing/summary?${query}`,
    { headers },
    config,
  );
  if (!result.ok) return { session: 0, weekly: 0, error: `billing summary: ${result.error}` };
  return extractFireworksSpendFromPayload(result.data) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized billing summary response shape",
  };
}

function readXaiUsdCents(value: unknown): number | null {
  const raw = asObject(value);
  const cents = readNumber(raw?.val ?? value);
  return cents === null ? null : Number((cents / 100).toFixed(6));
}

export function extractXaiBillingFromPayloads(
  prepaidPayload: unknown,
  invoicePreviewPayload: unknown,
): UsageData | null {
  const prepaid = asObject(prepaidPayload);
  const preview = asObject(invoicePreviewPayload);
  const accountingBalance = readXaiUsdCents(prepaid?.total);
  const currentCycleTotal = readXaiUsdCents(asObject(preview?.coreInvoice)?.totalWithCorr);
  if (accountingBalance === null && currentCycleTotal === null) return null;

  return {
    session: 0,
    weekly: 0,
    quotaHidden: true,
    // xAI represents purchases as negative and spend as positive in its
    // prepaid accounting ledger, so the available balance is the negated total.
    accountBalance: accountingBalance === null
      ? undefined
      : { amount: -accountingBalance, unit: "USD", label: "Prepaid balance" },
    accountSpend: currentCycleTotal === null
      ? undefined
      : { unit: "USD", monthly: currentCycleTotal },
  };
}

export async function fetchXaiUsage(token: string, config: FetchConfig = {}): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const apiBase = endpoints.xaiManagementApi.replace(/\/+$/, "");
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const validation = await requestJson(`${apiBase}/auth/management-keys/validation`, { headers }, config);
  if (!validation.ok) return { session: 0, weekly: 0, error: `key validation: ${validation.error}` };

  const validationBody = asObject(validation.data);
  const scope = typeof validationBody?.scope === "string" ? validationBody.scope : "";
  if (scope !== "SCOPE_TEAM") {
    return {
      session: 0,
      weekly: 0,
      error: "xAI Management Key must be team-scoped",
    };
  }
  const teamId = typeof validationBody?.scopeId === "string" && validationBody.scopeId.trim()
    ? validationBody.scopeId.trim()
    : typeof validationBody?.teamId === "string" ? validationBody.teamId.trim() : "";
  if (!teamId) return { session: 0, weekly: 0, error: "key validation did not return a team ID" };

  const team = encodeURIComponent(teamId);
  const [prepaid, preview] = await Promise.all([
    requestJson(`${apiBase}/v1/billing/teams/${team}/prepaid/balance`, { headers }, config),
    requestJson(`${apiBase}/v1/billing/teams/${team}/postpaid/invoice/preview`, { headers }, config),
  ]);
  const usage = extractXaiBillingFromPayloads(
    prepaid.ok ? prepaid.data : undefined,
    preview.ok ? preview.data : undefined,
  );
  if (!usage) {
    const errors = [
      prepaid.ok ? undefined : `prepaid balance: ${prepaid.error}`,
      preview.ok ? undefined : `invoice preview: ${preview.error}`,
    ].filter((error): error is string => Boolean(error));
    return {
      session: 0,
      weekly: 0,
      error: errors.length > 0 ? errors.join("; ") : "unrecognized xAI billing response shape",
    };
  }
  const partialErrors = [
    prepaid.ok ? undefined : `prepaid balance unavailable (${prepaid.error})`,
    preview.ok ? undefined : `invoice preview unavailable (${preview.error})`,
  ].filter((error): error is string => Boolean(error));
  return { ...usage, warning: partialErrors.length > 0 ? partialErrors.join("; ") : undefined };
}

export function extractVercelCreditsFromPayload(payload: unknown): UsageData | null {
  const root = asObject(payload);
  if (!root) return null;
  const balance = readNumber(root.balance);
  const totalUsed = readNumber(root.total_used ?? root.totalUsed);
  if (balance === null && totalUsed === null) return null;

  return {
    session: 0,
    weekly: 0,
    quotaHidden: true,
    accountBalance: balance === null
      ? undefined
      : { amount: balance, unit: "USD", label: "Balance" },
    accountSpend: totalUsed === null
      ? undefined
      : { unit: "USD", lifetime: totalUsed },
    warning: balance !== null && balance <= 0
      ? "Balance exhausted; inference requests may be rejected"
      : undefined,
  };
}

export async function fetchVercelCredits(token: string, config: FetchConfig = {}): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const result = await requestJson(endpoints.vercelCredits, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }, config);
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };
  return extractVercelCreditsFromPayload(result.data) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized response shape",
  };
}

export function extractMoonshotBalanceFromPayload(
  payload: unknown,
  provider: "moonshot" | "moonshot-cn" = "moonshot",
): UsageData | null {
  const root = asObject(payload);
  const data = asObject(root?.data) ?? root;
  if (!data) return null;
  const available = readNumber(data.available_balance ?? data.availableBalance);
  if (available === null) return null;
  const cash = readNumber(data.cash_balance ?? data.cashBalance);
  const voucher = readNumber(data.voucher_balance ?? data.voucherBalance);
  const unit = provider === "moonshot-cn" ? "CNY" : "USD";
  const details: AccountBalance[] = [];
  if (cash !== null) details.push({ amount: cash, unit, label: "Cash" });
  if (voucher !== null) details.push({ amount: voucher, unit, label: "Voucher" });

  return {
    session: 0,
    weekly: 0,
    quotaHidden: true,
    accountBalance: { amount: available, unit, label: "Available balance" },
    accountBalanceDetails: details,
    warning: available <= 0 ? "Balance exhausted; inference requests may be rejected" : undefined,
  };
}

export async function fetchMoonshotBalance(
  token: string,
  provider: "moonshot" | "moonshot-cn" = "moonshot",
  config: FetchConfig = {},
): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const endpoint = provider === "moonshot-cn" ? endpoints.moonshotCnBalance : endpoints.moonshotBalance;
  const result = await requestJson(endpoint, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }, config);
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };
  return extractMoonshotBalanceFromPayload(result.data, provider) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized response shape",
  };
}

/** Parse ZAI limits where unit 3 is the five-hour window and unit 6 the weekly window. */
export function extractZaiUsageFromPayload(payload: unknown, nowMs = Date.now()): UsageData | null {
  const data = payload as any;
  const arrays = [data?.data?.limits, data?.limits, data?.quota?.limits, data?.data?.quota?.limits];
  const limits = arrays.find(Array.isArray) as any[] | undefined;
  if (!limits?.length) return null;

  // CREDIT_LIMIT (GLM Coding Plan "lite"/credit-based tiers) reports the same
  // unit/percentage/nextResetTime shape as TOKENS_LIMIT, so treat both as the
  // quota windows for session (unit 3) and weekly (unit 6).
  const tokenLimits = limits.filter((entry) => {
    const type = String(entry?.type || "").toUpperCase();
    return type === "TOKENS_LIMIT" || type === "CREDIT_LIMIT";
  });
  const sessionEntry = tokenLimits.find((entry) => entry?.unit === 3);
  const weeklyEntry = tokenLimits.find((entry) => entry?.unit === 6);
  if (!sessionEntry || !weeklyEntry) return null;

  const session = readPercentCandidate(sessionEntry.percentage);
  const weekly = readPercentCandidate(weeklyEntry.percentage);
  if (session === null || weekly === null) return null;
  const normalized = normalizeUsagePair(session, weekly);

  return {
    ...normalized,
    sessionResetsIn: typeof sessionEntry.nextResetTime === "number" && sessionEntry.nextResetTime > 0
      ? formatDuration(Math.max(0, sessionEntry.nextResetTime - nowMs) / 1000)
      : undefined,
    weeklyResetsIn: typeof weeklyEntry.nextResetTime === "number" && weeklyEntry.nextResetTime > 0
      ? formatDuration(Math.max(0, weeklyEntry.nextResetTime - nowMs) / 1000)
      : undefined,
  };
}

export async function fetchZaiUsage(
  token: string,
  provider: "zai" | "zai-cn" = "zai",
  config: FetchConfig = {},
): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const endpoint = provider === "zai-cn" ? endpoints.zaiCn : endpoints.zai;
  const result = await requestJson(endpoint, { headers: { Authorization: `Bearer ${token}` } }, config);
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };

  const zaiUsage = extractZaiUsageFromPayload(result.data);
  if (zaiUsage) return zaiUsage;

  const payload = asObject(result.data);
  const apiMessage = typeof payload?.msg === "string"
    ? payload.msg
    : typeof payload?.message === "string"
      ? payload.message
      : "";
  const noCodingPlan = /(?:不存在|未开通|没有)\s*coding\s*plan/i.test(apiMessage) ||
    /\b(?:no|without)\s+(?:an?\s+)?(?:active\s+)?coding\s+plan\b|\b(?:does not|doesn't)\s+have\s+(?:an?\s+)?coding\s+plan\b|\bcoding\s+plan\s+(?:not found|does not exist|is not active)\b/i.test(apiMessage);
  if (noCodingPlan) {
    return { session: 0, weekly: 0, error: "No ZAI Coding Plan found for this account" };
  }

  return extractUsageFromPayload(result.data) ?? { session: 0, weekly: 0, error: "unrecognized response shape" };
}

function normalizeUtcDateTime(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const trimmed = value.trim();
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}Z`
    : trimmed;
  return normalizeIsoDate(isoCandidate);
}

function readCurrencyCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : undefined;
}

interface MistralLimitWindow {
  percent: number;
  quota: AccountQuota;
  resetsAt?: string;
  isKeyLimit: boolean;
}

function mistralLimitCoversApi(limit: Record<string, unknown>): boolean {
  const product = typeof limit.product === "string" ? limit.product.trim().toLowerCase() : "";
  if (product === "api" || product === "all") return true;
  if (Array.isArray(limit.products)) {
    return limit.products.some((entry) => {
      const value = typeof entry === "string" ? entry.trim().toLowerCase() : "";
      return value === "api" || value === "all";
    });
  }
  return false;
}

function pickMistralApiSpendingLimit(limitsPayload: unknown): MistralLimitWindow | undefined {
  const root = asObject(limitsPayload);
  if (!root) return undefined;
  const candidates: MistralLimitWindow[] = [];

  const collect = (rawLimits: unknown, isKeyLimit: boolean) => {
    if (!Array.isArray(rawLimits)) return;
    for (const entry of rawLimits) {
      const limit = asObject(entry);
      if (!limit || !mistralLimitCoversApi(limit)) continue;
      const amount = readNumber(limit.amount);
      const used = readNumber(limit.used);
      if (amount === null || amount <= 0 || used === null || used < 0) continue;
      const percent = Math.max(0, Math.min(100, (used / amount) * 100));
      candidates.push({
        percent: Number(percent.toFixed(2)),
        quota: { used, limit: amount, unit: readCurrencyCode(limit.currency) },
        resetsAt: normalizeIsoDate(limit.resets_at ?? limit.resetsAt),
        isKeyLimit,
      });
    }
  };

  // With an API key, Mistral returns only the active key's entry when it has a
  // limit. Require a single key entry so another key's limit is never attributed.
  if (Array.isArray(root.api_keys) && root.api_keys.length === 1) {
    collect(asObject(root.api_keys[0])?.limits, true);
  }
  const user = asObject(root.user);
  if (user && user.exempt !== true) collect(user.limits, false);

  return candidates.reduce<MistralLimitWindow | undefined>((best, candidate) => {
    if (!best) return candidate;
    if (candidate.percent !== best.percent) return candidate.percent > best.percent ? candidate : best;
    if (candidate.isKeyLimit !== best.isKeyLimit) return candidate.isKeyLimit ? candidate : best;
    return candidate.quota.limit < best.quota.limit ? candidate : best;
  }, undefined);
}

export function extractMistralBillingFromPayloads(
  budgetPayload: unknown,
  limitsPayload: unknown,
  subscriptionPayload: unknown,
  nowMs = Date.now(),
): UsageData | null {
  const budgetRoot = asObject(budgetPayload);
  const limitsRoot = asObject(limitsPayload);
  const subscription = asObject(subscriptionPayload);

  // Only inspect api_budget; third-party harnesses like Pi consume API usage,
  // never vibe_budget.
  const apiBudget = asObject(budgetRoot?.api_budget);
  const windows = Array.isArray(apiBudget?.windows) ? apiBudget.windows.map(asObject).filter(Boolean) : [];
  const monthWindow = windows.find((entry) => String(entry?.name ?? "").toLowerCase() === "month") ?? windows[0];
  const initialBudget = readNumber(apiBudget?.initial_budget);
  const budgetLimit = readNumber(monthWindow?.amount) ?? initialBudget;
  const budgetIncluded = apiBudget !== null && apiBudget.included !== false && budgetLimit !== null && budgetLimit > 0;

  let apiBudgetPercent: number | null = null;
  let apiBudgetQuota: AccountQuota | undefined;
  let apiBudgetResetsAt: string | undefined;
  if (budgetIncluded && budgetLimit !== null) {
    const currency = readCurrencyCode(apiBudget.currency);
    const windowUsed = readNumber(monthWindow?.used);
    const rawPercent = readPercentCandidate(
      readNumber(monthWindow?.usage_percentage ?? apiBudget.usage_percentage),
    );
    const derivedPercent = windowUsed !== null ? Math.max(0, Math.min(100, (windowUsed / budgetLimit) * 100)) : null;
    apiBudgetPercent = rawPercent ?? derivedPercent;
    if (apiBudgetPercent !== null) {
      const used = windowUsed ?? Number(((budgetLimit * apiBudgetPercent) / 100).toFixed(6));
      apiBudgetQuota = { used: Math.max(0, used), limit: budgetLimit, unit: currency };
      apiBudgetResetsAt = normalizeIsoDate(monthWindow?.resets_at ?? apiBudget.reset_at);
    }
  }

  const spendingLimit = pickMistralApiSpendingLimit(limitsPayload);
  const blockedApi = asObject(asObject(limitsRoot?.blocked)?.api);
  const blockedWarning = blockedApi ? "API requests are currently blocked by a spending limit" : undefined;

  if (apiBudgetPercent !== null && spendingLimit) {
    return hydrateUsageResets({
      ...normalizeUsagePair(apiBudgetPercent, spendingLimit.percent),
      sessionQuota: apiBudgetQuota,
      weeklyQuota: spendingLimit.quota,
      sessionLabel: "API month",
      weeklyLabel: "Spend cap",
      sessionResetsAt: apiBudgetResetsAt,
      weeklyResetsAt: spendingLimit.resetsAt,
      warning: blockedWarning,
    }, nowMs);
  }

  if (apiBudgetPercent !== null) {
    return hydrateUsageResets({
      session: Number(apiBudgetPercent.toFixed(2)),
      weekly: 0,
      weeklyHidden: true,
      sessionQuota: apiBudgetQuota,
      sessionLabel: "API month",
      sessionResetsAt: apiBudgetResetsAt,
      warning: blockedWarning,
    }, nowMs);
  }

  if (spendingLimit) {
    return hydrateUsageResets({
      session: spendingLimit.percent,
      weekly: 0,
      weeklyHidden: true,
      sessionQuota: spendingLimit.quota,
      sessionLabel: "Spend cap",
      sessionResetsAt: spendingLimit.resetsAt,
      warning: blockedWarning,
    }, nowMs);
  }

  const paygEnabled = typeof subscription?.payg_enabled === "boolean" ? subscription.payg_enabled : undefined;
  if (paygEnabled === true) {
    return {
      session: 0,
      weekly: 0,
      quotaHidden: true,
      notice: "Pay-as-you-go · no API budget or spending limit configured",
      warning: blockedWarning,
    };
  }
  if (paygEnabled === false && typeof subscription?.plan_name === "string") {
    return {
      session: 0,
      weekly: 0,
      quotaHidden: true,
      notice: "No included API allowance · enable pay-as-you-go or upgrade in the Mistral console",
      warning: blockedWarning,
    };
  }
  if (apiBudget !== null || limitsRoot !== null) {
    return {
      session: 0,
      weekly: 0,
      quotaHidden: true,
      notice: "No included API budget or spending limit configured",
      warning: blockedWarning,
    };
  }
  return null;
}

export async function fetchMistralUsage(
  token: string,
  config: FetchConfig & { nowMs?: number } = {},
): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const apiBase = endpoints.mistralApi.replace(/\/+$/, "");
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const [budget, limits, subscription] = await Promise.all([
    requestJson(`${apiBase}/v1/billing/budget`, { headers }, config),
    requestJson(`${apiBase}/v1/billing/spending-limits/me`, { headers }, config),
    requestJson(`${apiBase}/v1/billing/subscription`, { headers }, config),
  ]);

  const budgetKnownEmpty = budget.ok || budget.status === 403;
  const usage = extractMistralBillingFromPayloads(
    budget.ok ? budget.data : undefined,
    limits.ok ? limits.data : undefined,
    subscription.ok ? subscription.data : undefined,
    config.nowMs,
  );
  // Never present unavailable billing data (e.g. budget/limits 5xx) as a
  // confirmed PAYG-only or unconfigured-budget account.
  const misleadingEmptyNotice = usage?.quotaHidden === true && (!budgetKnownEmpty || !limits.ok);
  if (!usage || misleadingEmptyNotice) {
    const authError = [budget, limits, subscription].find((r) => !r.ok && (r.status === 401 || r.status === 403));
    if (authError && !authError.ok && !budget.ok && !limits.ok && !subscription.ok) {
      return { session: 0, weekly: 0, error: authError.error };
    }
    const errors = [
      budget.ok || budget.status === 403 ? undefined : `budget: ${budget.error}`,
      limits.ok ? undefined : `spending limits: ${limits.error}`,
      subscription.ok ? undefined : `subscription: ${subscription.error}`,
    ].filter((value): value is string => Boolean(value));
    return {
      session: 0,
      weekly: 0,
      error: errors.length > 0 ? errors.join("; ") : "unrecognized Mistral billing response shape",
    };
  }

  // Mistral documents HTTP 403 on /v1/billing/budget for users without a seat
  // or budget to show, so only warn on unexpected partial failures.
  const partialErrors = [
    budget.ok || budget.status === 403 ? undefined : `budget unavailable (${budget.error})`,
    limits.ok ? undefined : `spending limits unavailable (${limits.error})`,
    subscription.ok ? undefined : `subscription unavailable (${subscription.error})`,
  ].filter((value): value is string => Boolean(value));
  const warning = [usage.warning, ...partialErrors].filter((value): value is string => Boolean(value)).join("; ");
  return { ...usage, warning: warning || undefined };
}

export function extractOpenCodeGoUsageFromPayload(payload: unknown, nowMs = Date.now()): UsageData | null {
  const root = asObject(payload);
  const usage = asObject(root?.usage) ?? root;
  if (!usage) return null;

  const readWindow = (value: unknown) => {
    const win = asObject(value);
    if (!win) return null;
    const percent = readNumber(win.percent);
    if (percent === null || percent < 0 || percent > 100) return null;
    return {
      percent: Number(percent.toFixed(2)),
      resetsAt: normalizeIsoDate(win.resetsAt ?? win.resets_at),
    };
  };

  const rolling = readWindow(usage.rolling);
  const weekly = readWindow(usage.weekly);
  const monthly = readWindow(usage.monthly);
  if (!rolling && !weekly && !monthly) return null;

  return hydrateUsageResets({
    session: rolling?.percent ?? 0,
    weekly: weekly?.percent ?? 0,
    ...(monthly ? { monthly: monthly.percent, monthlyLabel: "Monthly", monthlyResetsAt: monthly.resetsAt } : {}),
    ...(!rolling ? { sessionHidden: true } : {}),
    ...(!weekly ? { weeklyHidden: true } : {}),
    sessionLabel: "5-hour",
    weeklyLabel: "Weekly",
    sessionResetsAt: rolling?.resetsAt,
    weeklyResetsAt: weekly?.resetsAt,
  }, nowMs);
}

export async function fetchOpenCodeGoUsage(
  token: string,
  config: FetchConfig & { nowMs?: number } = {},
): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const result = await requestJson(endpoints.openCodeGo, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }, { ...config, parseErrorBody: true });

  if (!result.ok) {
    if (result.status === 403) {
      const errorObj = asObject(asObject(result.data)?.error);
      const errorType = typeof errorObj?.type === "string" ? errorObj.type.toLowerCase() : "";
      const errorMessage = typeof errorObj?.message === "string" ? errorObj.message.toLowerCase() : "";
      if (errorType === "entitlementerror" || errorMessage.includes("subscription required")) {
        return {
          session: 0,
          weekly: 0,
          quotaHidden: true,
          notice: "No active OpenCode Go subscription",
        };
      }
    }
    return { session: 0, weekly: 0, error: result.error };
  }

  return extractOpenCodeGoUsageFromPayload(result.data, config.nowMs) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized response shape",
  };
}

export function extractRadiusUsageFromPayloads(
  billingPayload: unknown,
  membershipPayload: unknown,
  principalId?: string,
  nowMs = Date.now(),
): UsageData | null {
  const billing = asObject(billingPayload);
  const membershipRoot = asObject(membershipPayload);
  const currency = readCurrencyCode(billing?.currency ?? membershipRoot?.currency) ?? "USD";

  const balanceObj = asObject(billing?.balance);
  const available = readNumber(balanceObj?.available);
  const creditBalance = readNumber(balanceObj?.credit_balance);
  const reserved = readNumber(balanceObj?.reserved);
  const accountBalance = available !== null
    ? { amount: available, unit: currency, label: "Balance" } satisfies AccountBalance
    : undefined;
  const accountBalanceDetails: AccountBalance[] = [];
  if (reserved !== null && reserved > 0) {
    if (creditBalance !== null) {
      accountBalanceDetails.push({ amount: creditBalance, unit: currency, label: "Credit balance" });
    }
    accountBalanceDetails.push({ amount: reserved, unit: currency, label: "Reserved" });
  }

  const monthlySpend = readNumber(asObject(billing?.current_period)?.actual_charged);
  const lifetimeSpend = readNumber(asObject(billing?.all_time)?.actual_charged);
  const accountSpend: AccountSpend | undefined = monthlySpend !== null || lifetimeSpend !== null
    ? {
        unit: currency,
        monthly: monthlySpend ?? undefined,
        lifetime: lifetimeSpend ?? undefined,
      }
    : undefined;

  let membershipPercent: number | null = null;
  let membershipQuota: AccountQuota | undefined;
  let membershipResetsAt: string | undefined;
  const membershipObj = asObject(membershipRoot?.membership);
  const membershipStatus = typeof membershipObj?.status === "string" ? membershipObj.status.toLowerCase() : "";
  const membershipInactive = ["canceled", "cancelled", "expired", "incomplete_expired"].includes(membershipStatus);
  if (membershipObj && !membershipInactive && principalId && Array.isArray(membershipRoot?.seats)) {
    const seat = membershipRoot.seats
      .map(asObject)
      .find((entry) => typeof entry?.principal_id === "string" && entry.principal_id === principalId);
    if (seat) {
      const tiers = Array.isArray(membershipRoot.tiers) ? membershipRoot.tiers.map(asObject).filter(Boolean) : [];
      const matchingTier = tiers.find((tier) => tier?.id === seat.tier);
      const allowance = readNumber(seat.allowance) ?? readNumber(matchingTier?.monthly_allowance);
      const used = readNumber(seat.used);
      if (allowance !== null && allowance > 0 && used !== null && used >= 0) {
        membershipPercent = Number(Math.max(0, Math.min(100, (used / allowance) * 100)).toFixed(2));
        membershipQuota = { used, limit: allowance, unit: currency };
        membershipResetsAt = normalizeIsoDate(membershipObj.current_period_end);
      }
    }
  }

  if (membershipPercent === null && !accountBalance && !accountSpend) return null;

  return hydrateUsageResets({
    session: membershipPercent ?? 0,
    weekly: 0,
    quotaHidden: membershipPercent === null,
    weeklyHidden: true,
    sessionQuota: membershipQuota,
    sessionLabel: membershipPercent !== null ? "Monthly" : undefined,
    sessionResetsAt: membershipResetsAt,
    accountBalance,
    accountBalanceDetails: accountBalanceDetails.length > 0 ? accountBalanceDetails : undefined,
    accountSpend,
    warning: membershipPercent === null && available !== null && available <= 0
      ? "Balance exhausted; inference requests may be rejected"
      : undefined,
  }, nowMs);
}

export async function fetchRadiusUsage(
  token: string,
  config: FetchConfig & { nowMs?: number } = {},
): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const apiBase = endpoints.radiusApi.replace(/\/+$/, "");
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };

  const contextResult = await requestJson(`${apiBase}/v1/context`, { headers }, config);
  if (!contextResult.ok) return { session: 0, weekly: 0, error: `context: ${contextResult.error}` };

  const contextRoot = asObject(contextResult.data);
  const orgId = typeof asObject(contextRoot?.organization)?.id === "string"
    ? String(asObject(contextRoot?.organization)?.id).trim()
    : "";
  if (!orgId) return { session: 0, weekly: 0, error: "context did not return an organization ID" };
  const principalId = typeof asObject(contextRoot?.actor)?.principal_id === "string"
    ? String(asObject(contextRoot?.actor)?.principal_id).trim() || undefined
    : undefined;

  const org = encodeURIComponent(orgId);
  const [billing, membership] = await Promise.all([
    requestJson(`${apiBase}/v1/organizations/${org}/billing`, { headers }, config),
    requestJson(`${apiBase}/v1/organizations/${org}/billing/membership`, { headers }, config),
  ]);

  const usage = extractRadiusUsageFromPayloads(
    billing.ok ? billing.data : undefined,
    membership.ok ? membership.data : undefined,
    principalId,
    config.nowMs,
  );
  if (!usage) {
    const errors = [
      billing.ok ? undefined : `billing: ${billing.error}`,
      membership.ok ? undefined : `membership: ${membership.error}`,
    ].filter((value): value is string => Boolean(value));
    return {
      session: 0,
      weekly: 0,
      error: errors.length > 0 ? errors.join("; ") : "unrecognized Radius billing response shape",
    };
  }

  const partialErrors = [
    billing.ok ? undefined : `billing unavailable (${billing.error})`,
    membership.ok ? undefined : `membership unavailable (${membership.error})`,
  ].filter((value): value is string => Boolean(value));
  const warning = [usage.warning, ...partialErrors].filter((value): value is string => Boolean(value)).join("; ");
  return { ...usage, warning: warning || undefined };
}

export function extractXiaomiBalanceFromPayload(payload: unknown): UsageData | null {
  const root = asObject(payload);
  const rawBalances = Array.isArray(root?.balance_infos) ? root.balance_infos : [];
  const balances = rawBalances.map(asObject).filter((value): value is Record<string, unknown> => value !== null);
  if (balances.length === 0) return null;

  const parsed = balances.flatMap((balance) => {
    const unit = readCurrencyCode(balance.currency) ?? "USD";
    const total = readNumber(balance.total_available ?? balance.totalAvailable);
    if (total === null) return [];
    return [{
      total: { amount: total, unit, label: "Available balance" } satisfies AccountBalance,
      cash: readNumber(balance.cash_balance ?? balance.cashBalance),
      gift: readNumber(balance.gift_balance ?? balance.giftBalance),
      creditAvailable: readNumber(balance.credit_available ?? balance.creditAvailable),
      frozen: readNumber(balance.frozen_balance ?? balance.frozenBalance),
    }];
  });
  const primary = parsed[0];
  if (!primary) return null;

  const details: AccountBalance[] = [];
  if (primary.cash !== null) details.push({ amount: primary.cash, unit: primary.total.unit, label: "Cash" });
  if (primary.gift !== null) details.push({ amount: primary.gift, unit: primary.total.unit, label: "Bonus" });
  if (primary.creditAvailable !== null && primary.creditAvailable > 0) {
    details.push({ amount: primary.creditAvailable, unit: primary.total.unit, label: "Credit available" });
  }
  if (primary.frozen !== null && primary.frozen > 0) {
    details.push({ amount: primary.frozen, unit: primary.total.unit, label: "Frozen" });
  }
  for (const additional of parsed.slice(1)) details.push(additional.total);

  return {
    session: 0,
    weekly: 0,
    quotaHidden: true,
    accountBalance: primary.total,
    accountBalanceDetails: details,
    warning: root?.is_available === false
      ? "Balance is not currently available for API use"
      : primary.total.amount <= 0
        ? "Balance exhausted; inference requests may be rejected"
        : undefined,
  };
}

export async function fetchXiaomiBalance(token: string, config: FetchConfig = {}): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const result = await requestJson(endpoints.xiaomiBalance, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }, config);
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };
  return extractXiaomiBalanceFromPayload(result.data) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized response shape",
  };
}

export function extractXiaomiTokenPlanFromPayload(payload: unknown, nowMs = Date.now()): UsageData | null {
  const root = asObject(payload);
  const quota = asObject(root?.quota);
  if (!quota) return null;

  const total = readNumber(quota.total_credits ?? quota.totalCredits);
  const used = readNumber(quota.used_credits ?? quota.usedCredits);
  const remaining = readNumber(quota.remaining_credits ?? quota.remainingCredits);
  if (total === null || total <= 0) return null;
  const usedAmount = used ?? (remaining === null ? null : Math.max(0, total - remaining));
  if (usedAmount === null) return null;

  const percent = Math.max(0, Math.min(100, (usedAmount / total) * 100));
  const period = asObject(root?.period);
  const resetsAt = normalizeUtcDateTime(period?.end_at ?? period?.endAt);
  return hydrateUsageResets({
    session: Number(percent.toFixed(2)),
    weekly: 0,
    weeklyHidden: true,
    sessionQuota: { used: Math.max(0, usedAmount), limit: total, unit: "credits" },
    sessionLabel: "Period",
    sessionResetsAt: resetsAt,
  }, nowMs);
}

export async function fetchXiaomiTokenPlanUsage(
  token: string,
  provider: "xiaomi-token-plan-cn" | "xiaomi-token-plan-ams" | "xiaomi-token-plan-sgp",
  config: FetchConfig & { nowMs?: number } = {},
): Promise<UsageData> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const endpoint = provider === "xiaomi-token-plan-ams"
    ? endpoints.xiaomiTokenPlanAms
    : provider === "xiaomi-token-plan-sgp"
      ? endpoints.xiaomiTokenPlanSgp
      : endpoints.xiaomiTokenPlanCn;
  const result = await requestJson(endpoint, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }, config);
  if (!result.ok) return { session: 0, weekly: 0, error: result.error };
  return extractXiaomiTokenPlanFromPayload(result.data, config.nowMs) ?? {
    session: 0,
    weekly: 0,
    error: "unrecognized response shape",
  };
}

// Default inference hosts Pi uses for each supported provider. A model whose
// baseUrl points elsewhere (a proxy, LiteLLM, or another gateway) does not spend
// that provider's quota, so the footer shows no bar instead of a wrong one,
// unless the host is a supported gateway.
const PROVIDER_HOSTS: Record<ProviderKey, readonly string[]> = {
  codex: ["chatgpt.com"],
  claude: ["api.anthropic.com"],
  zai: ["api.z.ai"],
  "zai-cn": ["open.bigmodel.cn"],
  kimi: ["api.kimi.com"],
  minimax: ["api.minimax.io"],
  "minimax-cn": ["api.minimaxi.com"],
  openrouter: ["openrouter.ai"],
  deepseek: ["api.deepseek.com"],
  moonshot: ["api.moonshot.ai"],
  "moonshot-cn": ["api.moonshot.cn"],
  baseten: ["inference.baseten.co"],
  vercel: ["ai-gateway.vercel.sh"],
  fireworks: ["api.fireworks.ai"],
  xai: ["api.x.ai"],
  mistral: ["api.mistral.ai"],
  "opencode-go": ["opencode.ai"],
  radius: ["radius.pi.dev"],
  xiaomi: ["api.xiaomimimo.com"],
  "xiaomi-token-plan-cn": ["token-plan-cn.xiaomimimo.com"],
  "xiaomi-token-plan-ams": ["token-plan-ams.xiaomimimo.com"],
  "xiaomi-token-plan-sgp": ["token-plan-sgp.xiaomimimo.com"],
};

// Providers that also serve documented regional subdomains, such as
// us.openrouter.ai.
const PROVIDER_HOST_SUFFIXES: Partial<Record<ProviderKey, string>> = {
  openrouter: ".openrouter.ai",
};

// Gateways whose usage belongs to the key a model sends them, whatever Pi
// provider ID the model is registered under.
const GATEWAY_PROVIDERS: readonly ProviderKey[] = ["openrouter", "vercel"];

// Where usage for the active model comes from. "provider" uses the credential
// configured for the provider's own Pi provider ID; "model" uses the credential
// Pi sends with the model itself, because the model reaches a gateway under
// another provider ID.
export type UsageCredentialSource = "provider" | "model";

export interface ProviderRoute {
  provider: ProviderKey;
  credential: UsageCredentialSource;
}

function routeHost(baseUrl: string | undefined): string | undefined {
  if (typeof baseUrl !== "string" || !baseUrl.trim()) return undefined;
  try {
    return new URL(baseUrl.trim()).hostname.replace(/\.$/, "");
  } catch {
    return undefined;
  }
}

function isProviderHost(provider: ProviderKey, host: string): boolean {
  if (PROVIDER_HOSTS[provider].includes(host)) return true;
  const suffix = PROVIDER_HOST_SUFFIXES[provider];
  return suffix !== undefined && host.endsWith(suffix);
}

export function isProviderRoute(provider: ProviderKey, baseUrl: string | undefined): boolean {
  const host = routeHost(baseUrl);
  return host === undefined || isProviderHost(provider, host);
}

export function detectProviderRoute(
  model: { provider?: string; baseUrl?: string } | string | undefined | null,
): ProviderRoute | null {
  if (!model || typeof model === "string") return null;
  const provider = providerFromId(model.provider);
  if (provider && isProviderRoute(provider, model.baseUrl)) return { provider, credential: "provider" };
  const host = routeHost(model.baseUrl);
  const gateway = host === undefined ? undefined : GATEWAY_PROVIDERS.find((candidate) => isProviderHost(candidate, host));
  return gateway ? { provider: gateway, credential: "model" } : null;
}

export function detectProvider(
  model: { provider?: string; baseUrl?: string } | string | undefined | null,
): ProviderKey | null {
  return detectProviderRoute(model)?.provider ?? null;
}

function providerFromId(providerId: string | undefined): ProviderKey | null {
  switch ((providerId || "").toLowerCase()) {
    case "openai-codex": return "codex";
    case "anthropic": return "claude";
    case "zai": return "zai";
    case "zai-coding-cn": return "zai-cn";
    case "kimi-coding": return "kimi";
    case "minimax": return "minimax";
    case "minimax-cn": return "minimax-cn";
    case "openrouter": return "openrouter";
    case "deepseek": return "deepseek";
    case "moonshotai": return "moonshot";
    case "moonshotai-cn": return "moonshot-cn";
    case "baseten": return "baseten";
    case "vercel-ai-gateway": return "vercel";
    case "fireworks": return "fireworks";
    case "xai": return "xai";
    case "mistral": return "mistral";
    case "opencode-go": return "opencode-go";
    case "radius": return "radius";
    case "xiaomi": return "xiaomi";
    case "xiaomi-token-plan-cn": return "xiaomi-token-plan-cn";
    case "xiaomi-token-plan-ams": return "xiaomi-token-plan-ams";
    case "xiaomi-token-plan-sgp": return "xiaomi-token-plan-sgp";
    default: return null;
  }
}

export function providerToPiProviderId(provider: ProviderKey): PiProviderId {
  switch (provider) {
    case "codex": return "openai-codex";
    case "claude": return "anthropic";
    case "zai": return "zai";
    case "zai-cn": return "zai-coding-cn";
    case "kimi": return "kimi-coding";
    case "minimax": return "minimax";
    case "minimax-cn": return "minimax-cn";
    case "openrouter": return "openrouter";
    case "deepseek": return "deepseek";
    case "moonshot": return "moonshotai";
    case "moonshot-cn": return "moonshotai-cn";
    case "baseten": return "baseten";
    case "vercel": return "vercel-ai-gateway";
    case "fireworks": return "fireworks";
    case "xai": return XAI_MANAGEMENT_PROVIDER_ID;
    case "mistral": return "mistral";
    case "opencode-go": return "opencode-go";
    case "radius": return "radius";
    case "xiaomi": return "xiaomi";
    case "xiaomi-token-plan-cn": return "xiaomi-token-plan-cn";
    case "xiaomi-token-plan-ams": return "xiaomi-token-plan-ams";
    case "xiaomi-token-plan-sgp": return "xiaomi-token-plan-sgp";
  }
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function formatPercent(value: number): string {
  if (Number.isFinite(value) && value > 0 && value < 0.5) return "<1%";
  return `${clampPercent(value)}%`;
}

export function formatFinancialAmount(amount: number, unit: string): string {
  if (/^[A-Z]{3}$/.test(unit)) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: unit,
      minimumFractionDigits: 2,
      maximumFractionDigits: 5,
    }).format(amount);
  }
  const formatted = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(amount);
  return `${formatted} ${unit}`;
}

function formatQuotaAmount(amount: number, unit: string | undefined, compact: boolean): string {
  const currency = unit !== undefined && /^[A-Z]{3}$/.test(unit) ? unit : undefined;
  if (!compact) {
    if (currency) return formatFinancialAmount(amount, currency);
    const formatted = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(amount);
    return unit ? `${formatted} ${unit}` : formatted;
  }
  const options: Intl.NumberFormatOptions = Math.abs(amount) >= 10_000
    ? { notation: "compact", maximumFractionDigits: 1 }
    : { maximumFractionDigits: 2 };
  if (currency) {
    return new Intl.NumberFormat("en-US", { ...options, style: "currency", currency, minimumFractionDigits: 0 })
      .format(amount);
  }
  const formatted = new Intl.NumberFormat("en-US", options).format(amount);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatQuota(quota: AccountQuota, compact = false): string {
  const currency = quota.unit !== undefined && /^[A-Z]{3}$/.test(quota.unit) ? quota.unit : undefined;
  if (compact && quota.unit && !currency) {
    return `${formatQuotaAmount(quota.used, undefined, true)}/${formatQuotaAmount(quota.limit, undefined, true)} ${quota.unit}`;
  }
  const separator = compact ? "/" : " / ";
  return formatQuotaAmount(quota.used, quota.unit, compact) + separator +
    formatQuotaAmount(quota.limit, quota.unit, compact);
}

export function colorForPercent(value: number): "success" | "warning" | "error" {
  if (value >= 90) return "error";
  if (value >= 70) return "warning";
  return "success";
}

export async function fetchAllUsages(
  tokens: UsageTokens,
  config: FetchAllUsagesConfig = {},
): Promise<UsageByProvider> {
  const endpoints = config.endpoints ?? resolveUsageEndpoints(config.env);
  const results: UsageByProvider = {
    codex: null,
    claude: null,
    zai: null,
    "zai-cn": null,
    kimi: null,
    minimax: null,
    "minimax-cn": null,
    openrouter: null,
    deepseek: null,
    moonshot: null,
    "moonshot-cn": null,
    baseten: null,
    vercel: null,
    fireworks: null,
    xai: null,
    mistral: null,
    "opencode-go": null,
    radius: null,
    xiaomi: null,
    "xiaomi-token-plan-cn": null,
    "xiaomi-token-plan-ams": null,
    "xiaomi-token-plan-sgp": null,
  };
  const tasks: Promise<void>[] = [];

  const assign = (provider: ProviderKey, request: Promise<UsageData>) => {
    tasks.push(request.then((usage) => {
      results[provider] = usage;
    }).catch((error) => {
      results[provider] = { session: 0, weekly: 0, error: toErrorMessage(error, config.signal) };
    }));
  };

  if (tokens.codex) assign("codex", fetchCodexUsage(tokens.codex, config));
  if (tokens.claude) {
    assign("claude", fetchClaudeUsageWithFallback(tokens.claude, {
      ...config,
      cacheFile: config.cacheFile,
      nowMs: config.nowMs,
    }));
  }
  if (tokens.zai) assign("zai", fetchZaiUsage(tokens.zai, "zai", { ...config, endpoints }));
  if (tokens["zai-cn"]) assign("zai-cn", fetchZaiUsage(tokens["zai-cn"], "zai-cn", { ...config, endpoints }));
  if (tokens.kimi) assign("kimi", fetchKimiUsage(tokens.kimi, { ...config, endpoints }));
  if (tokens.minimax) assign("minimax", fetchMiniMaxUsage(tokens.minimax, "minimax", { ...config, endpoints }));
  if (tokens["minimax-cn"]) {
    assign("minimax-cn", fetchMiniMaxUsage(tokens["minimax-cn"], "minimax-cn", { ...config, endpoints }));
  }
  if (tokens.openrouter) assign("openrouter", fetchOpenRouterUsage(tokens.openrouter, { ...config, endpoints }));
  if (tokens.deepseek) assign("deepseek", fetchDeepSeekBalance(tokens.deepseek, { ...config, endpoints }));
  if (tokens.moonshot) assign("moonshot", fetchMoonshotBalance(tokens.moonshot, "moonshot", { ...config, endpoints }));
  if (tokens["moonshot-cn"]) {
    assign("moonshot-cn", fetchMoonshotBalance(tokens["moonshot-cn"], "moonshot-cn", { ...config, endpoints }));
  }
  if (tokens.baseten) assign("baseten", fetchBasetenUsage(tokens.baseten, { ...config, endpoints }));
  if (tokens.vercel) assign("vercel", fetchVercelCredits(tokens.vercel, { ...config, endpoints }));
  if (tokens.fireworks) {
    assign("fireworks", fetchFireworksUsage(tokens.fireworks, { ...config, endpoints, nowMs: config.nowMs }));
  }
  if (tokens.xai) assign("xai", fetchXaiUsage(tokens.xai, { ...config, endpoints }));
  if (tokens.mistral) {
    assign("mistral", fetchMistralUsage(tokens.mistral, { ...config, endpoints, nowMs: config.nowMs }));
  }
  if (tokens["opencode-go"]) {
    assign("opencode-go", fetchOpenCodeGoUsage(tokens["opencode-go"], { ...config, endpoints, nowMs: config.nowMs }));
  }
  if (tokens.radius) {
    assign("radius", fetchRadiusUsage(tokens.radius, { ...config, endpoints, nowMs: config.nowMs }));
  }
  if (tokens.xiaomi) assign("xiaomi", fetchXiaomiBalance(tokens.xiaomi, { ...config, endpoints }));
  if (tokens["xiaomi-token-plan-cn"]) {
    assign("xiaomi-token-plan-cn", fetchXiaomiTokenPlanUsage(
      tokens["xiaomi-token-plan-cn"],
      "xiaomi-token-plan-cn",
      { ...config, endpoints, nowMs: config.nowMs },
    ));
  }
  if (tokens["xiaomi-token-plan-ams"]) {
    assign("xiaomi-token-plan-ams", fetchXiaomiTokenPlanUsage(
      tokens["xiaomi-token-plan-ams"],
      "xiaomi-token-plan-ams",
      { ...config, endpoints, nowMs: config.nowMs },
    ));
  }
  if (tokens["xiaomi-token-plan-sgp"]) {
    assign("xiaomi-token-plan-sgp", fetchXiaomiTokenPlanUsage(
      tokens["xiaomi-token-plan-sgp"],
      "xiaomi-token-plan-sgp",
      { ...config, endpoints, nowMs: config.nowMs },
    ));
  }

  await Promise.all(tasks);

  // Pi intentionally uses MOONSHOT_API_KEY for both regional providers. When one
  // key works in only one region, hide the expected regional auth failure from
  // the all-provider view while preserving active-provider polling behavior.
  if (tokens.moonshot && tokens.moonshot === tokens["moonshot-cn"]) {
    if (results.moonshot && !results.moonshot.error && results["moonshot-cn"]?.error) {
      results["moonshot-cn"] = null;
    } else if (results["moonshot-cn"] && !results["moonshot-cn"].error && results.moonshot?.error) {
      results.moonshot = null;
    }
  }
  return results;
}
